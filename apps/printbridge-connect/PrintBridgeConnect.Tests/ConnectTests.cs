using System.Buffers.Binary;
using System.Net.Http.Headers;
using System.Text;
using PrintBridgeConnect;
using Xunit;

namespace PrintBridgeConnect.Tests;

public class ConnectTests
{
    private static byte[] BuildIppRequest(ushort opId, int reqId, byte[]? docBytes = null)
    {
        using var ms = new MemoryStream();
        ms.WriteByte(0x01); ms.WriteByte(0x01);
        Span<byte> hdr = stackalloc byte[6];
        BinaryPrimitives.WriteUInt16BigEndian(hdr[..2], opId);
        BinaryPrimitives.WriteInt32BigEndian(hdr[2..], reqId);
        ms.Write(hdr);
        ms.WriteByte(0x01); // operation-attributes-tag
        ms.WriteByte(0x03); // end-of-attributes
        if (docBytes != null) ms.Write(docBytes);
        return ms.ToArray();
    }

    [Fact]
    public async Task IppServer_ReturnsCapabilitiesAndSubmitsSyntheticPdfToMockCloud()
    {
        var mockCloud = new MockCloudJobSubmitter();
        await using var server = new IppServer(mockCloud, port: 0);
        server.Start();

        using var http = new HttpClient();

        // 1. Get-Printer-Attributes (0x000B)
        var attrContent = new ByteArrayContent(BuildIppRequest(0x000B, 1));
        attrContent.Headers.ContentType = new MediaTypeHeaderValue("application/ipp");
        var attrResp = await http.PostAsync(server.EndpointUrl, attrContent);
        attrResp.EnsureSuccessStatusCode();
        byte[] attrBytes = await attrResp.Content.ReadAsByteArrayAsync();
        Assert.Equal(0x0000, BinaryPrimitives.ReadUInt16BigEndian(attrBytes.AsSpan(2, 2)));
        string ascii = Encoding.UTF8.GetString(attrBytes);
        Assert.Contains("PrintBridge by DTC", ascii);
        Assert.Contains("application/pdf", ascii);
        Assert.Contains("image/pwg-raster", ascii);

        // 2. Print-Job (0x0002) with synthetic PDF
        byte[] syntheticPdf = Encoding.ASCII.GetBytes("%PDF-1.4\n%SyntheticConnectTest\n%%EOF\n");
        var printContent = new ByteArrayContent(BuildIppRequest(0x0002, 2, syntheticPdf));
        printContent.Headers.ContentType = new MediaTypeHeaderValue("application/ipp");
        var printResp = await http.PostAsync(server.EndpointUrl, printContent);
        printResp.EnsureSuccessStatusCode();
        byte[] printBytes = await printResp.Content.ReadAsByteArrayAsync();
        Assert.Equal(0x0000, BinaryPrimitives.ReadUInt16BigEndian(printBytes.AsSpan(2, 2)));

        Assert.Single(mockCloud.SubmittedJobs);
        Assert.Equal(syntheticPdf, mockCloud.SubmittedJobs[0].Bytes);

        // 3. Get-Job-Attributes (0x0009)
        var jobContent = new ByteArrayContent(BuildIppRequest(0x0009, 3));
        jobContent.Headers.ContentType = new MediaTypeHeaderValue("application/ipp");
        var jobResp = await http.PostAsync(server.EndpointUrl, jobContent);
        jobResp.EnsureSuccessStatusCode();
    }

    [Fact]
    public void DocumentNormalizer_DetectsPdfAndRejectsEmptyOrOversized()
    {
        byte[] pdf = Encoding.ASCII.GetBytes("%PDF-1.7\n%%EOF\n");
        var ok = DocumentNormalizer.Normalize(pdf, "application/pdf");
        Assert.True(ok.Success);
        Assert.Equal(DetectedDocumentFormat.Pdf, ok.DetectedFormat);

        var empty = DocumentNormalizer.Normalize(Array.Empty<byte>(), "application/pdf");
        Assert.False(empty.Success);

        var unknown = DocumentNormalizer.Normalize(new byte[] { 1, 2, 3, 4 }, "application/octet-stream");
        Assert.False(unknown.Success);
    }

    [Fact]
    public async Task IppServer_TracksPerJobStateAndRejectsCancelOnCompletedJob()
    {
        var mockCloud = new MockCloudJobSubmitter();
        await using var server = new IppServer(mockCloud, port: 0);
        byte[] pdf = Encoding.ASCII.GetBytes("%PDF-1.7\n%%EOF\n");

        byte[] printResp = await server.ProcessIppRequest(BuildIppRequest(0x0002, 10, pdf));
        Assert.Equal(0x0000, BinaryPrimitives.ReadUInt16BigEndian(printResp.AsSpan(2, 2)));

        // Cancel-Job on completed job #2 must return client-error-not-possible (0x0404)
        using var cancelMs = new MemoryStream();
        cancelMs.Write(new byte[] { 0x01, 0x01, 0x00, 0x08, 0x00, 0x00, 0x00, 0x0B, 0x01 });
        cancelMs.WriteByte(0x21);
        cancelMs.Write(new byte[] { 0x00, 0x06 }); cancelMs.Write(Encoding.ASCII.GetBytes("job-id"));
        cancelMs.Write(new byte[] { 0x00, 0x04, 0x00, 0x00, 0x00, 0x02 });
        cancelMs.WriteByte(0x03);
        byte[] cancelResp = await server.ProcessIppRequest(cancelMs.ToArray());
        Assert.Equal(0x0404, BinaryPrimitives.ReadUInt16BigEndian(cancelResp.AsSpan(2, 2)));
    }

    [Fact]
    public void LocalPendingQueue_StoresAndRecoversWhenOfflineWithoutDuplicates()
    {
        string tmpDir = Path.Combine(Path.GetTempPath(), $"pb_q_{Guid.NewGuid():N}");
        try
        {
            var q = new LocalPendingQueue(tmpDir);
            byte[] pdf = Encoding.ASCII.GetBytes("%PDF-1.7\n%%EOF\n");
            string id1 = q.Enqueue("TestJob", 2, pdf, "key123");
            string id2 = q.Enqueue("TestJob", 2, pdf, "key123");
            Assert.StartsWith("dup_", id2);
            Assert.Single(q.ListPending());
            q.MarkCompleted(id1);
            Assert.Empty(q.ListPending());
        }
        finally
        {
            if (Directory.Exists(tmpDir)) Directory.Delete(tmpDir, true);
        }
    }

    [Fact]
    public void EnrollmentStore_SavesAndLoadsConfig()
    {
        string tmpFile = Path.Combine(Path.GetTempPath(), $"pb_enroll_{Guid.NewGuid():N}.dat");
        try
        {
            var rec = new ConnectEnrollment("Divya", "https://print-bridge-api-staging.yapxyz19.workers.dev", "dev_1", "tok_abc", DateTimeOffset.UtcNow);
            EnrollmentStore.Save(rec, tmpFile);
            var loaded = EnrollmentStore.Load(tmpFile);
            Assert.NotNull(loaded);
            Assert.Equal("Divya", loaded!.EmployeeName);
            Assert.Equal("tok_abc", loaded.DeviceToken);
        }
        finally
        {
            if (File.Exists(tmpFile)) File.Delete(tmpFile);
        }
    }
}

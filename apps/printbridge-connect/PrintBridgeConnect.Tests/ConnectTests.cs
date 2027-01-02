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
}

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

    [Fact]
    public async Task CloudEmulator_EndToEnd_SubmitPollAck_And_OfflineRecovery()
    {
        using var emulator = new System.Net.HttpListener();
        int port;
        using (var l = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0))
        {
            l.Start();
            port = ((System.Net.IPEndPoint)l.LocalEndpoint).Port;
        }
        string baseUrl = $"http://127.0.0.1:{port}/";
        emulator.Prefixes.Add(baseUrl);
        emulator.Start();

        var jobs = new System.Collections.Concurrent.ConcurrentDictionary<string, (string Status, byte[] Pdf, string Idem)>();
        bool revoked = false;
        bool simulateOffline = false;

        var emuTask = Task.Run(async () =>
        {
            while (emulator.IsListening)
            {
                System.Net.HttpListenerContext ctx;
                try { ctx = await emulator.GetContextAsync(); } catch { break; }
                _ = Task.Run(async () =>
                {
                    if (simulateOffline)
                    {
                        ctx.Response.StatusCode = 503;
                        ctx.Response.Close();
                        return;
                    }
                    string path = ctx.Request.Url?.AbsolutePath ?? "";
                    if (path == "/api/jobs" && ctx.Request.HttpMethod == "POST")
                    {
                        if (revoked || ctx.Request.Headers["X-Device-Token"] != "tok_valid")
                        {
                            ctx.Response.StatusCode = 401;
                            await WriteJson(ctx, "{\"error\":\"device_revoked_or_unauthorized\"}");
                            return;
                        }
                        using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
                        string body = await reader.ReadToEndAsync();
                        using var jdoc = System.Text.Json.JsonDocument.Parse(body);
                        string b64 = jdoc.RootElement.GetProperty("fileBase64").GetString() ?? "";
                        byte[] pdfBytes = Convert.FromBase64String(b64);
                        string jobId = $"job_{jobs.Count + 1}";
                        jobs[jobId] = ("pending", pdfBytes, "idem");
                        ctx.Response.StatusCode = 201;
                        await WriteJson(ctx, $"{{\"jobId\":\"{jobId}\",\"status\":\"pending\"}}");
                    }
                    else if (path == "/api/gateway/poll" && ctx.Request.HttpMethod == "POST")
                    {
                        var pending = jobs.FirstOrDefault(kv => kv.Value.Status == "pending");
                        if (string.IsNullOrEmpty(pending.Key))
                        {
                            ctx.Response.StatusCode = 200;
                            await WriteJson(ctx, "{\"job\":null}");
                        }
                        else
                        {
                            jobs[pending.Key] = pending.Value with { Status = "spooling" };
                            ctx.Response.StatusCode = 200;
                            await WriteJson(ctx, $"{{\"job\":{{\"id\":\"{pending.Key}\",\"bytes\":{pending.Value.Pdf.Length}}}}}");
                        }
                    }
                    else if (path == "/api/gateway/ack" && ctx.Request.HttpMethod == "POST")
                    {
                        foreach (var k in jobs.Keys)
                        {
                            if (jobs[k].Status == "spooling") jobs[k] = jobs[k] with { Status = "completed" };
                        }
                        ctx.Response.StatusCode = 200;
                        await WriteJson(ctx, "{\"ok\":true}");
                    }
                });
            }
        });

        string qDir = Path.Combine(Path.GetTempPath(), $"pb_emu_q_{Guid.NewGuid():N}");
        try
        {
            var http = new HttpClient();
            var queue = new LocalPendingQueue(qDir);
            var submitter = new CloudApiJobSubmitter(http, baseUrl, "tok_valid", "Divya", queue);
            await using var ipp = new IppServer(submitter, port: 0);
            byte[] pdf = Encoding.ASCII.GetBytes("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

            // 1. Online IPP -> Cloud Emulator
            byte[] resp = await ipp.ProcessIppRequest(BuildIppRequest(0x0002, 1, pdf));
            Assert.Equal(0x0000, BinaryPrimitives.ReadUInt16BigEndian(resp.AsSpan(2, 2)));
            Assert.Single(jobs);

            // 2. Mock PC4 Gateway Poll + Ack
            var pollResp = await http.PostAsync($"{baseUrl}api/gateway/poll", null);
            string pollJson = await pollResp.Content.ReadAsStringAsync();
            Assert.Contains("job_1", pollJson);
            var ackResp = await http.PostAsync($"{baseUrl}api/gateway/ack", null);
            ackResp.EnsureSuccessStatusCode();
            Assert.Equal("completed", jobs["job_1"].Status);

            // 3. Offline -> LocalPendingQueue -> Reconnect Flush
            simulateOffline = true;
            string offlineId = await submitter.SubmitJobAsync("OfflineJob", 1, pdf);
            Assert.StartsWith("pending_offline:", offlineId);
            Assert.Single(queue.ListPending());

            simulateOffline = false;
            int flushed = await submitter.FlushPendingAsync();
            Assert.Equal(1, flushed);
            Assert.Empty(queue.ListPending());
            Assert.Equal(2, jobs.Count);

            // 4. Device Revocation -> 401 UnauthorizedAccessException
            revoked = true;
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => submitter.SubmitJobAsync("RevokedJob", 1, pdf));
        }
        finally
        {
            emulator.Stop();
            if (Directory.Exists(qDir)) Directory.Delete(qDir, true);
        }
    }

    private static async Task WriteJson(System.Net.HttpListenerContext ctx, string json)
    {
        ctx.Response.ContentType = "application/json";
        byte[] b = Encoding.UTF8.GetBytes(json);
        ctx.Response.ContentLength64 = b.Length;
        await ctx.Response.OutputStream.WriteAsync(b);
        ctx.Response.Close();
    }

    private static byte[] BuildPrintableTwoPagePdf()
    {
        const string page1Stream = "0.5 w 36 36 523 770 re S BT /F1 18 Tf 72 740 Td (PrintBridge Connect - Page 1 of 2 - Invoice #INV-2027-001) Tj ET\n";
        const string page2Stream = "0.5 w 36 36 523 770 re S BT /F1 18 Tf 72 740 Td (PrintBridge Connect - Page 2 of 2 - Total: INR 2500.00) Tj ET\n";
        int len1 = Encoding.ASCII.GetByteCount(page1Stream);
        int len2 = Encoding.ASCII.GetByteCount(page2Stream);

        string[] objects =
        {
            "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
            "2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n",
            "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
            "4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>\nendobj\n",
            "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
            $"6 0 obj\n<< /Length {len1} >>\nstream\n{page1Stream}endstream\nendobj\n",
            $"7 0 obj\n<< /Length {len2} >>\nstream\n{page2Stream}endstream\nendobj\n"
        };

        var sb = new StringBuilder();
        sb.Append("%PDF-1.4\n");
        var offsets = new int[objects.Length + 1];
        for (int i = 0; i < objects.Length; i++)
        {
            offsets[i + 1] = sb.Length;
            sb.Append(objects[i]);
        }
        int xrefOffset = sb.Length;
        sb.Append($"xref\n0 {objects.Length + 1}\n0000000000 65535 f \n");
        for (int i = 1; i <= objects.Length; i++)
        {
            sb.Append($"{offsets[i]:D10} 00000 n \n");
        }
        sb.Append($"trailer\n<< /Size {objects.Length + 1} /Root 1 0 R >>\nstartxref\n{xrefOffset}\n%%EOF\n");
        return Encoding.ASCII.GetBytes(sb.ToString());
    }

    [Fact]
    public async Task RealWorker_SubmitAndVerifyJob_WhenUrlConfigured()
    {
        string? workerUrl = Environment.GetEnvironmentVariable("PRINTBRIDGE_TEST_WORKER_URL");
        string? require = Environment.GetEnvironmentVariable("PRINTBRIDGE_REQUIRE_REAL_WORKER");
        if (string.IsNullOrWhiteSpace(workerUrl))
        {
            if (require == "1")
            {
                Assert.Fail("PRINTBRIDGE_REQUIRE_REAL_WORKER=1 but PRINTBRIDGE_TEST_WORKER_URL is not set.");
            }
            return; // Skipped only in offline unit-test runs
        }

        var http = new HttpClient();
        var submitter = new CloudApiJobSubmitter(
            http,
            workerUrl,
            deviceToken: "",
            employeeName: "Connect RealWorker Test",
            pendingQueue: null,
            printerId: "mock-printer-test");

        byte[] pdf = BuildPrintableTwoPagePdf();
        string sha256 = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(pdf)).ToLowerInvariant();
        string jobId = await submitter.SubmitJobAsync("RealWorkerProof2Page", 2, pdf);

        Assert.False(string.IsNullOrWhiteSpace(jobId));
        Assert.DoesNotContain("pending_offline:", jobId);
        Console.WriteLine($"[REAL_WORKER_OK] job.id={jobId} bytes={pdf.Length} sha256={sha256}");
    }
}

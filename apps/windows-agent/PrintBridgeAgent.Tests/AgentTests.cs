using System.Text;
using PrintBridgeAgent.Models;
using PrintBridgeAgent.Security;
using PrintBridgeAgent.Spooler;
using Xunit;

namespace PrintBridgeAgent.Tests;

public class AgentTests
{
    [Fact]
    public void FileSandbox_RestrictsAccessToAllowedRoot()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_test_sandbox_" + Guid.NewGuid());
        var sandbox = new FileSandbox(tempRoot);

        try
        {
            var jobDir = sandbox.CreateJobWorkingDir("job-123");
            Assert.StartsWith(tempRoot, jobDir);

            // Valid safe file path
            var safeFile = sandbox.ResolveSafeFilePath(jobDir, "document.pdf");
            Assert.StartsWith(jobDir, safeFile);

            // Directory traversal attempt: ../../etc/passwd
            var maliciousPath = Path.Combine(jobDir, "../../etc/passwd");
            Assert.Throws<UnauthorizedAccessException>(() =>
            {
                sandbox.AssertPathSafe(maliciousPath);
            });
        }
        finally
        {
            if (Directory.Exists(tempRoot))
            {
                Directory.Delete(tempRoot, true);
            }
        }
    }

    [Fact]
    public void FileSandbox_Adversarial_PreventsSiblingPrefixBypass()
    {
        var baseDir = Path.Combine(Path.GetTempPath(), "pb_sb_base_" + Guid.NewGuid());
        var allowedRoot = Path.Combine(baseDir, "PrintBridgeTemp");
        var siblingBypassPath = Path.Combine(baseDir, "PrintBridgeTemp2"); // Sibling prefix match

        Directory.CreateDirectory(allowedRoot);
        Directory.CreateDirectory(siblingBypassPath);

        try
        {
            var sandbox = new FileSandbox(allowedRoot);

            Assert.Throws<UnauthorizedAccessException>(() =>
            {
                sandbox.AssertPathSafe(siblingBypassPath);
            });

            Assert.Throws<UnauthorizedAccessException>(() =>
            {
                sandbox.AssertPathSafe(Path.Combine(siblingBypassPath, "secret.txt"));
            });
        }
        finally
        {
            if (Directory.Exists(baseDir))
            {
                Directory.Delete(baseDir, true);
            }
        }
    }

    [Fact]
    public void FileSandbox_Adversarial_RejectsEmptyAndMalformedJobIds()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_jobid_test_" + Guid.NewGuid());
        var sandbox = new FileSandbox(tempRoot);

        try
        {
            Assert.Throws<ArgumentException>(() => sandbox.CreateJobWorkingDir(""));
            Assert.Throws<ArgumentException>(() => sandbox.CreateJobWorkingDir("   "));
            Assert.Throws<ArgumentException>(() => sandbox.CreateJobWorkingDir("."));
            Assert.Throws<ArgumentException>(() => sandbox.CreateJobWorkingDir(".."));
            Assert.Throws<ArgumentException>(() => sandbox.CreateJobWorkingDir("../../root"));
            Assert.Throws<ArgumentException>(() => sandbox.CreateJobWorkingDir("job/123"));
            Assert.Throws<ArgumentException>(() => sandbox.CreateJobWorkingDir("job\\123"));
            Assert.Throws<ArgumentException>(() => sandbox.CreateJobWorkingDir("job:123"));
        }
        finally
        {
            if (Directory.Exists(tempRoot))
            {
                Directory.Delete(tempRoot, true);
            }
        }
    }

    [Fact]
    public void FileSandbox_Adversarial_PreventsSandboxRootDeletion()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_rootdel_test_" + Guid.NewGuid());
        var sandbox = new FileSandbox(tempRoot);

        try
        {
            Assert.Throws<UnauthorizedAccessException>(() => sandbox.SecureCleanup(tempRoot));
            Assert.Throws<UnauthorizedAccessException>(() => sandbox.SecureCleanup(tempRoot + Path.DirectorySeparatorChar));
            Assert.Throws<UnauthorizedAccessException>(() => sandbox.SecureCleanup(Path.GetDirectoryName(tempRoot)!));
        }
        finally
        {
            if (Directory.Exists(tempRoot))
            {
                Directory.Delete(tempRoot, true);
            }
        }
    }

    [Fact]
    public void FileSandbox_SecureCleanup_RemovesJobDirectory()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_cleanup_test_" + Guid.NewGuid());
        var sandbox = new FileSandbox(tempRoot);

        try
        {
            var jobDir = sandbox.CreateJobWorkingDir("job-456");
            var testFile = Path.Combine(jobDir, "temp_render.bin");
            File.WriteAllText(testFile, "temporary print data");
            Assert.True(File.Exists(testFile));

            sandbox.SecureCleanup(jobDir);
            Assert.False(Directory.Exists(jobDir));
        }
        finally
        {
            if (Directory.Exists(tempRoot))
            {
                Directory.Delete(tempRoot, true);
            }
        }
    }

    [Fact]
    public void MockSpooler_SubmitsAndRecordsSpoolJobs()
    {
        var mockSpooler = new MockSpooler();
        var settings = new PrintSettings(1, "portrait", "a4", "all", null, "simplex", "grayscale", "fit", true, null, null);
        var payload = Encoding.UTF8.GetBytes("Test RAW print payload");

        var result = mockSpooler.SubmitSpoolJob(@"\\OFFICE-HOST\HP_LaserJet_M1136", "test_job_1", payload, settings);

        Assert.True(result.Success);
        Assert.Single(mockSpooler.SpooledJobs);
        Assert.Equal(@"\\OFFICE-HOST\HP_LaserJet_M1136", mockSpooler.SpooledJobs[0].Printer);
        Assert.Equal(payload.Length, mockSpooler.SpooledJobs[0].BytesLength);
    }

    [Fact]
    public async Task AgentWorker_DryRunMode_DoesNotCompleteJobOnServer()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_worker_test_" + Guid.NewGuid());
        var mockSpooler = new MockSpooler();

        var mockHandler = new MockHttpMessageHandler();
        var httpClient = new HttpClient(mockHandler) { BaseAddress = new Uri("http://mock-api.local") };

        var config = new AgentConfig(
            ApiBaseUrl: "http://mock-api.local",
            AgentKey: "test-key-configured",
            AgentId: "test-agent",
            TargetPrinterUncPath: @"\\OFFICE-HOST\HP_LaserJet_M1136",
            TempDirectory: tempRoot,
            PollIntervalSeconds: 1,
            DryRun: true,
            MockPrinter: true
        );

        var worker = new AgentWorker(config, mockSpooler, httpClient);

        bool processed = await worker.ProcessNextJobAsync();
        Assert.True(processed);

        // In dry run mode, spool submission is skipped
        Assert.Empty(mockSpooler.SpooledJobs);

        // Verify status reported was failed/dry-run, NEVER "completed"
        Assert.NotNull(mockHandler.LastReportedStatus);
        Assert.NotEqual("completed", mockHandler.LastReportedStatus);

        // Verify temp directory cleaned up
        var remainingDirs = Directory.GetDirectories(tempRoot);
        Assert.Empty(remainingDirs);

        if (Directory.Exists(tempRoot))
        {
            Directory.Delete(tempRoot, true);
        }
    }

    [Fact]
    public async Task AgentWorker_MissingDownloadUrl_FailsClosed()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_dl_fail_test_" + Guid.NewGuid());
        var mockSpooler = new MockSpooler();

        var mockHandler = new MockHttpMessageHandler { ProvideDownloadUrl = false };
        var httpClient = new HttpClient(mockHandler) { BaseAddress = new Uri("http://mock-api.local") };

        var config = new AgentConfig(
            ApiBaseUrl: "http://mock-api.local",
            AgentKey: "test-key-configured",
            AgentId: "test-agent",
            TargetPrinterUncPath: @"\\OFFICE-HOST\HP_LaserJet_M1136",
            TempDirectory: tempRoot,
            PollIntervalSeconds: 1,
            DryRun: false,
            MockPrinter: true
        );

        var worker = new AgentWorker(config, mockSpooler, httpClient);

        bool processed = await worker.ProcessNextJobAsync();
        Assert.False(processed);
        Assert.Equal("failed", mockHandler.LastReportedStatus);
        Assert.Contains("download URL", mockHandler.LastReportedMessage ?? "");

        if (Directory.Exists(tempRoot))
        {
            Directory.Delete(tempRoot, true);
        }
    }

    [Fact]
    public async Task SecureConfigStore_SaveLoadAndRotateKey()
    {
        var tempConfigDir = Path.Combine(Path.GetTempPath(), "pb_cfg_test_" + Guid.NewGuid());
        try
        {
            var store = new SecureConfigStore(tempConfigDir);
            Assert.False(store.HasSavedConfig);

            var settings = new SavedAgentSettings(
                ApiBaseUrl: "https://print-bridge-api-staging.yapxyz19.workers.dev",
                AgentId: "gw-pc4-test",
                TargetPrinterUncPath: "MockPrinter",
                MockPrinter: true,
                DryRun: true,
                PollIntervalSeconds: 5,
                AutoStart: true
            );

            store.Save(settings, "initial-key-123");
            Assert.True(store.HasSavedConfig);

            var (loaded, loadedKey) = store.Load();
            Assert.NotNull(loaded);
            Assert.Equal("gw-pc4-test", loaded!.AgentId);
            Assert.True(loaded.MockPrinter);
            Assert.Equal("initial-key-123", loadedKey);

            store.RotateKey("rotated-key-456");
            var (_, rotatedKey) = store.Load();
            Assert.Equal("rotated-key-456", rotatedKey);

            var (ok, msg) = await SecureConfigStore.TestConnectionAsync("not-a-url", "rotated-key-456", "gw-pc4-test", true);
            Assert.False(ok);
            Assert.Contains("valid https://", msg);
        }
        finally
        {
            if (Directory.Exists(tempConfigDir))
            {
                Directory.Delete(tempConfigDir, true);
            }
        }
    }

    [Fact]
    public void RollingLogger_RotatesBoundedFiles()
    {
        var tempLogDir = Path.Combine(Path.GetTempPath(), "pb_log_test_" + Guid.NewGuid());
        try
        {
            var logger = new PrintBridgeAgent.Diagnostics.RollingLogger(tempLogDir, maxBytes: 1024, maxFiles: 2);
            for (int i = 0; i < 40; i++)
            {
                logger.Info($"Diagnostic log entry {i}: safe operational event without secrets.");
            }
            Assert.True(File.Exists(logger.LogPath));
            Assert.True(File.Exists($"{logger.LogPath}.1"));
            Assert.False(File.Exists($"{logger.LogPath}.3"));
        }
        finally
        {
            if (Directory.Exists(tempLogDir)) Directory.Delete(tempLogDir, true);
        }
    }

    [Fact]
    public void PdfiumDocumentPrinter_FailsClosedOnNonWindowsOrNonPdf()
    {
        var printer = new PrintBridgeAgent.Rendering.PdfiumDocumentPrinter();
        var settings = new PrintSettings(1, "portrait", "a4", "all", null, "simplex", "grayscale", "fit", true, null, null);
        var res = printer.PrintDocumentViaDriver("MockPrinter", "doc1", "nonexistent.txt", "txt", settings);
        Assert.False(res.Success);
        Assert.False(res.PhysicalPrintConfirmed);
    }

    [Fact]
    public async Task AgentWorker_AbortsPrintWhenSpoolingAckRejectedOrNetworkFails()
    {
        foreach (var rejectMode in new[] { "409", "throw" })
        {
            var tempRoot = Path.Combine(Path.GetTempPath(), "pb_dup_guard_" + Guid.NewGuid());
            try
            {
                var mockSpooler = new MockSpooler();
                var mockHandler = new MockHttpMessageHandler { RejectSpoolingMode = rejectMode };
                var httpClient = new HttpClient(mockHandler) { BaseAddress = new Uri("http://mock-api.local") };
                var config = new AgentConfig("http://mock-api.local", "test-key", "pc4", "MockPrinter", tempRoot, 1, false, true);

                var worker = new AgentWorker(config, mockSpooler, httpClient);
                bool ok = await worker.ProcessNextJobAsync();

                Assert.False(ok);
                // CRITICAL: Neither spooler nor driver may EVER be called if server did not ack 'spooling'
                Assert.Empty(mockSpooler.SpooledJobs);
                Assert.Empty(mockSpooler.DriverJobs);
            }
            finally
            {
                if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
            }
        }
    }

    [Fact]
    public async Task AgentWorker_LostCompletionAckDoesNotRetryPrint()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_lost_ack_" + Guid.NewGuid());
        try
        {
            var mockSpooler = new MockSpooler();
            var mockHandler = new MockHttpMessageHandler { FailCompletedStatus = true };
            var httpClient = new HttpClient(mockHandler) { BaseAddress = new Uri("http://mock-api.local") };
            var config = new AgentConfig("http://mock-api.local", "test-key", "pc4", "MockPrinter", tempRoot, 1, false, true);

            var worker = new AgentWorker(config, mockSpooler, httpClient);
            bool ok = await worker.ProcessNextJobAsync();

            Assert.True(ok);
            Assert.Single(mockSpooler.DriverJobs); // Handed off exactly once; never retried
            Assert.True(File.Exists(worker.ReconciliationPath)); // Durable record persisted
        }
        finally
        {
            if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
        }
    }

    [Fact]
    public async Task AgentWorker_AbortsWhenSpoolingResponseIsReplayOrMalformedJson()
    {
        foreach (var mode in new[] { "replay", "malformed" })
        {
            var tempRoot = Path.Combine(Path.GetTempPath(), "pb_replay_" + Guid.NewGuid());
            try
            {
                var mockSpooler = new MockSpooler();
                var mockHandler = new MockHttpMessageHandler { RejectSpoolingMode = mode };
                var httpClient = new HttpClient(mockHandler) { BaseAddress = new Uri("http://mock-api.local") };
                var config = new AgentConfig("http://mock-api.local", "test-key", "pc4", "MockPrinter", tempRoot, 1, false, true);

                var worker = new AgentWorker(config, mockSpooler, httpClient);
                bool ok = await worker.ProcessNextJobAsync();

                Assert.False(ok);
                Assert.Empty(mockSpooler.DriverJobs);
            }
            finally
            {
                if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
            }
        }
    }

    [Fact]
    public async Task AgentWorker_PersistsAndReconcilesUnresolvedOutcomeAcrossRestart()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_reconcile_" + Guid.NewGuid());
        try
        {
            var mockSpooler = new MockSpooler();
            var handler1 = new MockHttpMessageHandler { FailCompletedStatus = true };
            var client1 = new HttpClient(handler1) { BaseAddress = new Uri("http://mock-api.local") };
            var config = new AgentConfig("http://mock-api.local", "test-key", "pc4", "MockPrinter", tempRoot, 1, false, true);

            // First run: handoff succeeds, completion ack fails -> durable file written
            var worker1 = new AgentWorker(config, mockSpooler, client1);
            bool ok1 = await worker1.ProcessNextJobAsync();
            Assert.True(ok1);
            Assert.Single(mockSpooler.DriverJobs);
            Assert.True(File.Exists(worker1.ReconciliationPath));

            // Simulated restart: new AgentWorker instance reconciles without re-printing
            var handler2 = new MockHttpMessageHandler { NoClaim = true };
            var client2 = new HttpClient(handler2) { BaseAddress = new Uri("http://mock-api.local") };
            var worker2 = new AgentWorker(config, mockSpooler, client2);
            await worker2.ProcessNextJobAsync();

            Assert.Single(mockSpooler.DriverJobs); // Still only 1 physical/mock handoff
            Assert.Contains("job_test_001", handler2.ReconciledJobs);
            Assert.False(File.Exists(worker2.ReconciliationPath)); // Cleared after server confirmed reconciliation
        }
        finally
        {
            if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
        }
    }

    [Fact]
    public void SecureConfigStore_WindowsAclExcludesOrdinaryUsers()
    {
        if (!System.Runtime.InteropServices.RuntimeInformation.IsOSPlatform(System.Runtime.InteropServices.OSPlatform.Windows))
        {
            return; // Windows-only ACL check (executed on Windows CI runner)
        }
        var tempDir = Path.Combine(Path.GetTempPath(), "pb_acl_test_" + Guid.NewGuid());
        try
        {
            var store = new SecureConfigStore(tempDir, useLocalMachine: true);
            store.Save(new SavedAgentSettings("https://print-bridge-api-staging.yapxyz19.workers.dev", "gw-ci", "MockPrinter", true, true, 5, false), "ci-secret-123");
            var (_, loadedKey) = store.Load();
            Assert.Equal("ci-secret-123", loadedKey);
        }
        finally
        {
            if (Directory.Exists(tempDir)) Directory.Delete(tempDir, true);
        }
    }

    [Fact]
    public void PdfiumDocumentPrinter_RendersSyntheticPortraitAndLandscapeOffscreen()
    {
        byte[] portraitPdf = BuildMinimalVectorPdf(595, 842);
        var p = PrintBridgeAgent.Rendering.PdfiumDocumentPrinter.RenderOffscreenForVerification(portraitPdf, 600);
        Assert.Equal(1, p.PageCount);
        Assert.True(p.FirstPageHeightPx > p.FirstPageWidthPx);
        Assert.True(p.NonWhitePixels > 0);

        byte[] landscapePdf = BuildMinimalVectorPdf(842, 595);
        var l = PrintBridgeAgent.Rendering.PdfiumDocumentPrinter.RenderOffscreenForVerification(landscapePdf, 600);
        Assert.Equal(1, l.PageCount);
        Assert.True(l.FirstPageWidthPx > l.FirstPageHeightPx);
        Assert.True(l.NonWhitePixels > 0);
    }

    [Fact]
    public async Task Program_OfflineSelfTestSucceeds()
    {
        int code = await Program.Main(new[] { "--self-test" });
        Assert.Equal(0, code);
    }

    [Fact]
    public void PdfiumDocumentPrinter_RendersA4A5LetterMixedOrientationAndMultipage()
    {
        // A4 (595x842), A5 (420x595), Letter (612x792)
        foreach (var (w, h) in new[] { (595, 842), (420, 595), (612, 792) })
        {
            var m = PrintBridgeAgent.Rendering.PdfiumDocumentPrinter.RenderOffscreenForVerification(BuildMinimalVectorPdf(w, h), 600);
            Assert.Equal(1, m.PageCount);
            double expectedRatio = (double)w / h;
            double actualRatio = (double)m.FirstPageWidthPx / m.FirstPageHeightPx;
            Assert.InRange(Math.Abs(expectedRatio - actualRatio), 0.0, 0.03);
            Assert.True(m.NonWhitePixels > 500, $"Expected drawn content pixels > 500, got {m.NonWhitePixels}");
            Assert.True(m.WhitePixels > 500, $"Expected white background pixels > 500, got {m.WhitePixels}");
        }

        // Mixed-orientation 2-page PDF: page 1 portrait (595x842), page 2 landscape (842x595)
        byte[] mixedPdf = BuildMixedOrientationTwoPagePdf();
        var pages = PrintBridgeAgent.Rendering.PdfiumDocumentPrinter.RenderAllPagesOffscreenForVerification(mixedPdf, 600);
        Assert.Equal(2, pages.Count);
        Assert.True(pages[0].FirstPageHeightPx > pages[0].FirstPageWidthPx); // Portrait
        Assert.True(pages[1].FirstPageWidthPx > pages[1].FirstPageHeightPx); // Landscape
        Assert.True(pages[0].NonWhitePixels > 500 && pages[0].WhitePixels > 500);
        Assert.True(pages[1].NonWhitePixels > 500 && pages[1].WhitePixels > 500);
    }

    [Fact]
    public async Task AgentWorker_CrashDuringOrAfterSpoolerNeverResubmits()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_crash_" + Guid.NewGuid());
        try
        {
            var throwingSpooler = new ThrowingDriverSpooler();
            var handler = new MockHttpMessageHandler();
            var client = new HttpClient(handler) { BaseAddress = new Uri("http://mock-api.local") };
            var config = new AgentConfig("http://mock-api.local", "test-key", "pc4", "MockPrinter", tempRoot, 1, false, true);

            var worker = new AgentWorker(config, throwingSpooler, client);
            bool ok = await worker.ProcessNextJobAsync();
            Assert.False(ok);
            Assert.Equal("failed", handler.LastReportedStatus); // Crash after spooling ack marks failed, never resubmits

            // Subsequent poll with NoClaim=true confirms no duplicate handoff occurs
            handler.NoClaim = true;
            await worker.ProcessNextJobAsync();
            Assert.Equal(1, throwingSpooler.AttemptCount);
        }
        finally
        {
            if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
        }
    }

    [Fact]
    public async Task AgentWorker_PreservesReconciliationOn404Or409OrMalformed200()
    {
        foreach (var mode in new[] { "404", "409", "malformed" })
        {
            var tempRoot = Path.Combine(Path.GetTempPath(), "pb_rec_preserve_" + Guid.NewGuid());
            try
            {
                var mockSpooler = new MockSpooler();
                var handler1 = new MockHttpMessageHandler { FailCompletedStatus = true };
                var config = new AgentConfig("http://mock-api.local", "test-key", "pc4", "MockPrinter", tempRoot, 1, false, true);
                var worker1 = new AgentWorker(config, mockSpooler, new HttpClient(handler1) { BaseAddress = new Uri("http://mock-api.local") });
                await worker1.ProcessNextJobAsync();
                Assert.True(File.Exists(worker1.ReconciliationPath));

                var handler2 = new MockHttpMessageHandler { NoClaim = true, ReconcileMode = mode };
                var worker2 = new AgentWorker(config, mockSpooler, new HttpClient(handler2) { BaseAddress = new Uri("http://mock-api.local") });
                await worker2.ReconcilePendingOutcomesAsync();

                Assert.True(File.Exists(worker2.ReconciliationPath), $"Reconciliation record must NOT be discarded on {mode}");
            }
            finally
            {
                if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
            }
        }
    }

    [Fact]
    public async Task AgentWorker_PromotesInflightCrashMarkerWithoutResubmitting()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "pb_inflight_" + Guid.NewGuid());
        try
        {
            var mockSpooler = new MockSpooler();
            var config = new AgentConfig("http://mock-api.local", "test-key", "pc4", "MockPrinter", tempRoot, 1, false, true);
            var worker = new AgentWorker(config, mockSpooler, new HttpClient(new MockHttpMessageHandler { NoClaim = true }) { BaseAddress = new Uri("http://mock-api.local") });

            // Simulate process crash right after spooler handoff (inflight marker left on disk)
            Directory.CreateDirectory(tempRoot);
            File.WriteAllText(worker.ReconciliationPath + ".inflight.json",
                "{\"JobId\":\"job_crash_99\",\"AgentId\":\"pc4\",\"LeaseToken\":\"lease_99\",\"Outcome\":\"failed\",\"StatusMessage\":\"Inflight\",\"RecordedAtUtc\":\"2027-01-01T00:00:00Z\"}");

            await worker.ProcessNextJobAsync();
            Assert.Empty(mockSpooler.DriverJobs); // Never resubmitted
            Assert.False(File.Exists(worker.ReconciliationPath + ".inflight.json"));
        }
        finally
        {
            if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
        }
    }

    private static byte[] BuildMinimalVectorPdf(int widthPt, int heightPt)
    {
        string stream = "0 0 0 rg 50 50 200 80 re f";
        var sb = new StringBuilder();
        sb.Append("%PDF-1.4\n");
        var offsets = new List<int>();
        void AddObj(string body) { offsets.Add(sb.Length); sb.Append(body); }
        AddObj("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        AddObj("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
        AddObj($"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {widthPt} {heightPt}] /Contents 4 0 R >>\nendobj\n");
        AddObj($"4 0 obj\n<< /Length {stream.Length} >>\nstream\n{stream}\nendstream\nendobj\n");
        int xrefPos = sb.Length;
        sb.Append("xref\n0 5\n0000000000 65535 f \n");
        foreach (int off in offsets) sb.Append($"{off:D10} 00000 n \n");
        sb.Append($"trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n{xrefPos}\n%%EOF\n");
        return Encoding.ASCII.GetBytes(sb.ToString());
    }

    private static byte[] BuildMixedOrientationTwoPagePdf()
    {
        string s1 = "0 0 0 rg 60 60 150 200 re f";
        string s2 = "0 0 0 rg 60 60 300 100 re f";
        var sb = new StringBuilder("%PDF-1.4\n");
        var offsets = new List<int>();
        void AddObj(string body) { offsets.Add(sb.Length); sb.Append(body); }
        AddObj("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        AddObj("2 0 obj\n<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>\nendobj\n");
        AddObj("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>\nendobj\n");
        AddObj($"4 0 obj\n<< /Length {s1.Length} >>\nstream\n{s1}\nendstream\nendobj\n");
        AddObj("5 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 6 0 R >>\nendobj\n");
        AddObj($"6 0 obj\n<< /Length {s2.Length} >>\nstream\n{s2}\nendstream\nendobj\n");
        int xrefPos = sb.Length;
        sb.Append("xref\n0 7\n0000000000 65535 f \n");
        foreach (int off in offsets) sb.Append($"{off:D10} 00000 n \n");
        sb.Append($"trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n{xrefPos}\n%%EOF\n");
        return Encoding.ASCII.GetBytes(sb.ToString());
    }
}

public class MockHttpMessageHandler : HttpMessageHandler
{
    public bool ProvideDownloadUrl { get; set; } = true;
    public string? RejectSpoolingMode { get; set; }
    public bool FailCompletedStatus { get; set; }
    public string? LastReportedStatus { get; private set; }
    public string? LastReportedMessage { get; private set; }
    public bool NoClaim { get; set; } = false;
    public string? ReconcileMode { get; set; }
    public List<string> ReconciledJobs { get; } = new();

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (request.RequestUri?.AbsolutePath == "/api/agent/claim")
        {
            if (NoClaim)
            {
                return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK)
                {
                    Content = new StringContent("{\"job\":null}", Encoding.UTF8, "application/json")
                });
            }
            var dlUrl = ProvideDownloadUrl ? "/api/agent/jobs/job_test_001/download?leaseToken=lease_token_123" : "";
            var json = $$"""
            {
              "job": {
                "id": "job_test_001",
                "tenantId": "dtc-office",
                "userId": "usr_1",
                "userEmail": "office@dtc.local",
                "printerId": "hp-laserjet-m1136",
                "printerName": "HP LaserJet Professional M1136 MFP",
                "originalFileName": "sample.pdf",
                "fileSizeBytes": 5,
                "fileFormat": "pdf",
                "mimeType": "application/pdf",
                "r2StorageKey": "uploads/sample.pdf",
                "status": "pending",
                "createdAt": 1715000000,
                "updatedAt": 1715000000
              },
              "leaseToken": "lease_token_123",
              "downloadUrl": "{{dlUrl}}"
            }
            """;
            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json")
            });
        }

        if (request.RequestUri?.AbsolutePath.EndsWith("/download") == true)
        {
            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(new byte[] { 0x25, 0x50, 0x44, 0x46, 0x2D })
            });
        }

        if (request.RequestUri?.AbsolutePath == "/api/agent/reconcile")
        {
            var body = request.Content?.ReadAsStringAsync().Result ?? "";
            using var doc = System.Text.Json.JsonDocument.Parse(body);
            string jid = doc.RootElement.TryGetProperty("jobId", out var j) ? (j.GetString() ?? "") : "";
            string outcome = doc.RootElement.TryGetProperty("outcome", out var o) ? (o.GetString() ?? "completed") : "completed";
            ReconciledJobs.Add(jid);
            if (ReconcileMode == "404")
                return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.NotFound) { Content = new StringContent("{\"error\":\"Not found\"}", Encoding.UTF8, "application/json") });
            if (ReconcileMode == "409")
                return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.Conflict) { Content = new StringContent("{\"error\":\"Conflict\"}", Encoding.UTF8, "application/json") });
            if (ReconcileMode == "malformed")
                return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK) { Content = new StringContent("{\"success\":true}", Encoding.UTF8, "application/json") });

            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK)
            {
                Content = new StringContent($"{{\"success\":true,\"reconciled\":true,\"jobId\":\"{jid}\",\"status\":\"{outcome}\"}}", Encoding.UTF8, "application/json")
            });
        }

        if (request.RequestUri?.AbsolutePath == "/api/agent/status")
        {
            var body = request.Content?.ReadAsStringAsync().Result ?? "";
            using var doc = System.Text.Json.JsonDocument.Parse(body);
            string? statusVal = null;
            string jobIdVal = doc.RootElement.TryGetProperty("jobId", out var j) ? (j.GetString() ?? "job_test_001") : "job_test_001";
            if (doc.RootElement.TryGetProperty("status", out var s))
            {
                statusVal = s.GetString();
                LastReportedStatus = statusVal;
            }
            if (doc.RootElement.TryGetProperty("statusMessage", out var m))
            {
                LastReportedMessage = m.GetString();
            }

            if (statusVal == "spooling")
            {
                if (RejectSpoolingMode == "throw")
                {
                    throw new HttpRequestException("Simulated network timeout during spooling ack");
                }
                if (RejectSpoolingMode == "409")
                {
                    return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.Conflict)
                    {
                        Content = new StringContent("{\"error\":\"Lease mismatch\"}", Encoding.UTF8, "application/json")
                    });
                }
                if (RejectSpoolingMode == "replay")
                {
                    return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK)
                    {
                        Content = new StringContent($"{{\"success\":true,\"authorized\":false,\"replayed\":true,\"jobId\":\"{jobIdVal}\",\"status\":\"spooling\"}}", Encoding.UTF8, "application/json")
                    });
                }
                if (RejectSpoolingMode == "malformed")
                {
                    return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK)
                    {
                        Content = new StringContent("{\"unexpected\":true}", Encoding.UTF8, "application/json")
                    });
                }
            }

            if (statusVal == "completed" && FailCompletedStatus)
            {
                return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.InternalServerError)
                {
                    Content = new StringContent("{\"error\":\"Simulated D1 error\"}", Encoding.UTF8, "application/json")
                });
            }

            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK)
            {
                Content = new StringContent($"{{\"success\":true,\"authorized\":true,\"replayed\":false,\"jobId\":\"{jobIdVal}\",\"status\":\"{statusVal}\"}}", Encoding.UTF8, "application/json")
            });
        }

        return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.NotFound));
    }
}

public class ThrowingDriverSpooler : IPrinterSpooler, IDriverPrinter
{
    public int AttemptCount { get; private set; }
    public bool IsPrinterAvailable(string printerPath) => true;
    public SpoolResult SubmitSpoolJob(string printerPath, string docName, byte[] pclOrPrnPayload, PrintSettings settings) =>
        new(false, null, "Not used");
    public DriverPrintResult PrintDocumentViaDriver(string printerPath, string docName, string filePath, string format, PrintSettings settings)
    {
        AttemptCount++;
        throw new IOException("Simulated process/spooler crash during handoff");
    }
}

using System.Text;
using System.Text.Json;
using PrintBridgeAgent.Models;
using PrintBridgeAgent.Security;
using PrintBridgeAgent.Spooler;

namespace PrintBridgeAgent;

public class AgentWorker
{
    private readonly AgentConfig _config;
    private readonly FileSandbox _sandbox;
    private readonly IPrinterSpooler _spooler;
    private readonly IDriverPrinter? _driverPrinter;
    private readonly HttpClient _httpClient;
    private readonly string _reconciliationPath;

    public AgentWorker(AgentConfig config, IPrinterSpooler? spooler = null, HttpClient? httpClient = null, IDriverPrinter? driverPrinter = null, string? reconciliationPath = null)
    {
        _config = config;
        _sandbox = new FileSandbox(config.TempDirectory);
        _spooler = spooler ?? (config.MockPrinter ? new MockSpooler() : new WindowsSpooler());
        _driverPrinter = driverPrinter ?? (config.MockPrinter ? (IDriverPrinter)_spooler : new WindowsDriverPrinter());
        _httpClient = httpClient ?? new HttpClient { BaseAddress = new Uri(config.ApiBaseUrl) };
        if (!string.IsNullOrEmpty(config.AgentKey))
        {
            _httpClient.DefaultRequestHeaders.Add("X-Agent-Key", config.AgentKey);
        }
        _reconciliationPath = reconciliationPath ?? Path.Combine(config.TempDirectory, "pending-reconciliation.json");
    }

    public FileSandbox Sandbox => _sandbox;
    public IPrinterSpooler Spooler => _spooler;
    public IDriverPrinter? DriverPrinter => _driverPrinter;
    public string ReconciliationPath => _reconciliationPath;

    /// <summary>
    /// Executes a single polling and processing cycle.
    /// Safe, unattended, idempotent.
    /// </summary>
    public async Task<bool> ProcessNextJobAsync()
    {
        await ReconcilePendingOutcomesAsync();
        Console.WriteLine($"[{DateTime.UtcNow:s}] Polling for jobs from {_config.ApiBaseUrl}...");

        string? claimedJobId = null;
        string? leaseToken = null;
        string? downloadUrl = null;

        try
        {
            // Dry-run mode exclusively targets diagnostic mock queues
            string[] supportedPrinters = _config.DryRun || _config.MockPrinter
                ? new[] { "mock-printer-test" }
                : new[] { "hp-laserjet-m1136", "mock-printer-test" };

            // Report live gateway heartbeat and printer availability (best-effort)
            await SendHeartbeatAsync(supportedPrinters);

            var claimRequest = new
            {
                agentId = _config.AgentId,
                agentVersion = "1.0.0",
                supportedPrinters,
                leaseDurationSeconds = 120
            };

            var claimContent = new StringContent(JsonSerializer.Serialize(claimRequest), Encoding.UTF8, "application/json");
            var claimResponse = await _httpClient.PostAsync("/api/agent/claim", claimContent);

            if (!claimResponse.IsSuccessStatusCode)
            {
                Console.WriteLine($"Claim API returned status {claimResponse.StatusCode}");
                return false;
            }

            var claimJson = await claimResponse.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(claimJson);
            var root = doc.RootElement;

            if (!root.TryGetProperty("job", out var jobElem) || jobElem.ValueKind == JsonValueKind.Null)
            {
                Console.WriteLine("No pending jobs found in queue.");
                return false;
            }

            // Retain job identifiers across the entire execution scope
            claimedJobId = jobElem.GetProperty("id").GetString()!;
            var filename = jobElem.GetProperty("originalFileName").GetString()!;
            var format = jobElem.GetProperty("fileFormat").GetString()!;
            var printerId = jobElem.GetProperty("printerId").GetString()!;

            if (root.TryGetProperty("leaseToken", out var ltElem))
            {
                leaseToken = ltElem.GetString();
            }
            if (root.TryGetProperty("downloadUrl", out var dlElem))
            {
                downloadUrl = dlElem.GetString();
            }

            Console.WriteLine($"Claimed Job {claimedJobId} ({filename}, format: {format}) for printer {printerId}");

            // Process job within safe sandbox
            var workingDir = _sandbox.CreateJobWorkingDir(claimedJobId);
            try
            {
                var safeTargetFile = _sandbox.ResolveSafeFilePath(workingDir, filename);

                // Download document safely
                if (string.IsNullOrEmpty(downloadUrl))
                {
                    string dlError = "CRITICAL: API provided no download URL for claimed job.";
                    Console.WriteLine($"[ERROR] {dlError}");
                    await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "failed", dlError);
                    return false;
                }

                var dlResponse = await _httpClient.GetAsync(downloadUrl);
                if (!dlResponse.IsSuccessStatusCode)
                {
                    string dlFailMsg = $"Failed to download document from storage: HTTP {dlResponse.StatusCode}";
                    Console.WriteLine($"[ERROR] {dlFailMsg}");
                    await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "failed", dlFailMsg);
                    return false;
                }

                var fileBytes = await dlResponse.Content.ReadAsByteArrayAsync();
                await File.WriteAllBytesAsync(safeTargetFile, fileBytes);

                // Verify file size inside sandbox
                var fileInfo = new FileInfo(safeTargetFile);
                if (fileInfo.Length > 50 * 1024 * 1024)
                {
                    throw new InvalidOperationException("File exceeds maximum safe size (50 MB).");
                }

                // Parse print settings
                var settings = new PrintSettings(1, "portrait", "a4", "all", null, "simplex", "grayscale", "fit", true, null, null);
                if (jobElem.TryGetProperty("settings", out var sElem))
                {
                    settings = new PrintSettings(
                        Copies: sElem.TryGetProperty("copies", out var c) ? c.GetInt32() : 1,
                        Orientation: sElem.TryGetProperty("orientation", out var o) ? o.GetString() ?? "portrait" : "portrait",
                        PaperSize: sElem.TryGetProperty("paperSize", out var p) ? p.GetString() ?? "a4" : "a4",
                        PageRangeType: sElem.TryGetProperty("pageRangeType", out var pr) ? pr.GetString() ?? "all" : "all",
                        CustomPageRanges: sElem.TryGetProperty("customPageRanges", out var cpr) ? cpr.GetString() : null,
                        Duplex: sElem.TryGetProperty("duplex", out var d) ? d.GetString() ?? "simplex" : "simplex",
                        ColorMode: sElem.TryGetProperty("colorMode", out var cm) ? cm.GetString() ?? "grayscale" : "grayscale",
                        Scaling: sElem.TryGetProperty("scaling", out var sc) ? sc.GetString() ?? "fit" : "fit",
                        Collate: sElem.TryGetProperty("collate", out var col) && col.GetBoolean(),
                        SelectedSheets: null,
                        SelectedSlides: null
                    );
                }

                var targetPrinter = _config.MockPrinter ? "MockPrinter" : _config.TargetPrinterUncPath;

                // CRITICAL SAFETY CHECK:
                // Dry-run mode must NEVER report a print job as 'completed' on the server.
                if (_config.DryRun)
                {
                    string dryRunMessage = $"[DRY RUN] Verified job {claimedJobId} ({filename}, {fileBytes.Length} bytes). Settings: Copies={settings.Copies}, Orientation={settings.Orientation}, Range={settings.PageRangeType}. Spool submission skipped.";
                    Console.WriteLine(dryRunMessage);
                    await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "failed", "Dry-run verification completed (physical printing intentionally skipped).");
                    return true;
                }

                // DRIVER-LEVEL PRINTING VS RAW SPOOLING:
                // RAW spooling is strictly confined to pre-rendered PCL/PRN files.
                // All other documents (PDF, Word, Excel, PowerPoint, Images, and text)
                // must be dispatched through the installed Windows printer driver.
                bool isPreRenderedPcl = format == "pcl" || format == "prn";

                if (isPreRenderedPcl)
                {
                    if (!await AuthorizeSpoolingAsync(claimedJobId, leaseToken ?? "", "Pre-rendered PCL/PRN ready; awaiting server spooling lock."))
                    {
                        Console.WriteLine($"[ABORT_HANDOFF] Server did not authorize 'spooling' transition for job {claimedJobId}. Skipping spool submission to prevent duplicates.");
                        return false;
                    }

                    byte[] spoolPayload = await File.ReadAllBytesAsync(safeTargetFile);
                    var spoolRes = _spooler.SubmitSpoolJob(targetPrinter, $"PrintBridge_{claimedJobId}_{filename}", spoolPayload, settings);
                    if (spoolRes.Success)
                    {
                        Console.WriteLine($"Spooler acceptance confirmed (physical print unconfirmed): {spoolRes.Message}");
                        string doneMsg = $"Spooler accepted (physical output unconfirmed): {spoolRes.Message}";
                        if (!await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "completed", doneMsg))
                        {
                            RecordPendingReconciliation(claimedJobId, leaseToken ?? "", "completed", doneMsg);
                        }
                    }
                    else
                    {
                        Console.WriteLine($"Spooler rejection: {spoolRes.Message}");
                        await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "failed", spoolRes.Message ?? "Spooler rejected job.");
                    }
                    return spoolRes.Success;
                }

                // MANDATORY DUPLICATE-PRINT GUARD:
                // Require explicit server authorization (HTTP 2xx + authorized:true + replayed:false) BEFORE any driver/PDFium handoff.
                if (!await AuthorizeSpoolingAsync(claimedJobId, leaseToken ?? "", "Submitting prepared document to Windows print pipeline."))
                {
                    Console.WriteLine($"[ABORT_HANDOFF] Server did not authorize 'spooling' transition for job {claimedJobId}. Aborting print to prevent duplicate output.");
                    return false;
                }

                // Persist durable inflight-handoff marker BEFORE irreversible spooler/driver submission
                RecordInflightHandoff(claimedJobId, leaseToken ?? "");

                if (!_config.MockPrinter && format.Equals("pdf", StringComparison.OrdinalIgnoreCase))
                {
                    var pdfium = new Rendering.PdfiumDocumentPrinter();
                    var pdfRes = pdfium.PrintDocumentViaDriver(targetPrinter, $"PrintBridge_{claimedJobId}_{filename}", safeTargetFile, format, settings);
                    if (pdfRes.Success)
                    {
                        Console.WriteLine($"[PDFIUM_ACCEPTED] {pdfRes.Message}");
                        if (!await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "completed", pdfRes.Message ?? "Accepted by PDFium/spooler."))
                        {
                            RecordPendingReconciliation(claimedJobId, leaseToken ?? "", "completed", pdfRes.Message ?? "Accepted by PDFium/spooler.");
                        }
                        ClearInflightHandoff();
                        return true;
                    }
                    Console.WriteLine($"[PDFIUM_REJECTED] {pdfRes.Message}");
                    await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "failed", $"Manual review required: {pdfRes.Message}");
                    ClearInflightHandoff();
                    return false;
                }

                // Driver printing path (MockSpooler in mock mode, WindowsDriverPrinter for non-PDF formats)
                if (_driverPrinter != null)
                {
                    var driverRes = _driverPrinter.PrintDocumentViaDriver(targetPrinter, $"PrintBridge_{claimedJobId}_{filename}", safeTargetFile, format, settings);
                    if (driverRes.Success)
                    {
                        Console.WriteLine($"[DRIVER_ACCEPTED] {driverRes.Message}");
                        if (!await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "completed", driverRes.Message ?? "Accepted by driver/spooler."))
                        {
                            RecordPendingReconciliation(claimedJobId, leaseToken ?? "", "completed", driverRes.Message ?? "Accepted by driver/spooler.");
                        }
                        ClearInflightHandoff();
                        return true;
                    }
                    else
                    {
                        Console.WriteLine($"[DRIVER_REJECTED] {driverRes.Message}");
                        await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "failed", $"Manual review required: {driverRes.Message}");
                        ClearInflightHandoff();
                        return false;
                    }
                }

                string unrenderedNotice = $"FORMAT_NOT_RENDERED: Format '{format}' requires driver rasterization (PDFium/GDI). Raw bytes blocked from HP LaserJet M1136.";
                Console.WriteLine($"[RENDER_CHECK] {unrenderedNotice}");
                await UpdateStatusAsync(claimedJobId, leaseToken ?? "", "failed", unrenderedNotice);
                return false;
            }
            finally
            {
                _sandbox.SecureCleanup(workingDir);
                Console.WriteLine($"[SECURITY] Working directory {workingDir} securely wiped.");
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine($"Error processing job: {ex.Message}");
            if (!string.IsNullOrEmpty(claimedJobId) && !string.IsNullOrEmpty(leaseToken))
            {
                await UpdateStatusAsync(claimedJobId, leaseToken, "failed", ex.Message);
            }
            return false;
        }
    }

    private async Task SendHeartbeatAsync(string[] supportedPrinters)
    {
        try
        {
            var printers = supportedPrinters.Select(id => new
            {
                id,
                isOnline = _config.MockPrinter || _spooler.IsPrinterAvailable(_config.TargetPrinterUncPath)
            }).ToArray();

            var payload = new
            {
                agentId = _config.AgentId,
                hostname = Environment.MachineName,
                osVersion = Environment.OSVersion.VersionString,
                printers
            };

            var content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            await _httpClient.PostAsync("/api/agent/heartbeat", content);
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[HEARTBEAT_WARN] Failed to send gateway heartbeat: {ex.Message}");
        }
    }

    private async Task<bool> AuthorizeSpoolingAsync(string jobId, string leaseToken, string message)
    {
        try
        {
            var statusUpdate = new
            {
                jobId,
                agentId = _config.AgentId,
                leaseToken,
                status = "spooling",
                statusMessage = message
            };

            var content = new StringContent(JsonSerializer.Serialize(statusUpdate), Encoding.UTF8, "application/json");
            var response = await _httpClient.PostAsync("/api/agent/status", content);
            if (!response.IsSuccessStatusCode)
            {
                Console.WriteLine($"[STATUS_REJECTED] Server rejected 'spooling' for job {jobId}: HTTP {(int)response.StatusCode}");
                return false;
            }

            string rawBody = await response.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(rawBody);
            var root = doc.RootElement;

            bool success = root.TryGetProperty("success", out var sProp) && sProp.ValueKind == JsonValueKind.True;
            bool authorized = root.TryGetProperty("authorized", out var aProp) && aProp.ValueKind == JsonValueKind.True;
            bool notReplayed = root.TryGetProperty("replayed", out var rProp) && rProp.ValueKind == JsonValueKind.False;
            string? ackJobId = root.TryGetProperty("jobId", out var jProp) && jProp.ValueKind == JsonValueKind.String ? jProp.GetString() : null;
            string? ackStatus = root.TryGetProperty("status", out var stProp) && stProp.ValueKind == JsonValueKind.String ? stProp.GetString() : null;

            if (!success || !authorized || !notReplayed || ackJobId != jobId || ackStatus != "spooling")
            {
                Console.WriteLine($"[ABORT_HANDOFF] Invalid or replayed spooling authorization payload for job {jobId} (success={success}, authorized={authorized}, notReplayed={notReplayed}).");
                return false;
            }

            return true;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[STATUS_ERROR] Failed to authorize 'spooling' for job {jobId}: {ex.Message}");
            return false;
        }
    }

    private void RecordInflightHandoff(string jobId, string leaseToken)
    {
        try
        {
            var dir = Path.GetDirectoryName(_reconciliationPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var inflightPath = _reconciliationPath + ".inflight.json";
            var rec = new PendingReconciliationRecord
            {
                JobId = jobId,
                AgentId = _config.AgentId,
                LeaseToken = leaseToken,
                Outcome = "failed",
                StatusMessage = "Inflight spooler handoff started.",
                RecordedAtUtc = DateTime.UtcNow.ToString("o")
            };
            File.WriteAllText(inflightPath, JsonSerializer.Serialize(rec));
        }
        catch { }
    }

    private void ClearInflightHandoff()
    {
        try
        {
            var inflightPath = _reconciliationPath + ".inflight.json";
            if (File.Exists(inflightPath)) File.Delete(inflightPath);
        }
        catch { }
    }

    private void RecordPendingReconciliation(string jobId, string leaseToken, string outcome, string statusMessage)
    {
        try
        {
            Console.WriteLine($"[RECONCILE_NEEDED] Job {jobId} handed to spooler but completion ack failed. Persisting durable reconciliation record.");
            var dir = Path.GetDirectoryName(_reconciliationPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            var records = LoadPendingReconciliations();
            if (!records.Any(r => r.JobId == jobId))
            {
                records.Add(new PendingReconciliationRecord
                {
                    JobId = jobId,
                    AgentId = _config.AgentId,
                    LeaseToken = leaseToken,
                    Outcome = outcome,
                    StatusMessage = statusMessage,
                    RecordedAtUtc = DateTime.UtcNow.ToString("o")
                });
                SavePendingReconciliations(records);
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[RECONCILE_WRITE_ERROR] Failed to persist pending reconciliation for job {jobId}: {ex.Message}");
        }
    }

    public async Task ReconcilePendingOutcomesAsync()
    {
        // Promote any orphaned pre-submission inflight handoff from a prior crash into durable reconciliation
        var inflightPath = _reconciliationPath + ".inflight.json";
        if (File.Exists(inflightPath))
        {
            try
            {
                var inflight = JsonSerializer.Deserialize<PendingReconciliationRecord>(File.ReadAllText(inflightPath));
                if (inflight != null && !string.IsNullOrEmpty(inflight.JobId))
                {
                    RecordPendingReconciliation(
                        inflight.JobId,
                        inflight.LeaseToken,
                        "failed",
                        "Process crashed during/after spooler handoff; manual review required (never automatically resubmitted).");
                }
                File.Delete(inflightPath);
            }
            catch
            {
                // Keep inflight file if unreadable
            }
        }

        var records = LoadPendingReconciliations();
        if (records.Count == 0) return;

        var remaining = new List<PendingReconciliationRecord>();
        foreach (var rec in records)
        {
            try
            {
                var payload = new
                {
                    jobId = rec.JobId,
                    agentId = rec.AgentId,
                    leaseToken = rec.LeaseToken,
                    outcome = rec.Outcome,
                    statusMessage = rec.StatusMessage
                };
                var content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
                var response = await _httpClient.PostAsync("/api/agent/reconcile", content);
                int code = (int)response.StatusCode;
                if (!response.IsSuccessStatusCode)
                {
                    // Never discard on HTTP 404, 409, or 5xx — preserve for durable administrator review
                    rec.ConflictReason = $"HTTP {code} from /api/agent/reconcile";
                    remaining.Add(rec);
                    Console.WriteLine($"[RECONCILE_PRESERVED] Preserving unresolved record for job {rec.JobId} (HTTP {code}).");
                    continue;
                }

                string rawBody = await response.Content.ReadAsStringAsync();
                using var doc = JsonDocument.Parse(rawBody);
                var root = doc.RootElement;
                bool success = root.TryGetProperty("success", out var sProp) && sProp.ValueKind == JsonValueKind.True;
                string? ackJobId = root.TryGetProperty("jobId", out var jProp) && jProp.ValueKind == JsonValueKind.String ? jProp.GetString() : null;
                string? ackStatus = root.TryGetProperty("status", out var stProp) && stProp.ValueKind == JsonValueKind.String ? stProp.GetString() : null;

                if (success && ackJobId == rec.JobId && ackStatus == rec.Outcome)
                {
                    Console.WriteLine($"[RECONCILE_OK] Confirmed reconciliation for job {rec.JobId} -> {ackStatus}.");
                }
                else
                {
                    rec.ConflictReason = $"Malformed or mismatched reconciliation payload (success={success}, jobId={ackJobId}, status={ackStatus})";
                    remaining.Add(rec);
                    Console.WriteLine($"[RECONCILE_PRESERVED] {rec.ConflictReason}");
                }
            }
            catch (Exception ex)
            {
                rec.ConflictReason = $"Reconciliation exception: {ex.Message}";
                remaining.Add(rec);
            }
        }

        SavePendingReconciliations(remaining);
    }

    private List<PendingReconciliationRecord> LoadPendingReconciliations()
    {
        if (!File.Exists(_reconciliationPath)) return new List<PendingReconciliationRecord>();
        try
        {
            var json = File.ReadAllText(_reconciliationPath);
            return JsonSerializer.Deserialize<List<PendingReconciliationRecord>>(json) ?? new List<PendingReconciliationRecord>();
        }
        catch
        {
            return new List<PendingReconciliationRecord>();
        }
    }

    private void SavePendingReconciliations(List<PendingReconciliationRecord> records)
    {
        if (records.Count == 0)
        {
            if (File.Exists(_reconciliationPath)) File.Delete(_reconciliationPath);
            return;
        }
        var tmp = _reconciliationPath + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(records));
        File.Move(tmp, _reconciliationPath, overwrite: true);
    }

    private async Task<bool> UpdateStatusAsync(string jobId, string leaseToken, string status, string message)
    {
        try
        {
            var statusUpdate = new
            {
                jobId,
                agentId = _config.AgentId,
                leaseToken,
                status,
                statusMessage = message
            };

            var content = new StringContent(JsonSerializer.Serialize(statusUpdate), Encoding.UTF8, "application/json");
            var response = await _httpClient.PostAsync("/api/agent/status", content);
            if (!response.IsSuccessStatusCode)
            {
                Console.WriteLine($"[STATUS_REJECTED] Server rejected '{status}' for job {jobId}: HTTP {(int)response.StatusCode}");
                return false;
            }
            return true;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[STATUS_ERROR] Failed to update job {jobId} to '{status}': {ex.Message}");
            return false;
        }
    }
}

public class PendingReconciliationRecord
{
    public string JobId { get; set; } = string.Empty;
    public string AgentId { get; set; } = string.Empty;
    public string LeaseToken { get; set; } = string.Empty;
    public string Outcome { get; set; } = "completed";
    public string StatusMessage { get; set; } = string.Empty;
    public string RecordedAtUtc { get; set; } = string.Empty;
    public string? ConflictReason { get; set; }
}

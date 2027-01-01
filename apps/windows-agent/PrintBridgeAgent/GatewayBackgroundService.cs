using System.Text.Json;
using Microsoft.Extensions.Hosting;
using PrintBridgeAgent.Diagnostics;
using PrintBridgeAgent.Models;
using PrintBridgeAgent.Security;

namespace PrintBridgeAgent;

public record GatewayRuntimeStatus(
    string State,
    string ApiBaseUrl,
    string AgentId,
    bool MockPrinter,
    bool PrinterReachable,
    long LastHeartbeatUtcMs,
    int JobsProcessed,
    string? LastError
);

/// <summary>
/// Native Windows Background Service host for PrintBridgeAgent.
/// Runs continuously at boot before interactive login, with bounded exponential backoff,
/// RollingLogger diagnostics, and status-file IPC for the system tray companion app.
/// </summary>
public class GatewayBackgroundService : BackgroundService
{
    private readonly RollingLogger _logger;
    private readonly string _statusPath;
    private int _jobsProcessed = 0;

    public GatewayBackgroundService(RollingLogger? logger = null, string? statusDir = null)
    {
        _logger = logger ?? new RollingLogger(Path.Combine(SecureConfigStore.DefaultServiceConfigDir, "logs"));
        _statusPath = Path.Combine(statusDir ?? SecureConfigStore.DefaultServiceConfigDir, "status.json");
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (Environment.MachineName.Equals("SILVERTOUCH-PC", StringComparison.OrdinalIgnoreCase))
        {
            _logger.Error("SAFETY ABORT: PrintBridge must never run on SILVERTOUCH-PC.");
            return;
        }

        _logger.Info("PrintBridge Gateway Service starting.");
        int backoffSeconds = 5;

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var store = new SecureConfigStore();
                var (saved, apiKey) = store.Load();
                if (saved == null || string.IsNullOrWhiteSpace(apiKey))
                {
                    WriteStatus(new GatewayRuntimeStatus("Unconfigured", "", $"gw-{Environment.MachineName}", true, false, 0, _jobsProcessed, "Run setup wizard to configure."));
                    await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
                    continue;
                }

                var config = new AgentConfig(
                    ApiBaseUrl: saved.ApiBaseUrl,
                    AgentKey: apiKey,
                    AgentId: saved.AgentId,
                    TargetPrinterUncPath: saved.TargetPrinterUncPath,
                    TempDirectory: Path.Combine(Path.GetTempPath(), "PrintBridgeTemp"),
                    PollIntervalSeconds: Math.Max(3, saved.PollIntervalSeconds),
                    DryRun: saved.DryRun,
                    MockPrinter: saved.MockPrinter
                );

                var worker = new AgentWorker(config);
                bool didWork = await worker.ProcessNextJobAsync();
                if (didWork)
                {
                    _jobsProcessed++;
                    _logger.Info($"Processed queued job (total={_jobsProcessed}, mock={config.MockPrinter}).");
                }

                bool printerOk = config.MockPrinter || worker.Spooler.IsPrinterAvailable(config.TargetPrinterUncPath);
                WriteStatus(new GatewayRuntimeStatus(
                    State: "Connected",
                    ApiBaseUrl: config.ApiBaseUrl,
                    AgentId: config.AgentId,
                    MockPrinter: config.MockPrinter,
                    PrinterReachable: printerOk,
                    LastHeartbeatUtcMs: DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                    JobsProcessed: _jobsProcessed,
                    LastError: null
                ));

                backoffSeconds = config.PollIntervalSeconds;
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.Warn($"Polling cycle error (retrying in {backoffSeconds}s): {ex.Message}");
                WriteStatus(new GatewayRuntimeStatus("Reconnecting", "", $"gw-{Environment.MachineName}", true, false, 0, _jobsProcessed, ex.Message));
                backoffSeconds = Math.Min(60, backoffSeconds * 2);
            }

            try
            {
                await Task.Delay(TimeSpan.FromSeconds(backoffSeconds), stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }

        _logger.Info("PrintBridge Gateway Service stopped cleanly.");
    }

    private void WriteStatus(GatewayRuntimeStatus status)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_statusPath)!);
            File.WriteAllText(_statusPath, JsonSerializer.Serialize(status, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch
        {
            // Status file IPC is best-effort
        }
    }
}

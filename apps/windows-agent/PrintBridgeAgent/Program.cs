using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using PrintBridgeAgent.Models;
using PrintBridgeAgent.Security;
using PrintBridgeAgent.Spooler;

namespace PrintBridgeAgent;

public static class Program
{
    public static async Task<int> Main(string[] args)
    {
        bool runService = args.Contains("--service");
        if (runService)
        {
            using var serviceMutex = new Mutex(true, @"Global\PrintBridgeGatewayAgent_SingleInstance", out bool createdNew);
            if (!createdNew)
            {
                Console.WriteLine("Another PrintBridgeGateway service instance is already running.");
                return 1;
            }

            var builder = Host.CreateApplicationBuilder(args);
            builder.Services.AddWindowsService(options =>
            {
                options.ServiceName = "PrintBridgeGateway";
            });
            builder.Services.AddHostedService<GatewayBackgroundService>();
            var host = builder.Build();
            await host.RunAsync();
            return 0;
        }

        Console.WriteLine("=================================================");
        Console.WriteLine("  Print Bridge by DTC — Windows Print Gateway    ");
        Console.WriteLine("=================================================");

        bool dryRun = args.Contains("--dry-run");
        bool mockPrinter = args.Contains("--mock-printer");
        bool diagnose = args.Contains("--diagnose");
        bool listPrinters = args.Contains("--list-printers");
        bool runSetup = args.Contains("--setup");
        bool runSettings = args.Contains("--settings");

        var store = new SecureConfigStore();

        if (runSetup || runSettings)
        {
            return await RunGuidedSetupAsync(store, isSettingsOnly: runSettings);
        }

        // Load saved DPAPI-protected configuration first; allow environment variable overrides for CI/automation.
        var (saved, savedKey) = store.Load();
        string? apiBaseUrl = Environment.GetEnvironmentVariable("PB_API_URL") ?? saved?.ApiBaseUrl;
        string? agentKey = Environment.GetEnvironmentVariable("PB_AGENT_KEY") ?? savedKey;
        string agentId = Environment.GetEnvironmentVariable("PB_AGENT_ID") ?? saved?.AgentId ?? $"gw-{Environment.MachineName}";
        string printerUnc = Environment.GetEnvironmentVariable("PB_PRINTER_UNC") ?? saved?.TargetPrinterUncPath ?? @"MockPrinter";
        string tempDir = Environment.GetEnvironmentVariable("PB_TEMP_DIR") ?? Path.Combine(Path.GetTempPath(), "PrintBridgeTemp");
        bool effectiveMock = mockPrinter || (saved?.MockPrinter ?? false);
        bool effectiveDryRun = dryRun || (saved?.DryRun ?? false);
        int pollSeconds = saved?.PollIntervalSeconds ?? 5;

        if (listPrinters)
        {
            Console.WriteLine("Configured target printer:");
            Console.WriteLine($"  UNC Path: {printerUnc}");
            Console.WriteLine($"  Mock Mode: {effectiveMock}");
            return 0;
        }

        if (diagnose)
        {
            Console.WriteLine("[DIAGNOSTICS]");
            Console.WriteLine($"  Machine Name:     {Environment.MachineName}");
            Console.WriteLine($"  OS Version:       {Environment.OSVersion}");
            Console.WriteLine($"  64-bit Process:   {Environment.Is64BitProcess}");
            Console.WriteLine($"  Config Store:     {store.ConfigDirectory} (saved: {store.HasSavedConfig})");
            Console.WriteLine($"  API Endpoint:     {apiBaseUrl ?? "(NOT CONFIGURED)"}");
            Console.WriteLine($"  Agent Key Set:    {!string.IsNullOrEmpty(agentKey)}");
            Console.WriteLine($"  Sandbox Path:     {tempDir}");
            Console.WriteLine($"  Target Printer:   {printerUnc}");
            Console.WriteLine($"  Dry Run Mode:     {effectiveDryRun}");
            Console.WriteLine($"  Mock Printer:     {effectiveMock}");

            var spooler = effectiveMock ? (IPrinterSpooler)new MockSpooler() : new WindowsSpooler();
            bool printerOk = spooler.IsPrinterAvailable(printerUnc);
            Console.WriteLine($"  Printer Reachable: {(printerOk || effectiveMock ? "YES" : "NO (Check network/sharing)")}");
            return 0;
        }

        // Fail closed if not configured — offer guided setup instead of cryptic CMD instructions
        if (string.IsNullOrWhiteSpace(apiBaseUrl) || string.IsNullOrWhiteSpace(agentKey))
        {
            Console.WriteLine("No saved configuration found. Starting one-time PrintBridge setup...");
            return await RunGuidedSetupAsync(store, isSettingsOnly: false);
        }

        var config = new AgentConfig(
            ApiBaseUrl: apiBaseUrl,
            AgentKey: agentKey,
            AgentId: agentId,
            TargetPrinterUncPath: printerUnc,
            TempDirectory: tempDir,
            PollIntervalSeconds: pollSeconds,
            DryRun: effectiveDryRun,
            MockPrinter: effectiveMock
        );

        var worker = new AgentWorker(config);

        Console.WriteLine($"Gateway agent initialized. Mode: {(effectiveDryRun ? "DRY-RUN" : "LIVE")}, Printer: {(effectiveMock ? "MOCK" : printerUnc)}");
        Console.WriteLine($"Sandbox isolated to: {config.TempDirectory}");
        Console.WriteLine("Press Ctrl+C to terminate.");

        if (args.Contains("--single-poll"))
        {
            await worker.ProcessNextJobAsync();
            return 0;
        }

        using var cts = new CancellationTokenSource();
        Console.CancelKeyPress += (s, e) =>
        {
            e.Cancel = true;
            cts.Cancel();
        };

        int backoffSeconds = config.PollIntervalSeconds;
        while (!cts.Token.IsCancellationRequested)
        {
            try
            {
                await worker.ProcessNextJobAsync();
                backoffSeconds = config.PollIntervalSeconds;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[RECONNECT] Polling error: {ex.Message}. Retrying in {backoffSeconds}s...");
                backoffSeconds = Math.Min(60, backoffSeconds * 2);
            }

            try
            {
                await Task.Delay(TimeSpan.FromSeconds(backoffSeconds), cts.Token);
            }
            catch (TaskCanceledException)
            {
                break;
            }
        }

        Console.WriteLine("Agent stopped cleanly.");
        return 0;
    }

    private static async Task<int> RunGuidedSetupAsync(SecureConfigStore store, bool isSettingsOnly)
    {
        var (existing, _) = store.Load();
        Console.WriteLine();
        Console.WriteLine(isSettingsOnly ? "--- PrintBridge Settings & Key Rotation ---" : "--- PrintBridge First-Time Setup Wizard ---");

        string defaultUrl = existing?.ApiBaseUrl ?? "https://print-bridge-api-staging.yapxyz19.workers.dev";
        Console.Write($"Server URL [{defaultUrl}]: ");
        string? urlInput = Console.ReadLine()?.Trim();
        string apiUrl = string.IsNullOrWhiteSpace(urlInput) ? defaultUrl : urlInput;

        Console.Write("Gateway API Key (saved encrypted via Windows DPAPI): ");
        string apiKey = ReadPasswordMasked();
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            Console.WriteLine("Setup cancelled: Gateway API Key cannot be empty.");
            return 1;
        }

        string defaultAgentId = existing?.AgentId ?? $"gw-{Environment.MachineName}";
        Console.Write($"Gateway Agent ID [{defaultAgentId}]: ");
        string? idInput = Console.ReadLine()?.Trim();
        string agentId = string.IsNullOrWhiteSpace(idInput) ? defaultAgentId : idInput;

        Console.Write("Use Mock Printer Mode (recommended for staging) [Y/n]: ");
        string? mockInput = Console.ReadLine()?.Trim().ToLowerInvariant();
        bool mockMode = mockInput != "n" && mockInput != "no";

        string printerUnc = "MockPrinter";
        if (!mockMode)
        {
            string defaultUnc = existing?.TargetPrinterUncPath ?? @"\\SILVERTOUCH-PC\HP LaserJet Professional M1136 MFP";
            Console.Write($"Target Printer UNC Path [{defaultUnc}]: ");
            string? uncInput = Console.ReadLine()?.Trim();
            printerUnc = string.IsNullOrWhiteSpace(uncInput) ? defaultUnc : uncInput;
        }

        Console.WriteLine("Testing connection to PrintBridge server...");
        var (ok, message) = await SecureConfigStore.TestConnectionAsync(apiUrl, apiKey, agentId, mockMode);
        Console.WriteLine(ok ? $"  [OK] {message}" : $"  [FAIL] {message}");
        if (!ok)
        {
            Console.Write("Save configuration anyway? [y/N]: ");
            var saveAnyway = Console.ReadLine()?.Trim().ToLowerInvariant();
            if (saveAnyway != "y" && saveAnyway != "yes")
            {
                return 1;
            }
        }

        var settings = new SavedAgentSettings(
            ApiBaseUrl: apiUrl,
            AgentId: agentId,
            TargetPrinterUncPath: printerUnc,
            MockPrinter: mockMode,
            DryRun: mockMode,
            PollIntervalSeconds: 5,
            AutoStart: true
        );
        store.Save(settings, apiKey);
        Console.WriteLine($"Configuration saved securely to: {store.ConfigDirectory}");
        Console.WriteLine("Next time you run PrintBridgeAgent.exe, no CMD environment variables are required.");
        return 0;
    }

    private static string ReadPasswordMasked()
    {
        if (Console.IsInputRedirected)
            return Console.ReadLine() ?? string.Empty;

        var chars = new List<char>();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter)
            {
                Console.WriteLine();
                break;
            }
            if (key.Key == ConsoleKey.Backspace && chars.Count > 0)
            {
                chars.RemoveAt(chars.Count - 1);
                Console.Write("\b \b");
            }
            else if (!char.IsControl(key.KeyChar))
            {
                chars.Add(key.KeyChar);
                Console.Write("*");
            }
        }
        return new string(chars.ToArray());
    }
}

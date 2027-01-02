using System.Diagnostics;

namespace PrintBridgeConnect;

public static class Program
{
    public const string PrinterName = "PrintBridge by DTC - Office Printer";

    public static async Task<int> Main(string[] args)
    {
        Console.WriteLine("PrintBridge Connect by DTC — Local IPP Service");

        if (args.Contains("--register-printer"))
        {
            return RegisterWindowsPrinter();
        }
        if (args.Contains("--unregister-printer"))
        {
            return UnregisterWindowsPrinter();
        }

        string? captureDir = GetArg(args, "--capture-dir");
        string? ippLogPath = GetArg(args, "--ipp-log");
        string? cloudUrl = GetArg(args, "--cloud-url");
        string? deviceToken = GetArg(args, "--device-token");
        string? employeeName = GetArg(args, "--employee");
        string? queueDir = GetArg(args, "--queue-dir");

        ICloudJobSubmitter submitter;
        if (!string.IsNullOrWhiteSpace(cloudUrl))
        {
            string qPath = queueDir ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PrintBridgeConnect", "pending-queue");
            submitter = new CloudApiJobSubmitter(new HttpClient(), cloudUrl, deviceToken ?? "", employeeName ?? "Employee", new LocalPendingQueue(qPath));
        }
        else
        {
            var enrolled = EnrollmentStore.Load();
            if (enrolled != null && string.IsNullOrWhiteSpace(captureDir))
            {
                string qPath = queueDir ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PrintBridgeConnect", "pending-queue");
                submitter = new CloudApiJobSubmitter(new HttpClient(), enrolled.ServerUrl, enrolled.DeviceToken, enrolled.EmployeeName, new LocalPendingQueue(qPath));
            }
            else
            {
                submitter = new MockCloudJobSubmitter(captureDir);
            }
        }

        await using var server = new IppServer(submitter, IppServer.DefaultPort, ippLogPath);
        server.Start();
        Console.WriteLine($"Listening on {server.EndpointUrl}");
        if (args.Contains("--smoke"))
        {
            return 0;
        }

        using var cts = new CancellationTokenSource();
        if (submitter is CloudApiJobSubmitter cloudSubmitter)
        {
            _ = Task.Run(async () =>
            {
                int backoffSeconds = 10;
                while (!cts.Token.IsCancellationRequested)
                {
                    try
                    {
                        await Task.Delay(TimeSpan.FromSeconds(backoffSeconds), cts.Token);
                        int flushed = await cloudSubmitter.FlushPendingAsync(cts.Token);
                        backoffSeconds = flushed > 0 ? 10 : Math.Min(60, backoffSeconds + 10);
                    }
                    catch (OperationCanceledException) { break; }
                    catch { backoffSeconds = Math.Min(60, backoffSeconds + 10); }
                }
            }, cts.Token);
        }

        await Task.Delay(Timeout.Infinite, cts.Token);
        return 0;
    }

    private static int RegisterWindowsPrinter()
    {
        if (!OperatingSystem.IsWindows())
        {
            Console.WriteLine("[REGISTER_SKIP] Printer registration is Windows-only.");
            return 1;
        }
        string exePath = Environment.ProcessPath ?? Process.GetCurrentProcess().MainModule?.FileName ?? "PrintBridgeConnect.exe";
        if (!IsPortOpen("127.0.0.1", IppServer.DefaultPort))
        {
            Process.Start(new ProcessStartInfo(exePath)
            {
                UseShellExecute = true,
                WindowStyle = ProcessWindowStyle.Hidden
            });
            for (int i = 0; i < 20 && !IsPortOpen("127.0.0.1", IppServer.DefaultPort); i++)
            {
                Thread.Sleep(500);
            }
        }
        if (!IsPortOpen("127.0.0.1", IppServer.DefaultPort))
        {
            Console.Error.WriteLine($"PrintBridgeConnect listener did not become ready on 127.0.0.1:{IppServer.DefaultPort}.");
            return 1;
        }
        string ippUrl = $"http://127.0.0.1:{IppServer.DefaultPort}/ipp/dtc-office/";
        string ps = $@"
$ErrorActionPreference = 'Continue'

$p = Get-Printer -Name '{PrinterName}' -ErrorAction SilentlyContinue
if (-not $p) {{
  try {{
    Add-Printer -Name '{PrinterName}' -IppURL '{ippUrl}' -ErrorAction Stop
  }} catch {{
    Write-Warning ""Add-Printer -IppURL failed ($($_.Exception.Message)); trying Windows 10 PrintUIEntry fallback...""
    $proc = Start-Process -FilePath 'rundll32.exe' -ArgumentList 'printui.dll,PrintUIEntry','/if','/b','{PrinterName}','/r','{ippUrl}','/m','Microsoft IPP Class Driver','/q' -PassThru -NoNewWindow
    if (-not $proc.WaitForExit(30000)) {{
      try {{ $proc.Kill() }} catch {{}}
      Write-Warning 'PrintUIEntry fallback timed out after 30s.'
    }}
  }}
}}
$p2 = Get-Printer -Name '{PrinterName}' -ErrorAction SilentlyContinue
if ($p2) {{
  $p2 | Format-List Name,DriverName,PortName,PrinterStatus
  exit 0
}} else {{
  Write-Error 'Printer {PrinterName} was not registered via Add-Printer -IppURL or PrintUIEntry fallback.'
  exit 1
}}
";
        return RunPowerShell(ps);
    }

    private static string? GetArg(string[] args, string flag)
    {
        int idx = Array.IndexOf(args, flag);
        return idx >= 0 && idx + 1 < args.Length ? args[idx + 1] : null;
    }

    private static int UnregisterWindowsPrinter()
    {
        if (!OperatingSystem.IsWindows()) return 1;
        string portUrl = $"http://127.0.0.1:{IppServer.DefaultPort}/ipp/dtc-office/";
        string ps = $@"
Remove-Printer -Name '{PrinterName}' -ErrorAction SilentlyContinue
Remove-PrinterPort -Name '{portUrl}' -ErrorAction SilentlyContinue
Write-Host 'Unregistered {PrinterName}'
";
        return RunPowerShell(ps);
    }

    private static bool IsPortOpen(string host, int port)
    {
        try
        {
            using var tcp = new System.Net.Sockets.TcpClient();
            var iar = tcp.BeginConnect(host, port, null, null);
            return iar.AsyncWaitHandle.WaitOne(500, false) && tcp.Connected;
        }
        catch
        {
            return false;
        }
    }

    private static int RunPowerShell(string script)
    {
        var psi = new ProcessStartInfo("powershell.exe", $"-NoProfile -ExecutionPolicy Bypass -Command \"{script.Replace("\"", "\\\"")}\"")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false
        };
        using var proc = Process.Start(psi)!;
        string stdout = proc.StandardOutput.ReadToEnd();
        string stderr = proc.StandardError.ReadToEnd();
        proc.WaitForExit();
        if (!string.IsNullOrWhiteSpace(stdout)) Console.WriteLine(stdout);
        if (!string.IsNullOrWhiteSpace(stderr)) Console.Error.WriteLine(stderr);
        return proc.ExitCode;
    }
}

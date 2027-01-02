using System.Diagnostics;

namespace PrintBridgeConnect;

public static class Program
{
    public const string PrinterName = "PrintBridge by DTC — Office Printer";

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

        string? captureDir = null;
        int capIdx = Array.IndexOf(args, "--capture-dir");
        if (capIdx >= 0 && capIdx + 1 < args.Length)
        {
            captureDir = args[capIdx + 1];
        }

        await using var server = new IppServer(new MockCloudJobSubmitter(captureDir), IppServer.DefaultPort);
        server.Start();
        Console.WriteLine($"Listening on {server.EndpointUrl}");
        if (args.Contains("--smoke"))
        {
            return 0;
        }
        await Task.Delay(Timeout.Infinite);
        return 0;
    }

    private static int RegisterWindowsPrinter()
    {
        if (!OperatingSystem.IsWindows())
        {
            Console.WriteLine("[REGISTER_SKIP] Printer registration is Windows-only.");
            return 1;
        }
        string portUrl = $"http://127.0.0.1:{IppServer.DefaultPort}/ipp/dtc-office/";
        string ps = $@"
$ErrorActionPreference = 'Stop'
$driver = Get-PrinterDriver -Name 'Microsoft IPP Class Driver' -ErrorAction SilentlyContinue
if (-not $driver) {{
  Add-PrinterDriver -Name 'Microsoft IPP Class Driver' -ErrorAction Stop
}}
if (-not (Get-PrinterPort -Name '{portUrl}' -ErrorAction SilentlyContinue)) {{
  Add-PrinterPort -Name '{portUrl}' -ErrorAction Stop
}}
if (-not (Get-Printer -Name '{PrinterName}' -ErrorAction SilentlyContinue)) {{
  Add-Printer -Name '{PrinterName}' -DriverName 'Microsoft IPP Class Driver' -PortName '{portUrl}' -ErrorAction Stop
}}
Get-Printer -Name '{PrinterName}' | Format-List Name,DriverName,PortName,PrinterStatus
";
        return RunPowerShell(ps);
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

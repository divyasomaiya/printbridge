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

        string? captureDir = null;
        int capIdx = Array.IndexOf(args, "--capture-dir");
        if (capIdx >= 0 && capIdx + 1 < args.Length)
        {
            captureDir = args[capIdx + 1];
        }

        string? ippLogPath = null;
        int logIdx = Array.IndexOf(args, "--ipp-log");
        if (logIdx >= 0 && logIdx + 1 < args.Length)
        {
            ippLogPath = args[logIdx + 1];
        }

        await using var server = new IppServer(new MockCloudJobSubmitter(captureDir), IppServer.DefaultPort, ippLogPath);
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
        string exePath = Environment.ProcessPath ?? Process.GetCurrentProcess().MainModule?.FileName ?? "PrintBridgeConnect.exe";
        string ippUrl = $"http://127.0.0.1:{IppServer.DefaultPort}/ipp/dtc-office/";
        string ps = $@"
$ErrorActionPreference = 'Continue'
$portOpen = $false
try {{
  $tcp = New-Object System.Net.Sockets.TcpClient
  $iar = $tcp.BeginConnect('127.0.0.1', {IppServer.DefaultPort}, $null, $null)
  if ($iar.AsyncWaitHandle.WaitOne(500, $false) -and $tcp.Connected) {{ $portOpen = $true }}
  $tcp.Close()
}} catch {{}}

if (-not $portOpen) {{
  Start-Process -FilePath '{exePath}' -WindowStyle Hidden
  for ($i = 0; $i -lt 20; $i++) {{
    Start-Sleep -Milliseconds 500
    try {{
      $tcp = New-Object System.Net.Sockets.TcpClient
      $iar = $tcp.BeginConnect('127.0.0.1', {IppServer.DefaultPort}, $null, $null)
      if ($iar.AsyncWaitHandle.WaitOne(500, $false) -and $tcp.Connected) {{
        $portOpen = $true
        $tcp.Close()
        break
      }}
      $tcp.Close()
    }} catch {{}}
  }}
}}

if (-not $portOpen) {{
  Write-Error 'PrintBridgeConnect listener did not become ready on 127.0.0.1:{IppServer.DefaultPort}.'
  exit 1
}}

$p = Get-Printer -Name '{PrinterName}' -ErrorAction SilentlyContinue
if (-not $p) {{
  try {{
    Add-Printer -Name '{PrinterName}' -IppURL '{ippUrl}' -ErrorAction Stop
  }} catch {{
    Write-Error ""Add-Printer -IppURL failed: $($_.Exception.Message)""
  }}
}}
$p2 = Get-Printer -Name '{PrinterName}' -ErrorAction SilentlyContinue
if ($p2) {{
  $p2 | Format-List Name,DriverName,PortName,PrinterStatus
  exit 0
}} else {{
  Write-Error 'Printer {PrinterName} was not registered via Add-Printer -IppURL.'
  exit 1
}}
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

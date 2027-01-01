<#
.SYNOPSIS
  PrintBridge by DTC — One-Time Windows 10/11 x64 Gateway Installer
  Supports: -Install, -Upgrade (preserves DPAPI config), -Uninstall
  SAFETY: Refuses to run on SILVERTOUCH-PC.
#>
param(
  [ValidateSet("Install", "Upgrade", "Uninstall")]
  [string]$Mode = "Install",
  [string]$SourceExe = ".\PrintBridgeAgent.exe",
  [string]$InstallDir = "C:\PrintBridge"
)

$ErrorActionPreference = "Stop"

if ($env:COMPUTERNAME -eq "SILVERTOUCH-PC") {
  Write-Error "ABORTED: PrintBridge must NEVER be installed or run on SILVERTOUCH-PC."
  exit 1
}

$taskName = "PrintBridgeAgent"
$targetExe = Join-Path $InstallDir "PrintBridgeAgent.exe"

if ($Mode -eq "Uninstall") {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed scheduled task '$taskName'. Saved config in %LOCALAPPDATA%\PrintBridge was preserved."
  exit 0
}

if (-not (Test-Path $SourceExe)) {
  Write-Error "Source executable not found at '$SourceExe'."
  exit 1
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item -Path $SourceExe -Destination $targetExe -Force

if ($Mode -eq "Install") {
  Write-Host "Running one-time DPAPI setup wizard..."
  & $targetExe --setup
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Setup wizard did not complete. Auto-start task was not registered."
    exit 1
  }
}

$action = New-ScheduledTaskAction -Execute $targetExe -Argument "--mock-printer --dry-run" -WorkingDirectory $InstallDir
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "PrintBridge by DTC Windows Print Gateway (mock-safe default)" -Force | Out-Null
Write-Host "PrintBridgeAgent installed to $targetExe and auto-start task '$taskName' registered."
Write-Host "Mode: mock-printer dry-run (safe default). DPAPI configuration in %LOCALAPPDATA%\PrintBridge is preserved across upgrades."

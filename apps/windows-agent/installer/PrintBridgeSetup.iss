; PrintBridge by DTC — One-Click Windows 10/11 x64 Installer (Inno Setup)
; SAFETY: Refuses to install on SILVERTOUCH-PC. Preserves %PROGRAMDATA%\PrintBridge on upgrade.

[Setup]
AppId={{8F6A9A2B-7B41-4A1E-9C35-3A8D5E110001}
AppName=PrintBridge by DTC
AppVersion=1.0.0
AppPublisher=DTC
DefaultDirName={autopf}\PrintBridge
DefaultGroupName=PrintBridge by DTC
OutputDir=..\dist-installer
OutputBaseFilename=PrintBridgeSetup-win-x64
Compression=lzma
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
MinVersion=10.0

[Files]
Source: "..\dist\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\dist-tray\PrintBridgeTray.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\PrintBridge Companion"; Filename: "{app}\PrintBridgeTray.exe"
Name: "{group}\PrintBridge Setup & Key Rotation"; Filename: "{app}\PrintBridgeTray.exe"; Parameters: "--setup"
Name: "{group}\Uninstall PrintBridge"; Filename: "{uninstallexe}"

[Registry]
Root: HKLM; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "PrintBridgeTray"; ValueData: """{app}\PrintBridgeTray.exe"""; Flags: uninsdeletevalue

[Run]
; Register and start native Windows background service (starts automatically at boot before login)
Filename: "sc.exe"; Parameters: "stop PrintBridgeGateway"; Flags: runhidden waituntilterminated; StatusMsg: "Updating PrintBridge background service..."
Filename: "sc.exe"; Parameters: "delete PrintBridgeGateway"; Flags: runhidden waituntilterminated
Filename: "sc.exe"; Parameters: "create PrintBridgeGateway binPath= ""\""{app}\PrintBridgeAgent.exe\"" --service"" start= delayed-auto DisplayName= ""PrintBridge by DTC Gateway"""; Flags: runhidden waituntilterminated
Filename: "sc.exe"; Parameters: "failure PrintBridgeGateway reset= 86400 actions= restart/5000/restart/15000/restart/60000"; Flags: runhidden waituntilterminated
Filename: "sc.exe"; Parameters: "start PrintBridgeGateway"; Flags: runhidden waituntilterminated
Filename: "{app}\PrintBridgeTray.exe"; Parameters: "--setup"; Description: "Launch PrintBridge Setup Wizard"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "taskkill.exe"; Parameters: "/F /IM PrintBridgeTray.exe"; Flags: runhidden waituntilterminated; RunOnceId: "KillTray"
Filename: "sc.exe"; Parameters: "stop PrintBridgeGateway"; Flags: runhidden waituntilterminated; RunOnceId: "StopSvc"
Filename: "sc.exe"; Parameters: "delete PrintBridgeGateway"; Flags: runhidden waituntilterminated; RunOnceId: "DelSvc"

[Code]
function InitializeSetup(): Boolean;
var
  CompName: String;
begin
  CompName := Uppercase(GetComputerNameString());
  if CompName = 'SILVERTOUCH-PC' then
  begin
    MsgBox('SAFETY ABORT: PrintBridge must NEVER be installed on SILVERTOUCH-PC.', mbCriticalError, MB_OK);
    Result := False;
    exit;
  end;
  Result := True;
end;

; PrintBridge Connect by DTC — Employee Workstation Installer (Test Build)
; Completely separate from PC4 Gateway (PrintBridgeSetup-win-x64.exe).

[Setup]
AppId={{9B7C1D2E-4F5A-4B6C-8D9E-1A2B3C4D5E6F}
AppName=PrintBridge Connect by DTC (Demo)
AppVersion=0.1.0-poc
AppPublisher=DTC
DefaultDirName={localappdata}\PrintBridgeConnect
DefaultGroupName=PrintBridge Connect by DTC
OutputDir=..\dist-installer
OutputBaseFilename=PrintBridgeConnectSetup-test
Compression=lzma
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
MinVersion=10.0

[Files]
Source: "..\dist\PrintBridgeConnect.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\PrintBridge Connect"; Filename: "{app}\PrintBridgeConnect.exe"
Name: "{group}\Uninstall PrintBridge Connect"; Filename: "{uninstallexe}"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "PrintBridgeConnect"; ValueData: """{app}\PrintBridgeConnect.exe"""; Flags: uninsdeletevalue

[Run]
Filename: "{app}\PrintBridgeConnect.exe"; Flags: runhidden nowait; StatusMsg: "Starting PrintBridge Connect listener..."
Filename: "{app}\PrintBridgeConnect.exe"; Parameters: "--register-printer"; Flags: runhidden waituntilterminated; StatusMsg: "Registering PrintBridge by DTC - Office Printer..."

[UninstallRun]
Filename: "taskkill.exe"; Parameters: "/F /IM PrintBridgeConnect.exe"; Flags: runhidden waituntilterminated; RunOnceId: "KillConnect"
Filename: "{app}\PrintBridgeConnect.exe"; Parameters: "--unregister-printer"; Flags: runhidden waituntilterminated; RunOnceId: "UnregPrinter"

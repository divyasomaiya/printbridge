# Windows Compatibility Matrix — PrintBridge by DTC

| Operating System | Architecture | Status | Notes |
| --- | --- | --- | --- |
| **Windows 10 (22H2+)** | x64 | **Supported (Primary: PC4)** | .NET 8 self-contained `win-x64` executable; DPAPI encrypted storage; Task Scheduler auto-start |
| **Windows 11** | x64 | **Supported** | Same `win-x64` self-contained build |
| **Windows 7 SP1** (`SILVERTOUCH-PC`) | x86/x64 | **NOT Supported / OFF-LIMITS** | .NET 8 does not support Windows 7. We will **not** downgrade the main agent to an unsupported runtime. `SILVERTOUCH-PC` must never be modified. |

## Service / Startup Notes
- `install-printbridge.ps1` uses Task Scheduler (`-AtLogOn`, single instance, restart 3x every 1 min) so `CurrentUser` DPAPI credentials in `%LOCALAPPDATA%\PrintBridge\agent.key.dat` remain decryptable automatically.
- For headless boot-time startup without interactive login, configure a dedicated local account (e.g., `PC4\PrintBridgeSvc`) and run `--setup` under that account once.

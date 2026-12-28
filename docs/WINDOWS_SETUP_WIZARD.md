# PrintBridge Windows First-Time Setup Wizard (No CMD Variables Required)

## Quick Start on PC4 (Windows 10 x64)
1. Download the latest **`PrintBridgeAgent-win-x64`** artifact from GitHub Actions (`https://github.com/divyasomaiya/printbridge/actions`).
2. Extract `PrintBridgeAgent.exe` to `C:\PrintBridge\PrintBridgeAgent.exe`.
3. Double-click `PrintBridgeAgent.exe` (or run `PrintBridgeAgent.exe --setup`).
4. Follow the guided prompts:
   - **Server URL**: default is `https://print-bridge-api-staging.yapxyz19.workers.dev`
   - **Gateway API Key**: masked input, saved encrypted with **Windows DPAPI** (`DataProtectionScope.CurrentUser`) in `%LOCALAPPDATA%\PrintBridge\agent.key.dat`.
   - **Printer Mode**: choose **Y** for Mock Printer Mode on staging.
   - **Live Connection Test**: sends a heartbeat to `/api/agent/heartbeat` to verify connectivity before saving.
5. Future runs require **zero** CMD environment variables — just run `PrintBridgeAgent.exe`.

## Rotating Your Gateway API Key (No CMD Needed)
Run:
```cmd
PrintBridgeAgent.exe --settings
```
Enter the new rotated key, confirm the live connection test succeeds, and it replaces the encrypted DPAPI file automatically.

## Automatic Startup & Reconnection
- Follow `docs/PC4_SERVICE_SETUP.md` to register `PrintBridgeAgent.exe` in Windows Task Scheduler under a dedicated local service account (`PC4\PrintBridgeSvc`).
- Built-in bounded exponential backoff (`5s → 10s → 20s → 60s max`) automatically reconnects after PC restarts or temporary network drops.

## Safety Notice
- **NEVER** install or run this on `SILVERTOUCH-PC`.
- Keep staging in **Mock Mode** with the queue **paused** until physical printing is separately approved.

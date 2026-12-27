# PC4 Windows Automatic Startup & Service Setup — Print Bridge by DTC

> **SAFETY**: Install and run **only on PC4** (Windows 10 22H2 x64, 12 GB RAM). **NEVER** install software, create services, or run scripts on `SILVERTOUCH-PC`.

## 1. Purpose
Allows PrintBridgeAgent on PC4 to run automatically on boot without manual daily startup, process eligible overnight queued jobs when PC4 comes online, and safely recover after restarts or network hiccups.

## 2. Service Account & Printer Access
- **Do not** run as `LocalSystem` if network share authentication to `\\SILVERTOUCH-PC\HP LaserJet Professional M1136 MFP` fails — `LocalSystem` has no LAN credentials for remote SMB printer shares.
- Use a dedicated local/domain Windows user account on PC4 (e.g., `PC4\PrintBridgeSvc`) that:
  - Has **no** interactive admin rights beyond what is required.
  - Has already verified access to the shared printer (`\\SILVERTOUCH-PC\HP LaserJet Professional M1136 MFP`).
  - Owns the dedicated sandbox directory (`C:\PrintBridgeTemp`).

## 3. Recommended Automatic Startup (Task Scheduler — No External Tools Required)
Using Windows Task Scheduler on PC4 (no third-party service wrapper required):
1. Create a task named `PrintBridgeAgent`.
2. **Trigger**: At startup (delay 30 seconds for networking).
3. **Security Options**: Run whether user is logged on or not, using `PC4\PrintBridgeSvc`.
4. **Action**:
   - Program: `C:\PrintBridge\PrintBridgeAgent.exe`
   - Arguments (staging mock-only first): `--mock-printer --dry-run`
   - Environment variables configured in a wrapper `.cmd` outside Git (`PB_API_URL`, `PB_AGENT_KEY`).
5. **Settings**:
   - If the task fails, restart every **1 minute**, up to **3 attempts** (bounded retry/backoff).
   - Do **not** start a new instance if already running (prevents duplicate-print polling).

## 4. Duplicate-Print & Crash Recovery Guarantees
- `claimJob()` only re-claims jobs in `claimed` state whose lease expired.
- Jobs in `rendering` or `spooling` state are **never** automatically re-claimed after a crash, preventing duplicate physical printing of jobs that may already have entered the Windows spooler.
- Always run staging verification with `--mock-printer --dry-run` before enabling unattended mode.

## 5. Verification Checklist on PC4
```cmd
set PB_API_URL=https://print-bridge-api-staging.yapxyz19.workers.dev
set PB_AGENT_KEY=<your-staging-agent-key>
PrintBridgeAgent.exe --diagnose
PrintBridgeAgent.exe --single-poll --mock-printer --dry-run
```

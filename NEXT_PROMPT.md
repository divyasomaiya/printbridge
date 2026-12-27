# NEXT_PROMPT.md — Phase 4: PC4 Mock Test, PDFium Printing & Production Prep

## Goal
Verify the Windows 10 gateway agent (**PC4**) against the live isolated staging environment (`https://print-bridge-api-staging.yapxyz19.workers.dev`) using `--mock-printer --dry-run`, evaluate/implement PDFium-based prepared-PDF printing (BSD-3-Clause), and prepare production hardening.

## Nontechnical PC4 Checklist (28 Dec 2026, ~2 PM IST)
1. **Download** the latest `PrintBridgeAgent.exe` (`win-x64`) artifact from GitHub Actions: `https://github.com/divyasomaiya/printbridge/actions`.
2. **Copy** it to `C:\PrintBridge\PrintBridgeAgent.exe` on **PC4** (never `SILVERTOUCH-PC`).
3. **Configure staging credentials** via environment variables (do not save secrets in Git):
   ```cmd
   set PB_API_URL=https://print-bridge-api-staging.yapxyz19.workers.dev
   set PB_AGENT_KEY=<your-staging-agent-key>
   ```
4. **Run mock-only diagnostics**:
   ```cmd
   PrintBridgeAgent.exe --diagnose
   PrintBridgeAgent.exe --single-poll --mock-printer --dry-run
   ```
5. **Verify**:
   - Gateway heartbeat appears as **online** in `/admin` → Overview & Gateways.
   - Staging queue remains **paused**.
   - Offline queued job is processed safely in mock mode only once owner approves an isolated mock test.
6. **Automatic startup**: Follow [docs/PC4_SERVICE_SETUP.md](docs/PC4_SERVICE_SETUP.md) using a dedicated Windows service account (`PC4\PrintBridgeSvc`).
7. **Controlled physical print test**: Only after separate explicit owner approval.

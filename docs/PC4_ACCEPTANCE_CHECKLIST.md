# PC4 Acceptance Checklist (Nontechnical Owner Guide)

**Target Machine:** `PC4` (Windows 10 22H2 x64, 12 GB RAM)  
**NEVER USE:** `SILVERTOUCH-PC` (Windows 7 SP1 — strictly off-limits)

> [!CAUTION]
> **Two-Stage Gate:** Complete **Stage 1 (Mock Acceptance)** first while the queue is **PAUSED** and **Mock Mode** is enabled. Do **NOT** unpause the queue or print physical pages until Stage 1 passes 100% and you explicitly approve Stage 2.

---

## Before You Start (Download & Mandatory Checksum Verification)
1. On **PC4**, open your browser and go to the latest successful **Build Windows Agent** run in GitHub Actions.
2. Download **both**:
   - `PrintBridgeSetup-win-x64` (`PrintBridgeSetup-win-x64.exe`)
   - `PrintBridge-release-meta` (`SHA256SUMS.txt`)
3. **MANDATORY Checksum Check:** Open PowerShell on PC4 and run:
   ```powershell
   Get-FileHash "$env:USERPROFILE\Downloads\PrintBridgeSetup-win-x64.exe" -Algorithm SHA256
   ```
   Confirm the hash matches `PrintBridgeSetup-win-x64.exe` in `SHA256SUMS.txt`. **Do not install if the hash does not match.**
4. Have your **Staging Gateway API Key** ready (never paste it into chat or documents).

---

## Stage 1: Mock Acceptance (Queue PAUSED, No Physical Paper)

### Step 1.1 — One-Click Installation
1. Double-click `PrintBridgeSetup-win-x64.exe`.
2. Click **Yes** on the Windows Administrator prompt.
3. Complete the installer wizard. It will:
   - Install `PrintBridgeAgent.exe` and `PrintBridgeTray.exe` into `C:\Program Files\PrintBridge`.
   - Register the `PrintBridgeGateway` Windows service (Delayed Auto-Start, automatic crash restart).
   - Launch the **PrintBridge Setup Wizard** automatically.
4. **Expected Result:** Installer finishes without errors; Setup Wizard opens.

### Step 1.2 — First-Time Setup Wizard (Mock Mode)
1. Enter **Server URL:** `https://print-bridge-api-staging.yapxyz19.workers.dev`
2. Paste your **Gateway API Key** (masked input).
3. Select **Mode:** `Mock Mode (Testing — No Physical Printing)`.
4. Select **Printer:** `mock-printer-test`.
5. Click **Test Connection**, then click **Save & Start**.
6. **Expected Result:**
   - Green status: `Cloud Connected` and `Gateway Service Running`.
   - Closing the window minimizes PrintBridge to the system tray (bottom-right near the clock) without stopping the background service.

### Step 1.3 — Verify Heartbeat & Service Recovery
1. Open the Staging Admin Dashboard (`https://print-bridge-api-staging.yapxyz19.workers.dev`) and log in as Admin.
2. Check **Gateway & Printer Status**: confirm `PC4` shows **Online** with a recent heartbeat timestamp.
3. **Reboot Test:** Restart **PC4**. Do **not** run any manual commands after reboot.
4. Wait 60 seconds after Windows reaches the login screen (even before signing in, or right after signing in), then refresh the Admin Dashboard.
5. **Expected Result:** `PC4` automatically reconnects and reports **Online** again.

### Step 1.4 — Verify Queue Pause & Duplicate Protection
1. Confirm the Admin Dashboard shows **Queue: PAUSED**.
2. Submit a 1-page synthetic test PDF to `mock-printer-test`.
3. **Expected Result:** Job stays `pending` (does **not** print or claim while paused).
4. Cancel the test job from the dashboard.

---

## Stage 2: Physical Printing (REQUIRES SEPARATE OWNER APPROVAL)

> [!WARNING]
> **Do not proceed to Stage 2** unless Stage 1 is 100% green and you explicitly approve a single-page attended physical print test on HP LaserJet M1136.

1. Open **PrintBridge Tray** -> **Settings** (requires Windows Administrator).
2. Switch **Mode** from `Mock Mode` to `Production / Physical` (or point to the approved production URL when deployed).
3. Select the shared **HP LaserJet M1136** printer and click **Test Connection**.
4. Submit **1 single-page synthetic test PDF** (not a confidential invoice) with `1 copy`.
5. Unpause the queue briefly, observe the single physical page print cleanly (check orientation, margins, barcode readability), then **pause the queue again** until full office rollout is approved.

---

## Failure Recovery & Rollback
- **If the service stops or shows Offline:** Open **PrintBridge Tray** -> click **Restart Gateway Service** (or run `sc.exe start PrintBridgeGateway` as Administrator).
- **If a key is rotated:** Open **PrintBridge Tray** -> **Rotate Gateway Key**, paste the new key, and click **Save**.
- **If an upgrade fails or you need to roll back:**
  1. Open Windows **Settings -> Apps -> PrintBridge by DTC -> Uninstall** (or run `C:\Program Files\PrintBridge\unins000.exe`).
  2. Note: `%PROGRAMDATA%\PrintBridge` (your encrypted config) is preserved unless you manually delete it.
  3. Re-run the previous known-good `PrintBridgeSetup-win-x64.exe` installer.

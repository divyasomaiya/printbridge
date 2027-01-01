# PrintBridge by DTC — Release Candidate (`v1.0.0-rc1`) & Tomorrow's PC4 Handover

## 1. Included Release Artifacts (Built via GitHub Actions)
- **One-Click Windows x64 Installer**: `PrintBridgeSetup-win-x64.exe` (GitHub Actions artifact `PrintBridgeSetup-win-x64`) — installs `PrintBridgeAgent.exe` (native Windows Background Service `PrintBridgeGateway` starting at boot before login) + `PrintBridgeTray.exe` (system tray companion + setup wizard) under `C:\Program Files\PrintBridge\`.
- **Portable Windows x64 ZIP**: `PrintBridge-win-x64-portable.zip` (artifact `PrintBridge-win-x64-portable`, includes all native dependencies and `install-printbridge.ps1`).
- **Standalone Gateway EXE**: `PrintBridgeAgent.exe` (artifact `PrintBridgeAgent-win-x64`, `IncludeNativeLibrariesForSelfExtract=true`).
- **Release Checksums & Source**: `SHA256SUMS.txt` and `PrintBridge-source-rc1.zip` (artifact `PrintBridge-release-meta`, verified automatically in Windows CI).
- **Android Test APK**: `app-debug.apk` (artifact `PrintBridge-android-test-apk`, HTTPS-only WebView + file picker).
- **PWA Assets**: `apps/web/public/manifest.json`, `icon.svg`, `sw.js` (caches static shell only, never API/documents).
- **QR Distribution**: `apps/qr/generate-qr.mjs` + `apps/qr/printbridge-staging-qr-poster.html` (clearly labeled `TESTING-ONLY (STAGING)`).

## 2. Tomorrow's Simple Owner Actions on PC4 (No CMD Commands Required)
Follow **[docs/PC4_ACCEPTANCE_CHECKLIST.md](PC4_ACCEPTANCE_CHECKLIST.md)** for the full step-by-step guide:
1. **MANDATORY Checksum Check & Stage 1 (Mock Acceptance — Queue PAUSED):** Download **`PrintBridgeSetup-win-x64`** and **`PrintBridge-release-meta`** (`SHA256SUMS.txt`), verify the SHA256 hash in PowerShell, run `PrintBridgeSetup-win-x64.exe` on **PC4** (never `SILVERTOUCH-PC`), configure Staging URL + Gateway API Key + Mock Mode (`mock-printer-test`), verify PC4 Online in `/admin`, and reboot PC4 to confirm automatic reconnection.
2. **Stage 2 (Physical Printing — Separate Owner Approval Required):** Only after Stage 1 passes and you explicitly approve, follow `docs/PHYSICAL_PRINT_TEST_PLAN.md` for a single-page synthetic test print.

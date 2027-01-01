# PrintBridge by DTC — Release Candidate (`v1.0.0-rc1`) & Tomorrow's PC4 Handover

## 1. Included Release Artifacts (Built via GitHub Actions)
- **One-Click Windows x64 Installer**: `PrintBridgeSetup-win-x64.exe` (GitHub Actions artifact `PrintBridgeSetup-win-x64`) — installs `PrintBridgeAgent.exe` (native Windows Background Service `PrintBridgeGateway` starting at boot before login) + `PrintBridgeTray.exe` (system tray companion + setup wizard) under `C:\Program Files\PrintBridge\`.
- **Portable Windows x64 ZIP**: `PrintBridge-win-x64-portable.zip` (artifact `PrintBridge-win-x64-portable`).
- **Standalone Gateway EXE**: `PrintBridgeAgent.exe` (artifact `PrintBridgeAgent-win-x64`).
- **Android Test APK**: `app-debug.apk` (artifact `PrintBridge-android-test-apk`, HTTPS-only WebView + file picker).
- **PWA Assets**: `apps/web/public/manifest.json`, `icon.svg`, `sw.js` (caches static shell only, never API/documents).
- **QR Distribution**: `apps/qr/generate-qr.mjs` + `apps/qr/printbridge-staging-qr-poster.html` (clearly labeled `TESTING-ONLY (STAGING)`).

## 2. Tomorrow's Simple Owner Actions on PC4 (No CMD Commands Required)
1. Open `https://github.com/divyasomaiya/printbridge/actions` → latest green **Build Windows Agent** run → download **`PrintBridgeSetup-win-x64`**.
2. Run **`PrintBridgeSetup-win-x64.exe`** on **PC4** (never `SILVERTOUCH-PC`).
3. In the **Setup & Credentials** window that opens automatically:
   - Server URL: `https://print-bridge-api-staging.yapxyz19.workers.dev`
   - Paste your staging **Gateway API Key**
   - Leave **Mock Printer Mode** checked for initial verification
   - Click **Test Connection & Save** (saved encrypted via Windows DPAPI in `%PROGRAMDATA%\PrintBridge`)
4. Confirm the system tray icon shows **Connected** and PC4 appears as **online** in `https://print-bridge-api-staging.yapxyz19.workers.dev/admin`.
5. Only when ready for the attended single-page test print, follow `docs/PHYSICAL_PRINT_TEST_PLAN.md`.

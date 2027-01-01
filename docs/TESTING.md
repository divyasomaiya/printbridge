# Testing Guide — Print Bridge by DTC

## Build & Run Commands
```bash
# Install dependencies
npm ci

# Build TypeScript packages in dependency order
npm run build -w @print-bridge/shared
npm run build -w @print-bridge/renderers
npm run build -w @print-bridge/api

# Run Node.js test suite
node --test tests/**/*.test.js

# Run .NET agent tests
dotnet test apps/windows-agent/PrintBridgeAgent.Tests/PrintBridgeAgent.Tests.csproj
```

## Current Test Counts (Phase 4.7.2)
- **Node.js / TypeScript**: **49 passed, 0 failed** (`tests/api/api.test.js`, `tests/e2e/e2e.test.js`, `tests/preview/pdf-composer.test.js`, `tests/renderers/renderers.test.js`, `tests/shared/shared.test.js` — includes real `node:sqlite` D1 schema & rate-limit tests)
- **.NET xUnit**: **20 passed, 0 failed** (`apps/windows-agent/PrintBridgeAgent.Tests/PrintBridgeAgent.Tests.csproj`)

## Continuous Integration
- `.github/workflows/ci-node.yml`: Runs TypeScript builds and Node.js tests on `ubuntu-latest`.
- `.github/workflows/build-windows.yml`: Restores, tests (including Windows ACLs and A4/A5/Letter/mixed-orientation PDFium rendering), publishes self-contained `PrintBridgeAgent.exe` (with native libs) and `PrintBridgeTray.exe`, packages `PrintBridge-win-x64-portable.zip`, verifies `--diagnose` & `--self-test` on standalone/portable/installed packages, tests silent Inno Setup install, service start/stop/restart, `qfailure` recovery, config-preserving upgrade, and uninstall, and generates/verifies `SHA256SUMS.txt` on `windows-latest`.
- `.github/workflows/build-android.yml`: Builds the HTTPS-only Android test APK (`PrintBridge-android-test-apk`).

## Format & Print Setting Status
| Area | Status |
| --- | --- |
| Shared validators (`copies`, color, duplex, paper size, page range, magic bytes) | Implemented & unit tested |
| Renderers (Text, PDF, Image, Office, HTML) | Modular adapters; Office requires external engine in non-dry-run |
| Cloudflare Access RS256/JWKS auth | Implemented & regression tested with mocked JWKS |
| Staff RBAC, PBKDF2, session `tokenVersion` revocation, retention cleanup | Implemented & regression tested |
| Duplicate-print prevention (`spooling` ack gate, atomic/idempotent D1 transition) | Implemented & regression tested (.NET + Node.js) |
| Windows `FileSandbox`, `MockSpooler`, `SecureConfigStore` ACLs, `PdfiumDocumentPrinter` | Implemented & tested (offscreen PDFium + Windows CI ACLs) |
| Physical printing on HP LaserJet M1136 MFP | **UNTESTED** (requires Stage 1 + Stage 2 owner approval) |

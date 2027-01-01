# Print Bridge by DTC — Current Status

**Last Updated**: 2027-01-01 (Phase 4.6 — Final Release Acceptance)
**Branch**: `feat/print-bridge-mvp-11127241142862166970`
**Last Verified Base Commit**: `77cda739fa3c5c3a757d36f4af73064b019cbd2f`

## Environment & Hardware Status
| Component | Status | Notes |
| --- | --- | --- |
| Cloudflare Worker (`print-bridge-api`) | Not Deployed | Production untouched; awaits staging sign-off & owner approval |
| Production D1 (`print-bridge-d1`) | Provisioned | ID `3aa0a5f9-6087-46ea-ba88-e57727f6073b`; 6 tables exist — do **not** reapply `0001_init.sql` |
| Production R2 (`print-bridge-documents`) | Provisioned | Private access only; update lifecycle rules before prod deploy |
| Staging Worker (`print-bridge-api-staging`) | **Deployed & Secrets Verified** | `https://print-bridge-api-staging.yapxyz19.workers.dev` (Version `d8d57923-4722-4021-9168-066086a2210e`); `ADMIN_PASSWORD`, `EMPLOYEE_AUTH_SECRET`, and rotated `GATEWAY_API_KEY` set; queue paused; `mock-printer-test` only |
| Staging D1 (`print-bridge-d1-staging`) | Migrated (8 tables) | ID `090f9c11-b624-496f-9107-36e0ba752453` (APAC); `0001_init.sql`, `0001_staging_seed.sql`, `0002_phase3_1_staff_and_retention.sql` applied |
| Staging R2 (`print-bridge-documents-staging`) | Provisioned | Private access; 2-day `delete-temp-documents` + 7-day `abort-incomplete-multipart` rules |
| Windows Gateway, PDFium Engine & Installer | **Built & Packaged in CI** | `Docnet.Core` PDFium (`PdfiumDocumentPrinter`), `%PROGRAMDATA%\PrintBridge` Admin/SYSTEM ACLs, `PrintBridgeGateway` service, `PrintBridgeTray` GUI, `PrintBridgeSetup-win-x64.exe`, `SHA256SUMS.txt`, `PrintBridge-source-rc1.zip` |
| Android Test APK & QR Poster | **Built & Packaged** | HTTPS-only WebView APK (`PrintBridge-android-test-apk`), QR generator (`apps/qr/`) |
| PC4 (Windows 10 22H2 x64, 12 GB RAM) | Authorized Gateway | Ready for one-click `PrintBridgeSetup-win-x64.exe` install by owner |
| SILVERTOUCH-PC (Windows 7 SP1, ~5 TB data) | **OFF-LIMITS** | Never install, configure, modify, or run scripts on this host |
| Physical Printing (HP LaserJet M1136 MFP) | **UNTESTED** | Attended single-page plan in `docs/PHYSICAL_PRINT_TEST_PLAN.md` (awaits owner approval) |

## Verified Automated Tests (Phase 4.6)
- Node.js / TypeScript: **40 passed, 0 failed**
- .NET xUnit (`PrintBridgeAgent.Tests`): **11 passed, 0 failed**
- `PrintBridgeTray` (WinForms `net8.0-windows`): **0 warnings, 0 errors**

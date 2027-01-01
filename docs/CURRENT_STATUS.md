# Print Bridge by DTC — Current Status

**Last Updated**: 2027-01-01 (Phase 4.7.2 — Real SQLite D1, Alpha-Composited PDFium, Non-Admin ACLs & Rate Limiting)
**Branch**: `feat/print-bridge-mvp-11127241142862166970`
**Last Verified Base Commit**: `d2d3374`

## Environment & Hardware Status
| Component | Status | Notes |
| --- | --- | --- |
| Cloudflare Worker (`print-bridge-api`) | Not Deployed | Production untouched; awaits staging sign-off & owner approval |
| Production D1 (`print-bridge-d1`) | Provisioned | ID `3aa0a5f9-6087-46ea-ba88-e57727f6073b`; 6 tables exist — do **not** reapply `0001_init.sql` |
| Production R2 (`print-bridge-documents`) | Provisioned | Private access only; update lifecycle rules before prod deploy |
| Staging Worker (`print-bridge-api-staging`) | Deployed (2026-12-28) | `https://print-bridge-api-staging.yapxyz19.workers.dev` (Version `d8d57923-4722-4021-9168-066086a2210e`); `queue_paused=true` (verified 2 Jan 2027); `mock-printer-test` only; deploy Phase 4.7.2 API **before** running Phase 4.7.2 PC4 agent (`docs/DEPLOYMENT_RUNBOOK.md` Section 4) |
| Staging D1 (`print-bridge-d1-staging`) | Migrated (8 tables) | ID `090f9c11-b624-496f-9107-36e0ba752453` (APAC); `0001_init.sql`, `0001_staging_seed.sql`, `0002_phase3_1_staff_and_retention.sql` applied; verified via `node:sqlite` |
| Staging R2 (`print-bridge-documents-staging`) | Provisioned | Private access; 2-day `delete-temp-documents` + 7-day `abort-incomplete-multipart` rules |
| Windows Gateway, PDFium Engine & Installer | **Hardened & Self-Tested in CI** | Alpha-over-white PDFium compositing (`--self-test`), genuine non-admin Windows user ACL denial (`pb_std_user`), service lifecycle + upgrade preservation, `SHA256SUMS.txt` |
| Android Test APK & QR Poster | **Built & Packaged** | HTTPS-only WebView APK (`PrintBridge-android-test-apk`), QR generator (`apps/qr/`) |
| PC4 (Windows 10 22H2 x64, 12 GB RAM) | Authorized Gateway | Ready for mandatory checksum verification + one-click `PrintBridgeSetup-win-x64.exe` install (`docs/PC4_ACCEPTANCE_CHECKLIST.md`) |
| SILVERTOUCH-PC (Windows 7 SP1, ~5 TB data) | **OFF-LIMITS** | Never install, configure, modify, or run scripts on this host |
| Physical Printing (HP LaserJet M1136 MFP) | **UNTESTED** | Attended single-page plan in `docs/PHYSICAL_PRINT_TEST_PLAN.md` (awaits owner approval); see `docs/RELEASE_ACCEPTANCE_MATRIX.md` |

## Verified Automated Tests (Phase 4.7.2)
- Node.js / TypeScript: **49 passed, 0 failed** (includes real `node:sqlite` D1 schema & D1 rate-limiting tests)
- .NET xUnit (`PrintBridgeAgent.Tests`): **20 passed, 0 failed**
- `PrintBridgeTray` (WinForms `net8.0-windows`): **Built & packaged in Windows CI**

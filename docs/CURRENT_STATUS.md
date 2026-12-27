# Print Bridge by DTC — Current Status

**Last Updated**: 2026-12-27 (Phase 3.1 — Batch 4)
**Branch**: `feat/print-bridge-mvp-11127241142862166970`
**Last Verified Base Commit**: `9eef603e337508ceddd69c2d9b546d755d7bddf6`

## Environment & Hardware Status
| Component | Status | Notes |
| --- | --- | --- |
| Cloudflare Worker (`print-bridge-api`) | Not Deployed | Production untouched; awaits staging sign-off & owner approval |
| Production D1 (`print-bridge-d1`) | Provisioned | ID `3aa0a5f9-6087-46ea-ba88-e57727f6073b`; 6 tables exist — do **not** reapply `0001_init.sql` |
| Production R2 (`print-bridge-documents`) | Provisioned | Private access only; update lifecycle rule to accommodate 48h pending retention before prod deploy |
| Staging Worker (`print-bridge-api-staging`) | **Deployed (Phase 3.2 Real Preview)** | `https://print-bridge-api-staging.yapxyz19.workers.dev` (Version `d8d57923-4722-4021-9168-066086a2210e`); queue paused; `mock-printer-test` only; custom PDF.js + `pdf-lib` preview live |
| Staging D1 (`print-bridge-d1-staging`) | Migrated (8 tables) | ID `090f9c11-b624-496f-9107-36e0ba752453` (APAC); `0001_init.sql` + `0001_staging_seed.sql` + `0002_phase3_1_staff_and_retention.sql` applied |
| Staging R2 (`print-bridge-documents-staging`) | Provisioned | Private access only; 2-day `delete-temp-documents` + 7-day `abort-incomplete-multipart` lifecycle rules |
| PC4 (Windows 10 22H2 x64, 12 GB RAM) | Authorized Gateway | Startup guide in `docs/PC4_SERVICE_SETUP.md`; owner checklist in `NEXT_PROMPT.md` |
| SILVERTOUCH-PC (Windows 7 SP1, ~5 TB data) | **OFF-LIMITS** | Never install, configure, modify, or run scripts on this host |
| Physical Printing (HP LaserJet M1136 MFP) | **UNTESTED** | Network reachability verified; physical paper output not yet tested |

## Verified Automated Tests (Phase 3.2)
- Node.js / TypeScript: **38 passed, 0 failed** (includes 7 `pdf-lib` PrintComposer acceptance tests)
- .NET xUnit (`PrintBridgeAgent.Tests`): **8 passed, 0 failed**
- Live staging asset & endpoint checks (`d8d57923`): **8 passed, 0 failed**

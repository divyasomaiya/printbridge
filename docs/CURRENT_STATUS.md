# Print Bridge by DTC — Current Status

**Last Updated**: 2026-12-27 (Phase 3.1 — Batch 3)
**Branch**: `feat/print-bridge-mvp-11127241142862166970`
**Last Verified Base Commit**: `54e5c487071392e89b7b6c07f4f54d4821b17af4`

## Environment & Hardware Status
| Component | Status | Notes |
| --- | --- | --- |
| Cloudflare Worker (`print-bridge-api`) | Not Deployed | Production untouched; awaits staging sign-off & owner approval |
| Production D1 (`print-bridge-d1`) | Provisioned | ID `3aa0a5f9-6087-46ea-ba88-e57727f6073b`; 6 tables exist — do **not** reapply `0001_init.sql` |
| Production R2 (`print-bridge-documents`) | Provisioned | Private access only; update lifecycle rule to accommodate 48h pending retention before prod deploy |
| Staging Worker (`print-bridge-api-staging`) | **Deployed (Restricted)** | `https://print-bridge-api-staging.yapxyz19.workers.dev` (Version `1b66d052-5c63-4d0e-8c7e-5d49dd0e044b`); queue paused; `mock-printer-test` only (Batch 3 not deployed yet) |
| Staging D1 (`print-bridge-d1-staging`) | Provisioned | ID `090f9c11-b624-496f-9107-36e0ba752453` (APAC); `0001_init.sql` + `0001_staging_seed.sql` applied; `0002_phase3_1_staff_and_retention.sql` ready (not yet applied) |
| Staging R2 (`print-bridge-documents-staging`) | Provisioned | Private access only; 1-day lifecycle rule `delete-temp-documents` (update to 2 days for 48h pending retention) |
| PC4 (Windows 10 22H2 x64, 12 GB RAM) | Authorized Gateway | Startup guide prepared in `docs/PC4_SERVICE_SETUP.md`; owner unavailable until 2026-12-28 ~2 PM IST |
| SILVERTOUCH-PC (Windows 7 SP1, ~5 TB data) | **OFF-LIMITS** | Never install, configure, modify, or run scripts on this host |
| Physical Printing (HP LaserJet M1136 MFP) | **UNTESTED** | Network reachability verified; physical paper output not yet tested |

## Verified Automated Tests (Phase 3.1 Batch 3)
- Node.js / TypeScript: **31 passed, 0 failed**
- .NET xUnit (`PrintBridgeAgent.Tests`): **8 passed, 0 failed** (unchanged; no C# edits in this batch)

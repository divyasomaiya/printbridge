# Print Bridge by DTC — Current Status

**Last Updated**: 2027-01-01 (Phase 4)
**Branch**: `feat/print-bridge-mvp-11127241142862166970`
**Last Verified Base Commit**: `b1bc1a6ed2eb1370147765cc2529e5b2a978b415`

## Environment & Hardware Status
| Component | Status | Notes |
| --- | --- | --- |
| Cloudflare Worker (`print-bridge-api`) | Not Deployed | Production untouched; awaits staging sign-off & owner approval |
| Production D1 (`print-bridge-d1`) | Provisioned | ID `3aa0a5f9-6087-46ea-ba88-e57727f6073b`; 6 tables exist — do **not** reapply `0001_init.sql` |
| Production R2 (`print-bridge-documents`) | Provisioned | Private access only; update lifecycle rules before prod deploy |
| Staging Worker (`print-bridge-api-staging`) | **Deployed & Secrets Verified** | `https://print-bridge-api-staging.yapxyz19.workers.dev` (Version `d8d57923-4722-4021-9168-066086a2210e`); `ADMIN_PASSWORD`, `EMPLOYEE_AUTH_SECRET`, and rotated `GATEWAY_API_KEY` set; queue paused; `mock-printer-test` only |
| Staging D1 (`print-bridge-d1-staging`) | Migrated (8 tables) | ID `090f9c11-b624-496f-9107-36e0ba752453` (APAC); `0001_init.sql`, `0001_staging_seed.sql`, `0002_phase3_1_staff_and_retention.sql` applied |
| Staging R2 (`print-bridge-documents-staging`) | Provisioned | Private access; 2-day `delete-temp-documents` + 7-day `abort-incomplete-multipart` rules |
| Windows Agent (`PrintBridgeAgent`) | DPAPI Setup Wizard Ready | Commit `b1bc1a6`; `--setup` / `--settings` wizard, DPAPI storage, heartbeat, backoff reconnect |
| PC4 (Windows 10 22H2 x64, 12 GB RAM) | Authorized Gateway | Local setup & mock test pending owner on PC4 (remote VM has no PC4 desktop access) |
| SILVERTOUCH-PC (Windows 7 SP1, ~5 TB data) | **OFF-LIMITS** | Never install, configure, modify, or run scripts on this host |
| Physical Printing (HP LaserJet M1136 MFP) | **UNTESTED** | Attended single-page plan in `docs/PHYSICAL_PRINT_TEST_PLAN.md` (awaits owner approval) |

## Verified Automated Tests (Phase 4)
- Node.js / TypeScript: **38 passed, 0 failed**
- .NET xUnit (`PrintBridgeAgent.Tests`): **9 passed, 0 failed** (includes `SecureConfigStore_SaveLoadAndRotateKey`)
- Live staging checks (2027-01-01): **6 passed, 0 failed** (`/` 200, `/admin` 200, `/api/printers` mock-only 200, unauth/bad-key/bad-pw all 401)

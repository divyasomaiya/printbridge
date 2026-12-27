# Print Bridge by DTC — Current Status

**Last Updated**: 2026-12-26 (Phase 2.1)
**Branch**: `feat/print-bridge-mvp-11127241142862166970`
**Last Verified Base Commit**: `318bcb8c06c30086a3aaf10195e609379bea14b3`

## Environment & Hardware Status
| Component | Status | Notes |
| --- | --- | --- |
| Cloudflare Worker (`print-bridge-api`) | Not Deployed | Ready for staging setup first; production deployment awaits owner approval |
| Production D1 (`print-bridge-d1`) | Provisioned | ID `3aa0a5f9-6087-46ea-ba88-e57727f6073b`; 6 tables exist — do **not** reapply `0001_init.sql` |
| Production R2 (`print-bridge-documents`) | Provisioned | Private access only; 1-day expiration rule |
| Queue State | Paused | `queue_paused=true`, `max_copies_limit=50` |
| Staging Worker (`print-bridge-api-staging`) | **Deployed (Restricted)** | `https://print-bridge-api-staging.yapxyz19.workers.dev` (Version `1b66d052-5c63-4d0e-8c7e-5d49dd0e044b`); queue paused; `mock-printer-test` only; owner must set staging secrets & Access policy |
| Staging D1 (`print-bridge-d1-staging`) | Provisioned | ID `090f9c11-b624-496f-9107-36e0ba752453` (APAC); 6 tables + `0001_staging_seed.sql` applied (`dtc-staging`, `queue_paused=true`, `max_copies_limit=5`) |
| Staging R2 (`print-bridge-documents-staging`) | Provisioned | Private access only; 1-day lifecycle rule `delete-temp-documents` |
| PC4 (Windows 10 22H2 x64, 12 GB RAM) | Authorized Gateway | Diagnostics ran; network reachability to printer confirmed |
| SILVERTOUCH-PC (Windows 7 SP1, ~5 TB data) | **OFF-LIMITS** | Never install, configure, modify, or run scripts on this host |
| Physical Printing (HP LaserJet M1136 MFP) | **UNTESTED** | Network reachability verified; physical paper output not yet tested |

## Readiness Summary
- **Staging Readiness**: **Deployed & smoke-tested** — remaining owner actions: set staging secrets (`GATEWAY_API_KEY`, `ADMIN_PASSWORD`, `EMPLOYEE_AUTH_SECRET`), attach Cloudflare Access to restrict the staging URL, and run PC4 mock test.
- **Production Deployment Readiness**: **Not ready yet** — blockers: distributed rate limiting, restricted CORS, Turnstile frontend integration (if enabled), safe handling of untrusted Office/HTML documents, and physical printing verification.
- **Physical Printing Readiness**: **Untested** — requires attended test on PC4 after staging/production deployment.

## Verified Automated Tests (Phase 2.1)
- Node.js / TypeScript: **24 passed, 0 failed**
- .NET xUnit (`PrintBridgeAgent.Tests`): **8 passed, 0 failed**
- GitHub Actions: `.github/workflows/build-windows.yml` + `.github/workflows/ci-node.yml` (`npm ci` fixed via synced `package-lock.json`)

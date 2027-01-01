# Changelog — Print Bridge by DTC

## Phase 4.7.2 (2027-01-01) — Real SQLite D1 Schema Fix, Alpha-Over-White PDFium, Non-Admin CI & D1 Rate Limiting
- **D1 Schema & Real SQLite Verification (`apps/api/src/index.ts`, `tests/api/api.test.ts`)**: Fixed `cleanupExpired()` to use `document_deleted_at` (since `r2_storage_key` is `NOT NULL` in `0001_init.sql`), fixed `audit_logs` `INSERT` columns (`event_type, job_id, actor`), fixed SQLite single-quote literals in `system_settings` queries, and added a real `node:sqlite` (`DatabaseSync`) integration test executing `0001_init.sql` + `0001_staging_seed.sql` + `0002_phase3_1_staff_and_retention.sql`.
- **PDFium Transparency & Pixel Verification (`PdfiumDocumentPrinter.cs`, `Program.cs`)**: Added BGRA alpha-over-white compositing (`CountCompositedPixels`) and `e.Graphics.Clear(Color.White)`, verifying both `NonWhitePixels` and `WhitePixels` (`12,298` content + `241,502` white background pixels in `--self-test`).
- **Windows Non-Admin CI Permission Test (`.github/workflows/build-windows.yml`)**: Created a genuine standard Windows user (`pb_std_user`) in CI and verified read/write denial on protected `agent.key.dat` and `config.json`.
- **D1-Backed Login Rate Limiting (`apps/api/src/index.ts`)**: Added `checkRateLimit` / `recordRateLimitHit` (`429` after failed logins) backed by `audit_logs`, compatible with `*.workers.dev` free tier.
- **Release Acceptance Matrix**: Created [`docs/RELEASE_ACCEPTANCE_MATRIX.md`](RELEASE_ACCEPTANCE_MATRIX.md) and updated [`docs/DEPLOYMENT_RUNBOOK.md`](DEPLOYMENT_RUNBOOK.md) with gateway-to-API ordering and exact rollback version `d8d57923-4722-4021-9168-066086a2210e`.
- **Tests**: Node.js **49 passed, 0 failed**; .NET xUnit **20 passed, 0 failed**.

## Phase 4.7.1 (2027-01-01) — Replay-Safe Handoff, 48m/48h Retention, Safe Cancel & Packaged Self-Test
- **Replay-Safe Printing & Durable Reconciliation (`apps/api/src/index.ts`, `AgentWorker.cs`)**: `updateJobStatus()` now validates `leaseToken` and `lease_expires_at` before replay checks and returns `{ authorized: true, replayed: false }` vs `{ authorized: false, replayed: true }`. `AuthorizeSpoolingAsync()` validates the JSON payload (`success && authorized && !replayed && jobId && status == "spooling"`). Lost completion acks persist `pending-reconciliation.json` and reconcile via `POST /api/agent/reconcile` without re-printing.
- **Document Retention & R2 Failure Safety (`cancelJob`, `updateJobStatus`, `cleanupExpired`)**: Removed premature R2 deletion from terminal state transitions; terminal documents are retained 48 minutes (`TERMINAL_DOC_RETENTION_MS`) before `cleanupExpired()` deletes them; late-completing jobs preserve their full 48 minutes; failed R2 deletions keep the DB reference (`r2_storage_key`) intact for durable retry.
- **Safe Cancellation (`cancelJob`)**: Atomic `WHERE id = ? AND status = ?` cancellation for `pending`/`claimed`/`rendering`; `spooling` returns `409 TOO_LATE_TO_CANCEL` with `manualReviewRequired: true` and audit log entry.
- **Packaged PDFium `--self-test` & Extended CI Lifecycle (`Program.cs`, `build-windows.yml`)**: Offline `--self-test` renders a synthetic PDF via packaged PDFium and verifies dimensions/pixels with nonzero exit on failure; Windows CI runs `--self-test` on standalone, portable, and installed packages and verifies service start/stop/restart, crash recovery (`sc.exe qfailure`), upgrade config preservation, and uninstall.
- **Production Guest Guard & Staging Plan (`DEPLOYMENT_RUNBOOK.md`)**: Production `getQueueSettings()` requires BOTH `env.GUEST_PRINTING_ENABLED === 'true'` and D1 `'true'`; documented exact Phase 4.7.1 staging deploy/rollback plan.
- **Tests**: Node.js **47 passed, 0 failed**; .NET xUnit **19 passed, 0 failed**.

## Phase 4.7 (2027-01-01) — Release Hardening, Duplicate Prevention, PDFium Fidelity & CI Verification
- **Duplicate Print Prevention (`AgentWorker.cs`, `apps/api/src/index.ts`)**: `UpdateStatusAsync` now returns `bool` checking HTTP 2xx; `AgentWorker` aborts any spooler/PDFium/driver handoff if the `spooling` server acknowledgement fails or times out; `updateJobStatus` in D1 uses atomic `WHERE id = ? AND status = ? AND lease_token = ?` (`409` on concurrent race) and idempotent replay; lost post-handoff `completed` acks log `[RECONCILE_NEEDED]` without retrying.
- **Windows Credential & ACL Hardening (`SecureConfigStore.cs`)**: Removed silent exception swallowing in `ApplyAdminOnlyAcl`; now fails closed if ACLs cannot be applied or if `GetAccessControl()` permits `BuiltinUsersSid` or `WorldSid`.
- **PDFium Print Fidelity (`PdfiumDocumentPrinter.cs`)**: Replaced fixed `2480x3508` + stretching `e.PageBounds` with `3508x3508` bounding box, `QueryPageSettings` per-page orientation, and aspect-ratio-preserving centered `DrawImage`; added `RenderOffscreenForVerification` and synthetic portrait/landscape offscreen PDFium test.
- **Session Revocation Enforcement (`apps/api/src/index.ts`)**: `createSessionToken` / `verifySessionToken` now embed and validate staff `tokenVersion` and `isActive` against D1/memory so revoked staff tokens immediately return `401`.
- **Complete Windows Packaging (`.github/workflows/build-windows.yml`)**: Enabled `IncludeNativeLibrariesForSelfExtract=true`, packaged all `dist/*` files into `PrintBridge-win-x64-portable.zip`, added `--diagnose` verification on extracted artifacts, added silent Inno Setup install/service/uninstall lifecycle verification, and automated `SHA256SUMS.txt` verification.
- **Documentation**: Added nontechnical `docs/PC4_ACCEPTANCE_CHECKLIST.md` separating Stage 1 Mock Acceptance from Stage 2 Physical Printing Approval.
- **Tests**: Node.js **43 passed, 0 failed**; .NET xUnit **15 passed, 0 failed**.

## Phase 4.6 (2027-01-01) — Deterministic PDFium Engine, ProgramData ACLs & Release Checksums
- Integrated `Docnet.Core` (`2.6.0`, MIT, bundles native `pdfium.dll`) + `System.Drawing.Common` (`8.0.10`, MIT) into `PrintBridgeAgent` (`PdfiumDocumentPrinter.cs`) for 300 DPI Windows GDI printing without double-applying N-up, margins, or scaling.
- Transitioned `AgentWorker` to `spooling` before PDFium/driver handoff so ambiguous spooler outcomes never blindly retry & double-print.
- Hardened `SecureConfigStore.cs` on Windows to apply `BUILTIN\Administrators` + `NT AUTHORITY\SYSTEM`-only ACLs on `%PROGRAMDATA%\PrintBridge`, preventing ordinary users from reading `LocalMachine` DPAPI secrets.
- Updated `PrintBridgeSetup.iss` to bundle all native runtime files from `dist\` and updated `build-windows.yml` to generate `SHA256SUMS.txt` and `PrintBridge-source-rc1.zip`.
- Added `.NET` unit tests for `RollingLogger` rotation and `PdfiumDocumentPrinter` fail-closed behavior (**11 passed, 0 failed**).

## Windows Setup Wizard & DPAPI Storage (2026-12-28)
- Added `apps/windows-agent/PrintBridgeAgent/SecureConfigStore.cs` with `System.Security.Cryptography.ProtectedData` (`8.0.0`) for **Windows DPAPI** encrypted `GATEWAY_API_KEY` storage at `%LOCALAPPDATA%\PrintBridge\agent.key.dat`.
- Updated `apps/windows-agent/PrintBridgeAgent/Program.cs` with guided `--setup` first-time wizard, `--settings` key rotation, automatic loading of saved DPAPI config (zero CMD env vars needed after one-time setup), live connection testing via `/api/agent/heartbeat`, and bounded exponential backoff reconnection (`5s → 60s`).
- Added unit test `SecureConfigStore_SaveLoadAndRotateKey` in `AgentTests.cs`.
- Created `docs/WINDOWS_SETUP_WIZARD.md`.

## Real Print Preview (2026-12-27) — Vector-Preserving `pdf-lib` Composer & Custom PDF.js Canvas Preview
- Removed native browser `<iframe>` PDF viewer and its unrelated toolbar from `apps/web/public/index.html`.
- Vendored `pdf-lib` (MIT) and `pdfjs-dist` (Apache-2.0) locally in `apps/web/public/vendor/` (zero external CDN or conversion services).
- Created `apps/web/public/print-composer.js` (vector-preserving `embedPages()`, supports page ranges, odd/even, portrait/landscape, paper size, N-up 1/2/4/6/9/16, margins, fit/actual/custom scale %, SHA-256 hash, source/prepared/physical sheet counts).
- Upgraded `apps/web/public/app.js` to render the prepared PDF on a custom `<canvas>` with page nav, zoom, and fit-to-width, uploading the **exact same prepared PDF bytes** shown in the preview.
- Added 7 synthetic PDF acceptance tests in `tests/preview/pdf-composer.test.js` (Node.js suite now **38 passed, 0 failed**).
- Added `docs/THIRD_PARTY_LICENSES.md`.

## Phase 3.1 — Batch 4 (2026-12-27) — Complete Admin/Staff Portal & Secure Staging Deployment
- Upgraded `apps/web/public/admin.html` and `apps/web/public/admin.js` with Admin & Staff login, mandatory first-login password change, Overview & Live Gateway Status, Print Queue, Print History & CSV export, Staff Management (create/temp password/revoke sessions), and Retention Policy summary using XSS-safe `textContent` DOM rendering.
- Applied incremental migration `0002_phase3_1_staff_and_retention.sql` to **staging D1 only** (`print-bridge-d1-staging`, `090f9c11-b624-496f-9107-36e0ba752453`, now 8 tables).
- Updated staging R2 (`print-bridge-documents-staging`) lifecycle rule `delete-temp-documents` to **2 days (`172800s`)** for 48-hour pending document retention.
- Deployed `print-bridge-api-staging` (Version `307950b8-cf2d-419a-a0ee-b255fdc01f4e`) to `https://print-bridge-api-staging.yapxyz19.workers.dev`.
- Verified **10/10** live staging smoke tests and **31/31** Node.js tests.

## Phase 3.1 — Batch 3 (2026-12-27) — Chrome-Style Print UI, Preview & HTTP Route Integration
- Wired HTTP routes in `apps/api/src/index.ts` for `/api/staff/login`, `/api/staff/change-password`, `/api/staff/me/history`, `/api/admin/staff`, `/api/admin/staff/:id/revoke-sessions`, `/api/agent/heartbeat`, `/api/admin/gateway-status`, `/api/admin/history`, and `/api/admin/history/export` (with 401/403 enforcement).
- Upgraded `apps/web/public/index.html` and `apps/web/public/app.js` to a responsive Chrome-style print UI with dynamic `/api/printers` loading (removed hardcoded physical printer), expandable More Settings (paper size, pages per sheet, margins, scale %, duplex, collate, headers/footers, background graphics, priority, schedule), browser-side PDF/image source preview with zoom & orientation, and explanatory disabled states.
- Added Batch 3 HTTP route authorization/integration test (Node.js suite now **31 passed, 0 failed**).

## Phase 3.1 — Batch 2 (2026-12-27) — Staff RBAC, Overnight Queue, Heartbeat & PC4 Service Docs
- Implemented `createStaffUser()`, `staffLogin()`, `changeStaffPassword()`, `revokeStaffSessions()`, and `listStaffUsers()` in `apps/api/src/index.ts` (PBKDF2-SHA256 100k iterations, `mustChangePassword` enforcement, privilege-escalation guard blocking non-`super_admin` from creating `super_admin`, no exposed hashes/salts).
- Updated `claimJob()` to enforce `mock-printer-test` in staging, skip future `scheduledAt` jobs, prioritize `high` before `normal`, and never re-claim `rendering`/`spooling` jobs.
- Added `recordGatewayHeartbeat()`, `getGatewayStatuses()` (online/offline with 5m threshold), `getPrintHistory()`, and formula-safe `exportHistoryCsv()`.
- Created `docs/PC4_SERVICE_SETUP.md` documenting PC4 Windows Task Scheduler auto-startup, dedicated service account for SMB printer access, bounded retries, and mock testing.
- Added 3 Batch 2 regression tests (Node.js suite now **30 passed, 0 failed**).

## Phase 3.1 — Batch 1 (2026-12-27) — Types, Incremental Migration, PBKDF2 & Retention
- Extended `PrintSettings` (`pagesPerSheet`, `margins`, `customMarginsMm`, `scalePercent`, `headersFooters`, `backgroundGraphics`, `scheduledAt`, `priority`) and added 4-level RBAC types (`UserRole`, `StaffUser`, `GatewayStatus`) in `packages/shared/src/types.ts`.
- Added retention constants (`PENDING_MAX_RETENTION_MS` 48h, `TERMINAL_DOC_RETENTION_MS` 48m, `HISTORY_AUDIT_RETENTION_MS` 48h) and validation rules in `packages/shared/src/constants.ts`.
- Added incremental D1 migration `apps/api/migrations/0002_phase3_1_staff_and_retention.sql` (`staff_users`, `gateway_heartbeats`, incremental `print_jobs` columns, `guest_printing_enabled`). Not applied to production or staging yet.
- Added Web Crypto salted PBKDF2-SHA256 helpers (`hashPasswordPbkdf2`, `verifyPasswordPbkdf2`) and `SUPER_ADMIN_EMAILS` env var to `apps/api/src/index.ts`.
- Updated `cleanupExpired()` to enforce 48-minute terminal document deletion, 48-hour pending document expiry, and 48-hour history/audit log retention while protecting active jobs (`claimed`/`rendering`/`spooling`) and persistent tables (`staff_users`, `printers`, `system_settings`).
- Added 3 Phase 3.1 regression tests (Node.js suite now **27 passed, 0 failed**).

## Phase 3 (2026-12-27) — Isolated Cloudflare Staging Deployment
- Created isolated staging D1 (`print-bridge-d1-staging`, `090f9c11-b624-496f-9107-36e0ba752453`) and R2 (`print-bridge-documents-staging` with 1-day lifecycle rule `delete-temp-documents`).
- Applied `0001_init.sql` (6 tables) and `0001_staging_seed.sql` (`dtc-staging`, `mock-printer-test`, `queue_paused='true'`, `max_copies_limit='5'`) to staging D1 only.
- Updated `apps/api/wrangler.staging.toml` with the staging D1 ID and deployed `print-bridge-api-staging` (`https://print-bridge-api-staging.yapxyz19.workers.dev`, Version `1b66d052-5c63-4d0e-8c7e-5d49dd0e044b`).
- Verified 8/8 staging curl smoke tests (web UI, admin UI, mock-only printer list, unauth 401s, invalid base64 400, paused queue 400, missing admin secret fail-closed 401).

## Phase 2.1 (2026-12-26) — CI Repair & Staging Safety Gate
- Regenerated root `package-lock.json` to fix `npm ci` (`EUSAGE`) failure in `.github/workflows/ci-node.yml` on Node.js 22 (kept `npm ci` in CI).
- Added `isStaging` mode in `apps/api/src/index.ts` so `ENVIRONMENT=staging` exposes **only** `mock-printer-test`, restricts `claimJob()` in D1 mode to `mock-printer-test`, and fails closed when `DB` or `STORAGE` bindings are missing.
- Added staging-only seed file `apps/api/migrations/0001_staging_seed.sql` matching `dtc-staging` tenant with `queue_paused='true'` and `max_copies_limit='5'`.
- Added Phase 2.1 staging safety regression test in `tests/api/api.test.ts` (and compiled `tests/api/api.test.js`).
- Updated `docs/CURRENT_STATUS.md`, `docs/CHANGELOG.md`, `docs/TESTING.md`, `docs/DEPLOYMENT_RUNBOOK.md`, and `docs/CARRY_FORWARD.md`.

## Phase 2 (2026-12-26) — Public Upload Security, Reliability & Deployment Readiness
### Security
- Added `sanitizeFilename()` in `packages/shared/src/constants.ts` and applied it in `validateUploadedFile()`, `createJob()`, and `Content-Disposition` headers to prevent path traversal, control-character injection, and header injection.
- Added safe base64 decoding in `POST /api/jobs` with pre-decode size check (`413`) and `try/catch` (`400`) instead of crashing with `500`.
- Added optional Cloudflare Turnstile verification in `POST /api/jobs` when `TURNSTILE_SECRET_KEY` is configured (no paid services required).
- Stripped internal `r2StorageKey` from public `POST /api/jobs` and `GET /api/jobs/:id` responses via `toPublicJobResponse()`.
- Removed `ADMIN_PASSWORD` fallback from `exchangeSession()` so employee session exchange strictly requires `EMPLOYEE_AUTH_SECRET`.
- Added constant-time `timingSafeEqual()` helper for HMAC verification, `adminLogin()`, `exchangeSession()`, and `assertAgentAuthenticated()`.
- Filtered `getAdminQueue()` by `tenant_id` in D1 mode for cross-tenant isolation.

### Reliability
- Added R2 object rollback in `createJob()` when D1 `INSERT` fails to prevent orphaned R2 objects.
- Enforced `lease_expires_at` checks in `updateJobStatus()` for both D1 and in-memory modes.
- Required `Number.isInteger(settings.copies)` in `validatePrintSettings()`.

### CI, Staging & Documentation
- Added isolated staging config: `apps/api/wrangler.staging.toml`.
- Added independent Node.js/TypeScript CI workflow: `.github/workflows/ci-node.yml`.
- Added Phase 2 regression tests in `tests/api/api.test.ts` (and compiled `tests/api/api.test.js`).
- Created `docs/CURRENT_STATUS.md`, `docs/CHANGELOG.md`, `docs/SECURITY_AUDIT.md`, `docs/TESTING.md`, `docs/DEPLOYMENT_RUNBOOK.md`, and `docs/CARRY_FORWARD.md`.

## Phase 1 (`4ee56d6`, 2026-12-25) — Critical Auth Fix
- Removed `payload._testJwk` backdoor from `authenticateEmployee()` in `apps/api/src/index.ts`.
- Enforced RS256 verification exclusively against `${CF_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs` with required `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `kid`, exact `iss`, `aud`, `exp`, and `nbf`.
- Replaced `_testJwk` test with mocked JWKS network tests and regression coverage.

## Pre-Antigravity (`87e4752` and earlier)
- Initial monorepo MVP: Cloudflare Worker API, guest/admin UI, Windows .NET 8 agent, `FileSandbox`, shared validators, renderers, initial D1 migration `0001_init.sql`, and Windows GitHub Actions workflow.

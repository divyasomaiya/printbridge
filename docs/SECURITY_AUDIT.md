# Security Audit — Print Bridge by DTC

**Audit Date**: 2026-12-26 (Phase 2)

## Critical Findings
- **[FIXED — Phase 1 (`4ee56d6`)]** `payload._testJwk` JWT verification key injection in `authenticateEmployee()`. Completely removed; keys are fetched strictly from `${CF_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`.

## High Findings
- **[FIXED — Phase 2]** Path traversal / header injection via unsanitized `filename` in R2 storage keys and `Content-Disposition`. Fixed with `sanitizeFilename()`.
- **[FIXED — Phase 2]** Unbounded `atob(body.fileBase64)` without size check or error handling in `POST /api/jobs`. Fixed with pre-decode size limit (`413`) and `try/catch` (`400`).
- **[FIXED — Phase 2]** Orphaned R2 object when D1 `INSERT` fails in `createJob()`. Fixed with best-effort rollback delete.
- **[FIXED — Phase 2]** `updateJobStatus()` did not enforce `lease_expires_at` expiry. Fixed for both D1 and in-memory modes.

## Medium Findings
- **[FIXED — Phase 2]** `exchangeSession()` fell back to `ADMIN_PASSWORD` when `EMPLOYEE_AUTH_SECRET` was unset. Removed fallback to enforce strict admin/employee credential isolation.
- **[FIXED — Phase 2]** Public `POST /api/jobs` and `GET /api/jobs/:id` responses exposed internal `r2StorageKey`. Fixed via `toPublicJobResponse()`.
- **[FIXED — Phase 2]** `getAdminQueue()` ignored `tenantId` in D1 mode. Now filters `WHERE tenant_id = ?`.
- **[FIXED — Phase 2]** `validatePrintSettings()` accepted non-integer / `NaN` `copies`. Now enforces `Number.isInteger(settings.copies)`.
- **[FIXED — Phase 2]** Non-constant-time comparison for secrets/HMACs. Added `timingSafeEqual()`.
- **[FIXED — Phase 4.3 & 4.7]** Production CORS now honors `ALLOWED_ORIGINS` (failing closed instead of `*`), and guest printing is disabled by default in production unless `GUEST_PRINTING_ENABLED=true`.
- **[FIXED — Phase 4.7]** `AgentWorker` now requires positive HTTP 2xx `spooling` ack before handoff; `updateJobStatus` enforces atomic D1 state/lease transitions (`409` on race).
- **[FIXED — Phase 4.7]** `SecureConfigStore` fails closed if `%PROGRAMDATA%\PrintBridge` Admin/SYSTEM ACLs cannot be applied or verified.
- **[FIXED — Phase 4.7]** `verifySessionToken` now enforces staff `tokenVersion` and `isActive` so revoked/deactivated staff tokens immediately return `401`.
- **[FIXED — Phase 4.7.1]** `updateJobStatus()` validates lease token and expiry before replay checks and returns `authorized: false, replayed: true` on replays; `AgentWorker.AuthorizeSpoolingAsync()` validates payload fields (`success && authorized && !replayed`) before handoff.
- **[FIXED — Phase 4.7.1]** `cancelJob()` enforces atomic state checks (`TOO_LATE_TO_CANCEL` for `spooling`), `cleanupExpired()` enforces 48-minute terminal document retention without losing failed-delete DB references, and production `getQueueSettings()` requires `GUEST_PRINTING_ENABLED=true` even if a stale D1 row exists.

## Pending / Operational Security Controls (Cloudflare Dashboard)
- **Distributed Rate Limiting (Free Tier)**: Configure a Cloudflare WAF Rate Limiting rule on `/api/jobs` and `/api/admin/login` (in-memory counters do not work across Worker instances).
- **Turnstile Bot Protection (Optional, Free Tier)**: Code hook added (`TURNSTILE_SECRET_KEY`). Owner must create a Turnstile widget and set the secret + add widget to `apps/web/public/index.html` if desired.
- **Admin Login Brute-Force Protection**: Rely on Cloudflare WAF rate limiting on `/api/admin/login` and strong `ADMIN_PASSWORD`.

## Windows Agent & Document Safety Audit
- **FileSandbox**: Enforces trailing-separator root boundary, `^[a-zA-Z0-9_\-]+$` job IDs, ancestor reparse-point checks, and single-child cleanup.
- **Shell `printto` verb**: `ProcessStartInfo` uses `UseShellExecute = true` with `Verb = "printto"`, 30s timeout, and quoted printer path. Risks: depends on installed viewer apps, does not guarantee custom print settings (page range, scaling), and exit code `0` only confirms spooler/app acceptance (not physical paper output).
- **Office Macros / External Content**: Untrusted `.doc`/`.docx`/`.xls`/`.xlsx`/`.ppt`/`.pptx` files open in whatever Office/viewer is installed on PC4. Macros should be disabled via Group Policy/Trust Center on PC4.
- **HTML Sanitization**: `WebpageRenderer` strips `<script>` tags only (basic sanitization); do not rely on it for untrusted HTML rendering.
- **Dry-Run Isolation**: `--dry-run` exclusively targets `mock-printer-test` and never marks jobs `completed`.

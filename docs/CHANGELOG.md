# Changelog — Print Bridge by DTC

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

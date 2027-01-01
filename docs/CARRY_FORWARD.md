# Carry Forward — Print Bridge by DTC

## Mandatory Rules for Future Agents & Developers
- **NEVER** install, configure, modify, or run scripts on `SILVERTOUCH-PC` (Windows 7 SP1, ~5 TB company data).
- **PC4** (Windows 10 22H2 x64, 12 GB RAM) is the only authorized Windows agent gateway.
- Do **not** reapply `apps/api/migrations/0001_init.sql` to production D1 (`print-bridge-d1`); the six tables already exist.
- Do **not** unpause any live print queue or print physical documents without explicit owner approval.
- Do **not** create paid Cloudflare resources.
- Never commit secrets or tokens.
- Never force-push, merge branches, or rewrite Git history.
- Do **not** modify the Notion master log directly (ChatGPT maintains it).

## Current Staging State (Already Provisioned & Deployed)
- **Staging Worker**: `print-bridge-api-staging` (`https://print-bridge-api-staging.yapxyz19.workers.dev`, Version `d8d57923-4722-4021-9168-066086a2210e`, deployed 2026-12-28). Note: Phase 4.7.1 repo changes are not yet deployed to staging.
- **Staging D1**: `print-bridge-d1-staging` (`090f9c11-b624-496f-9107-36e0ba752453`) — `0001_init.sql`, `0001_staging_seed.sql`, and `0002_phase3_1_staff_and_retention.sql` **already applied** (8 tables).
- **Staging R2**: `print-bridge-documents-staging` — private access, **2-day** `delete-temp-documents` + **7-day** `abort-incomplete-multipart` lifecycle rules active.
- **Staging Queue**: `queue_paused=true` (verified 2 Jan 2027), `max_copies_limit=5`, `guest_printing_enabled=true`, `mock-printer-test` only.

## Immediate Staging Status & Remaining Blockers
- **Staging secrets (`ADMIN_PASSWORD`, `EMPLOYEE_AUTH_SECRET`, rotated `GATEWAY_API_KEY`)**: **Configured & verified** (2026-12-28).
1. **Staging Worker redeploy (when approved)**: Follow `docs/DEPLOYMENT_RUNBOOK.md` Section 4 to deploy Phase 4.7.1 API changes (`print-bridge-api-staging`, `wrangler.staging.toml`).
2. **Restricted staging access**: Optional Cloudflare Access Zero Trust policy is not yet attached to `https://print-bridge-api-staging.yapxyz19.workers.dev` (note: Free WAF rate limiting requires a proxied custom domain, not `workers.dev`).
3. **Local PC4 one-time setup**: Follow `docs/PC4_ACCEPTANCE_CHECKLIST.md` (mandatory SHA256 verification + Stage 1 Mock Mode install).

## Remaining Production Blockers
1. **Distributed rate limiting**: Configure Cloudflare Free WAF Rate Limiting rules on `/api/jobs` and `/api/admin/login` in Cloudflare Dashboard.
2. **Restricted CORS & Guest Default-Off**: Set `ALLOWED_ORIGINS` in production `wrangler.toml` / dashboard; `GUEST_PRINTING_ENABLED` defaults to disabled in production.
3. **Turnstile frontend integration (if enabled)**: Add widget to `apps/web/public/index.html` and set `TURNSTILE_SECRET_KEY`.
4. **Safe handling of untrusted Office and HTML documents**: Disable Office macros on PC4 and avoid relying on basic `<script>`-only HTML sanitization.
5. **Physical printing remains UNTESTED**: Complete Stage 1 Mock Acceptance on PC4, then obtain separate owner approval for Stage 2 single-page physical test on HP LaserJet Professional M1136 MFP (`docs/PHYSICAL_PRINT_TEST_PLAN.md`).

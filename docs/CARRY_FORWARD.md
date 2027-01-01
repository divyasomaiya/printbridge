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
- **Staging Worker**: `print-bridge-api-staging` (`https://print-bridge-api-staging.yapxyz19.workers.dev`, Version `d8d57923-4722-4021-9168-066086a2210e`).
- **Staging D1**: `print-bridge-d1-staging` (`090f9c11-b624-496f-9107-36e0ba752453`) — `0001_init.sql`, `0001_staging_seed.sql`, and `0002_phase3_1_staff_and_retention.sql` **already applied** (8 tables).
- **Staging R2**: `print-bridge-documents-staging` — private access, **2-day** `delete-temp-documents` + **7-day** `abort-incomplete-multipart` lifecycle rules active.
- **Staging Queue**: `queue_paused=true`, `max_copies_limit=5`, `mock-printer-test` only.

## Immediate Staging Status & Remaining Blockers
- **Staging secrets (`ADMIN_PASSWORD`, `EMPLOYEE_AUTH_SECRET`, rotated `GATEWAY_API_KEY`)**: **Configured & verified** (2026-12-28).
1. **Restricted staging access**: Optional Cloudflare Access Zero Trust policy is not yet attached to `https://print-bridge-api-staging.yapxyz19.workers.dev`.
2. **Local PC4 one-time setup**: Run `PrintBridgeAgent.exe --setup` locally on PC4 (`docs/WINDOWS_SETUP_WIZARD.md`) and register Task Scheduler auto-start (`docs/PC4_SERVICE_SETUP.md`).

## Remaining Production Blockers
1. **Distributed rate limiting**: Configure Cloudflare Free WAF Rate Limiting rules on `/api/jobs` and `/api/admin/login`.
2. **Restricted CORS**: Narrow `Access-Control-Allow-Origin` from `*` to the deployed origin before production.
3. **Turnstile frontend integration (if enabled)**: Add widget to `apps/web/public/index.html` and set `TURNSTILE_SECRET_KEY`.
4. **Safe handling of untrusted Office and HTML documents**: Disable Office macros on PC4 and avoid relying on basic `<script>`-only HTML sanitization.
5. **Physical printing remains UNTESTED**: Run an attended single-page test print on HP LaserJet Professional M1136 MFP from PC4 once approved.
6. **Native PDFium rasterization (Phase 4+)**: Replace shell `printto` reliance with embedded PDF rendering (BSD-3-Clause) for deterministic prepared-PDF printing without double margins/scaling.

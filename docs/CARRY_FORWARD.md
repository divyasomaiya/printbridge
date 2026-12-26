# Carry Forward — Print Bridge by DTC

## Mandatory Rules for Future Agents & Developers
- **NEVER** install, configure, modify, or run scripts on `SILVERTOUCH-PC` (Windows 7 SP1, ~5 TB company data).
- **PC4** (Windows 10 22H2 x64, 12 GB RAM) is the only authorized Windows agent gateway.
- Do **not** reapply `apps/api/migrations/0001_init.sql` to production D1 (`print-bridge-d1`); the six tables already exist.
- Do **not** unpause the print queue or print physical documents without owner approval.
- Do **not** create paid Cloudflare resources.
- Never commit secrets or tokens.
- Never force-push, merge branches, or rewrite Git history.
- Do **not** modify the Notion master log directly (ChatGPT maintains it).

## Remaining Production Blockers & Open Tasks
1. **Owner-approved isolated staging deployment**: Create `print-bridge-d1-staging` and `print-bridge-documents-staging` (private, 1-day lifecycle rule), populate `database_id` in `apps/api/wrangler.staging.toml`, apply `0001_init.sql` + `0001_staging_seed.sql`, set staging secrets, restrict staging access, and verify PC4 with `--mock-printer --dry-run`.
2. **Distributed rate limiting**: Configure Cloudflare Free WAF Rate Limiting rules on `/api/jobs` and `/api/admin/login`.
3. **Restricted CORS**: Narrow `Access-Control-Allow-Origin` from `*` to the deployed origin before production.
4. **Turnstile frontend integration (if enabled)**: Add widget to `apps/web/public/index.html` and set `TURNSTILE_SECRET_KEY`.
5. **Safe handling of untrusted Office and HTML documents**: Disable Office macros on PC4 and avoid relying on basic `<script>`-only HTML sanitization.
6. **Physical printing remains UNTESTED**: Run an attended single-page test print on HP LaserJet Professional M1136 MFP from PC4 once approved.
7. **Native PDFium rasterization (Phase 3+)**: Replace shell `printto` reliance with embedded PDF rendering for deterministic copy/page-range/orientation fidelity.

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

## Remaining Open Tasks
1. **Owner-approved isolated staging deployment**: Create `print-bridge-d1-staging` and `print-bridge-documents-staging`, populate `database_id` in `apps/api/wrangler.staging.toml`, set staging secrets, and deploy staging Worker.
2. **Cloudflare edge abuse protection (Free tier)**: Configure WAF Rate Limiting rules for `/api/jobs` and `/api/admin/login`; optionally enable Turnstile (`TURNSTILE_SECRET_KEY`) and add the widget to `apps/web/public/index.html`; restrict CORS `Access-Control-Allow-Origin` to the deployed origin.
3. **Controlled physical print test on PC4**: After staging and production deployment are approved, run an attended single-page test print on HP LaserJet Professional M1136 MFP.
4. **Native PDFium rasterization (Phase 3+)**: Replace shell `printto` reliance with embedded PDF rendering for deterministic copy/page-range/orientation fidelity.

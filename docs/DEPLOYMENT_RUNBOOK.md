# Deployment Runbook — Print Bridge by DTC

> **SAFETY**: Do NOT execute production or staging deployment commands without explicit owner approval. Never reapply `0001_init.sql` to production D1 (`print-bridge-d1`) because its six tables already exist. Never touch `SILVERTOUCH-PC`.

## 1. Isolated Staging Deployment (Recommended First)
Config file: `apps/api/wrangler.staging.toml`

1. Create isolated staging resources (owner action):
   ```bash
   cd apps/api
   npx wrangler d1 create print-bridge-d1-staging
   npx wrangler r2 bucket create print-bridge-documents-staging
   ```
2. Update `database_id` in `apps/api/wrangler.staging.toml` with the staging D1 ID (never the production ID).
3. Apply schema and **staging-only** seed to **staging only**:
   ```bash
   npx wrangler d1 execute print-bridge-d1-staging --remote --config wrangler.staging.toml --file=./migrations/0001_init.sql
   npx wrangler d1 execute print-bridge-d1-staging --remote --config wrangler.staging.toml --file=./migrations/0001_staging_seed.sql
   ```
   - `0001_staging_seed.sql` creates tenant `dtc-staging`, registers only `mock-printer-test`, sets `queue_paused='true'`, and sets `max_copies_limit='5'`.
   - Confirm staging R2 bucket (`print-bridge-documents-staging`) has **public access disabled** and a **1-day object expiration lifecycle rule**.
4. Set staging secrets (and configure Cloudflare Access or restricted access on the staging URL):
   ```bash
   npx wrangler secret put GATEWAY_API_KEY --config wrangler.staging.toml
   npx wrangler secret put ADMIN_PASSWORD --config wrangler.staging.toml
   npx wrangler secret put EMPLOYEE_AUTH_SECRET --config wrangler.staging.toml
   # Optional Turnstile bot protection:
   # npx wrangler secret put TURNSTILE_SECRET_KEY --config wrangler.staging.toml
   ```
5. Deploy staging Worker (queue remains paused by default; `ENVIRONMENT=staging` exposes only `mock-printer-test` and fails closed if `DB`/`STORAGE` bindings are missing):
   ```bash
   npx wrangler deploy --config wrangler.staging.toml
   ```
6. Verify staging from **PC4** using the explicit **staging** endpoint and **mock printer / dry-run** mode only:
   ```cmd
   set PB_API_URL=https://print-bridge-api-staging.<your-subdomain>.workers.dev
   set PB_AGENT_KEY=<your-staging-agent-key>
   PrintBridgeAgent.exe --diagnose
   PrintBridgeAgent.exe --single-poll --mock-printer --dry-run
   ```

## 2. Production Deployment (After Staging Sign-Off & Owner Approval)
Config file: `apps/api/wrangler.toml`
- Worker: `print-bridge-api`
- D1: `print-bridge-d1` (`3aa0a5f9-6087-46ea-ba88-e57727f6073b`) — **do NOT reapply `0001_init.sql`**
- R2: `print-bridge-documents` (private, 1-day lifecycle rule)

1. Set production secrets (`GATEWAY_API_KEY`, `ADMIN_PASSWORD`, `EMPLOYEE_AUTH_SECRET`, and optionally `TURNSTILE_SECRET_KEY`).
2. Configure `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` if using Cloudflare Access.
3. Configure Cloudflare Free WAF Rate Limiting rules for `/api/jobs` and `/api/admin/login`.
4. Deploy:
   ```bash
   cd apps/api
   npx wrangler deploy
   ```
5. Confirm `/admin` shows **Queue Paused**.

## 3. Rollback Procedure
- Immediately pause the queue in `/admin` (or set `queue_paused = 'true'` in `system_settings`).
- Roll back Worker version via Cloudflare Dashboard or:
  ```bash
  npx wrangler rollback
  ```
- Stop `PrintBridgeAgent.exe` on PC4 if needed.

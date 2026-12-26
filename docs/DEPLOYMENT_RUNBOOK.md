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
3. Apply initial schema to **staging only**:
   ```bash
   npx wrangler d1 execute print-bridge-d1-staging --remote --config wrangler.staging.toml --file=./migrations/0001_init.sql
   ```
4. Set staging secrets:
   ```bash
   npx wrangler secret put GATEWAY_API_KEY --config wrangler.staging.toml
   npx wrangler secret put ADMIN_PASSWORD --config wrangler.staging.toml
   npx wrangler secret put EMPLOYEE_AUTH_SECRET --config wrangler.staging.toml
   # Optional Turnstile bot protection:
   # npx wrangler secret put TURNSTILE_SECRET_KEY --config wrangler.staging.toml
   ```
5. Deploy staging Worker (queue remains paused by default):
   ```bash
   npx wrangler deploy --config wrangler.staging.toml
   ```
6. Verify staging using PC4 in **dry-run / mock mode only**:
   ```cmd
   PrintBridgeAgent.exe --diagnose
   PrintBridgeAgent.exe --single-poll --dry-run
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

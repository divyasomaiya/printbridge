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

## 4. Phase 4.7.1 Staging Deployment & Rollback Proposal (Awaiting Owner Approval)
- **Target Worker & Config:** `print-bridge-api-staging` using [`apps/api/wrangler.staging.toml`](../apps/api/wrangler.staging.toml).
- **Existing Bindings (Unchanged):**
  - D1: `print-bridge-d1-staging` (`090f9c11-b624-496f-9107-36e0ba752453`)
  - R2: `print-bridge-documents-staging` (private, 2-day `delete-temp-documents` + 7-day `abort-incomplete-multipart`)
- **Schema Changes:** **None required** (`0001_init.sql`, `0001_staging_seed.sql`, and `0002_phase3_1_staff_and_retention.sql` are already applied; `document_deleted_at` and `audit_logs` columns match existing schema).
- **Backward Compatibility & Ordering:**
  - Phase 4.7.2 `PrintBridgeAgent.exe` requires `{ success: true, authorized: true, replayed: false }` on `/api/agent/status` and `POST /api/agent/reconcile`. **Deploy `print-bridge-api-staging` BEFORE running Phase 4.7.2 `PrintBridgeAgent.exe` on PC4.**
- **Credential & Queue Preservation:**
  - Existing secrets (`ADMIN_PASSWORD`, `EMPLOYEE_AUTH_SECRET`, `GATEWAY_API_KEY`) are preserved on `print-bridge-api-staging` (do **not** rotate).
  - Existing `system_settings` (`queue_paused=true`, `max_copies_limit=5`, `guest_printing_enabled=true`) are preserved.
  - Note: In **production** (`ENVIRONMENT=production`), `getQueueSettings()` requires BOTH `env.GUEST_PRINTING_ENABLED === 'true'` AND D1 `guest_printing_enabled === 'true'`, so a stale D1 row cannot unexpectedly open public guest printing.
- **Rate Limiting & Access Note (`workers.dev`):**
  - Application-level D1-backed brute-force rate limiting (`audit_logs` `event_type='rate_limit'`) is active on `/api/admin/login` (10 failures / 15m -> `429`) and `/api/staff/login` (15 failures / 15m -> `429`), working on `*.workers.dev` free tier without paid KV/WAF.
  - Cloudflare Free WAF Rate Limiting rules require a proxied custom domain (not `workers.dev`). For staging on `print-bridge-api-staging.yapxyz19.workers.dev`, attach a Cloudflare Access policy (Free tier) if desired.
- **Predeployment Verification (Read-Only, Capture Active Version First):**
  ```bash
  cd apps/api
  npx wrangler deployments list --config wrangler.staging.toml
  ```
  Record the active **Worker Version ID** (observed on 2 Jan 2027: `63e9836b-7baa-4191-9a13-67549f682e02`; note that Wrangler Deployment IDs differ from Worker Version IDs—use the Version ID for `wrangler rollback`).
- **Deploy Command (after explicit owner approval):**
  ```bash
  cd apps/api
  npx wrangler deploy --config wrangler.staging.toml
  ```
- **Non-Printing Smoke Tests & Version Check (safe while queue is paused):**
  1. `curl -s https://print-bridge-api-staging.yapxyz19.workers.dev/api/printers` -> confirms `mock-printer-test` only (no physical printer).
  2. `curl -s -o /dev/null -w "%{http_code}" https://print-bridge-api-staging.yapxyz19.workers.dev/api/admin/staff` -> confirms `401`.
  3. Verify the new active Worker Version ID via `npx wrangler deployments list --config wrangler.staging.toml`.
- **Rollback Command:**
  ```bash
  npx wrangler rollback <CAPTURED_PREDEPLOY_VERSION_ID> --config apps/api/wrangler.staging.toml
  ```
  *(For example, `63e9836b-7baa-4191-9a13-67549f682e02` if that was the active predeployment Worker Version ID. Reverts immediately without touching D1 or R2.)*

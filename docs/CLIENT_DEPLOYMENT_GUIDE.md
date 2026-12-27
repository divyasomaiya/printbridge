# Client Deployment Guide — PrintBridge by DTC

For deploying a new office tenant on Cloudflare Free Tier:
1. Create a dedicated D1 database and R2 bucket (private access, 2-day object expiration + 7-day multipart abort lifecycle rules).
2. Configure `wrangler.toml` with the new D1 `database_id`, R2 `bucket_name`, and `DEFAULT_TENANT_ID`.
3. Apply `apps/api/migrations/0001_init.sql` followed by `apps/api/migrations/0002_phase3_1_staff_and_retention.sql`.
4. Set secrets via `wrangler secret put`: `GATEWAY_API_KEY`, `ADMIN_PASSWORD`, `EMPLOYEE_AUTH_SECRET` (and optionally `TURNSTILE_SECRET_KEY`).
5. Deploy Worker via `npx wrangler deploy`.
6. Install `PrintBridgeAgent.exe` on the office's dedicated Windows 10 gateway PC following `docs/PC4_SERVICE_SETUP.md`.
7. Keep `queue_paused='true'` until an attended mock and single-page physical test succeed.

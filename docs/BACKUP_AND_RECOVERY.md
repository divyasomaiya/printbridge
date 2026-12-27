# Backup & Recovery — PrintBridge by DTC

## D1 Database Export (Before Any Incremental Migration)
```bash
cd apps/api
npx wrangler d1 export print-bridge-d1-staging --remote --output=backup-staging.sql
```
Never commit SQL exports containing personal data or hashes to Git.

## Worker Rollback
```bash
cd apps/api
npx wrangler rollback --config wrangler.staging.toml
```

## Emergency Queue Pause
Immediately click **Pause Queue** in `/admin`, or set `queue_paused = 'true'` in `system_settings`.

## R2 Safety
- Public access stays disabled at all times.
- Lifecycle rules (`delete-temp-documents` 2 days, `abort-incomplete-multipart` 7 days) act as a safety net behind the 15-minute retention cron.

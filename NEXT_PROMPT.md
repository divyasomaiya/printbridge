# NEXT_PROMPT.md — Phase 4 Continuation Prompt & PC4 Checklist

## Copy-Paste AI Continuation Prompt (Phase 4)
```text
Continue PrintBridge by DTC on branch feat/print-bridge-mvp-11127241142862166970.
Read START_HERE.md, AGENTS.md, docs/CURRENT_STATUS.md, docs/CARRY_FORWARD.md, and docs/PC4_SERVICE_SETUP.md first.

Current state:
- Isolated staging is deployed at https://print-bridge-api-staging.yapxyz19.workers.dev (mock-printer-test only, queue paused).
- Staging D1 (090f9c11-b624-496f-9107-36e0ba752453) has 0001_init.sql, 0001_staging_seed.sql, and 0002_phase3_1_staff_and_retention.sql applied (8 tables).
- Staging R2 (print-bridge-documents-staging) has 2-day delete-temp-documents and 7-day abort-incomplete-multipart rules.
- Real print preview uses locally vendored pdf-lib (MIT) + pdfjs-dist (Apache-2.0) in apps/web/public/vendor/ with single-source-of-truth SHA-256 hash.
- Windows agent (AgentWorker.cs) now sends best-effort POST /api/agent/heartbeat before polling.

Phase 4 objectives:
1. Verify staging secrets (ADMIN_PASSWORD, GATEWAY_API_KEY, EMPLOYEE_AUTH_SECRET) and run authenticated E2E tests (admin login, create staff, temp password login, mandatory password change, session revocation, gateway heartbeat).
2. Verify PC4 mock-only polling (--single-poll --mock-printer --dry-run) and offline queue recovery.
3. Evaluate and implement BSD-3-Clause PDFium printing on Windows x64 so prepared PDFs print without double margins/scaling/orientation.
4. Prepare production hardening (Cloudflare Free WAF rate limiting, restricted CORS, optional Turnstile widget).

Mandatory safety rules:
- NEVER touch SILVERTOUCH-PC (Windows 7 SP1, ~5 TB company data).
- Do NOT reapply 0001_init.sql to production D1 (3aa0a5f9-6087-46ea-ba88-e57727f6073b).
- Do NOT deploy production, unpause live queues, or print physically without explicit owner approval.
- Do NOT modify Notion directly (ChatGPT maintains it).
```

## Owner PC4 Checklist (28 Dec 2026, ~2 PM IST)
1. **Download latest Windows agent (`win-x64`)**: `https://github.com/divyasomaiya/printbridge/actions` → latest green **Build Windows Agent** run → artifact `PrintBridgeAgent-win-x64`.
2. **Copy** to `C:\PrintBridge\PrintBridgeAgent.exe` on **PC4** (never `SILVERTOUCH-PC`).
3. **Configure staging credentials** (keep out of Git):
   ```cmd
   set PB_API_URL=https://print-bridge-api-staging.yapxyz19.workers.dev
   set PB_AGENT_KEY=<your-staging-agent-key>
   ```
4. **Run mock-only diagnostics & heartbeat check**:
   ```cmd
   PrintBridgeAgent.exe --diagnose
   PrintBridgeAgent.exe --single-poll --mock-printer --dry-run
   ```
5. **Confirm** PC4 appears as **online** in `https://print-bridge-api-staging.yapxyz19.workers.dev/admin` → Overview & Gateways.
6. **Automatic startup**: Follow [docs/PC4_SERVICE_SETUP.md](docs/PC4_SERVICE_SETUP.md) using dedicated service account `PC4\PrintBridgeSvc`.
7. **Controlled physical print test**: Only after separate explicit owner approval.

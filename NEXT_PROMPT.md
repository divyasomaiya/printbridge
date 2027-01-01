# NEXT_PROMPT.md — Phase 4.8+ Continuation Prompt & PC4 Checklist

## Copy-Paste AI Continuation Prompt (Post-Phase 4.7)
```text
Continue PrintBridge by DTC on branch feat/print-bridge-mvp-11127241142862166970.
Read START_HERE.md, AGENTS.md, docs/CURRENT_STATUS.md, docs/CARRY_FORWARD.md, and docs/PC4_ACCEPTANCE_CHECKLIST.md first.

Current state (after Phase 4.7.2):
- Real SQLite D1 schema verified: cleanupExpired uses document_deleted_at, audit_logs uses actual 0001_init columns, and system_settings uses single quotes; tested via node:sqlite against 0001_init + 0001_staging_seed + 0002 migrations.
- PDFium alpha-over-white compositing: PdfiumDocumentPrinter composites transparent backgrounds over white and verifies both content and white background pixels in --self-test.
- Windows CI non-admin test: genuine standard user (pb_std_user) denied read/write on protected config.json & agent.key.dat.
- D1-backed login rate limiting: /api/admin/login and /api/staff/login enforce 429 brute-force protection via D1 audit_logs on workers.dev free tier.
- Consolidated acceptance matrix: docs/RELEASE_ACCEPTANCE_MATRIX.md.
- Live staging (https://print-bridge-api-staging.yapxyz19.workers.dev, Version d8d57923-4722-4021-9168-066086a2210e): queue_paused=true (verified 2 Jan 2027); deploy Phase 4.7.2 API BEFORE running Phase 4.7.2 PrintBridgeAgent.exe on PC4 (docs/DEPLOYMENT_RUNBOOK.md Section 4).

Next objectives (after owner staging deploy approval + PC4 Stage 1 Mock Acceptance):
1. Deploy Phase 4.7.2 API changes to staging (with owner approval) per docs/DEPLOYMENT_RUNBOOK.md Section 4 and verify non-printing smoke tests.
2. Complete PC4 Stage 1 Mock Acceptance (mandatory SHA256 check, install, heartbeat, reboot recovery) per docs/PC4_ACCEPTANCE_CHECKLIST.md.
3. Obtain separate owner approval for Stage 2 attended 1-page physical print test on HP LaserJet Professional M1136 MFP (docs/PHYSICAL_PRINT_TEST_PLAN.md).

Mandatory safety rules:
- NEVER touch SILVERTOUCH-PC (Windows 7 SP1, ~5 TB company data).
- Do NOT reapply 0001_init.sql to production D1 (3aa0a5f9-6087-46ea-ba88-e57727f6073b).
- Do NOT deploy production, unpause live queues, or print physically without explicit owner approval.
- Do NOT modify Notion directly (ChatGPT maintains it).
```

## Owner PC4 Checklist (Nontechnical)
Follow [docs/PC4_ACCEPTANCE_CHECKLIST.md](docs/PC4_ACCEPTANCE_CHECKLIST.md) step-by-step:
1. **Stage 1 (Mock Acceptance — Queue PAUSED):** Install `PrintBridgeSetup-win-x64.exe` from GitHub Actions, run the Setup Wizard in Mock Mode (`mock-printer-test`), verify PC4 Online heartbeat, reboot PC4, and confirm automatic reconnection.
2. **Stage 2 (Physical Printing — Separate Owner Approval Required):** Only after Stage 1 passes and you explicitly approve, switch to HP LaserJet M1136 and run 1 single-page synthetic test print.

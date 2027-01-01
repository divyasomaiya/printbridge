# NEXT_PROMPT.md — Phase 4.8+ Continuation Prompt & PC4 Checklist

## Copy-Paste AI Continuation Prompt (Post-Phase 4.7)
```text
Continue PrintBridge by DTC on branch feat/print-bridge-mvp-11127241142862166970.
Read START_HERE.md, AGENTS.md, docs/CURRENT_STATUS.md, docs/CARRY_FORWARD.md, and docs/PC4_ACCEPTANCE_CHECKLIST.md first.

Current state (after Phase 4.7.1):
- Replay-safe duplicate prevention: updateJobStatus() validates lease/expiry before replay checks and returns authorized:true/replayed:false vs authorized:false/replayed:true; AgentWorker.AuthorizeSpoolingAsync() validates the JSON payload before any handoff; lost completion acks persist pending-reconciliation.json and reconcile via POST /api/agent/reconcile without re-printing.
- Document retention & safe cancel: terminal documents are retained 48 minutes (never deleted immediately on cancel/complete); late completions preserve 48m; failed R2 deletes keep the DB key for retry; cancelJob() returns 409 TOO_LATE_TO_CANCEL for spooling.
- Packaged PDFium --self-test & CI lifecycle: offline --self-test verified on standalone, portable, and installed packages on windows-latest CI alongside service start/stop/restart, qfailure recovery, config-preserving upgrade, and uninstall.
- Production guest guard: getQueueSettings() requires BOTH GUEST_PRINTING_ENABLED=true and D1 'true' in production.
- Live staging (https://print-bridge-api-staging.yapxyz19.workers.dev): queue_paused=true (verified 2 Jan 2027), mock-printer-test only; Phase 4.7.1 staging deploy/rollback plan is in docs/DEPLOYMENT_RUNBOOK.md Section 4 (awaiting owner approval).

Next objectives (after owner staging deploy approval + PC4 Stage 1 Mock Acceptance):
1. Deploy Phase 4.7.1 API changes to staging (with owner approval) per docs/DEPLOYMENT_RUNBOOK.md Section 4 and verify non-printing smoke tests.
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

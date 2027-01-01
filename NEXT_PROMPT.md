# NEXT_PROMPT.md — Phase 4.8+ Continuation Prompt & PC4 Checklist

## Copy-Paste AI Continuation Prompt (Post-Phase 4.7)
```text
Continue PrintBridge by DTC on branch feat/print-bridge-mvp-11127241142862166970.
Read START_HERE.md, AGENTS.md, docs/CURRENT_STATUS.md, docs/CARRY_FORWARD.md, and docs/PC4_ACCEPTANCE_CHECKLIST.md first.

Current state (after Phase 4.7):
- Duplicate print prevention: AgentWorker requires HTTP 2xx ack on 'spooling' before any spooler/PDFium/driver handoff; D1 updateJobStatus is atomic + idempotent; lost post-handoff 'completed' ack logs [RECONCILE_NEEDED] without retrying.
- Windows credential & IPC security: SecureConfigStore fails closed if %PROGRAMDATA%\PrintBridge ACLs cannot be applied/verified (excludes BuiltinUsers and World).
- PDFium print fidelity: PdfiumDocumentPrinter uses per-page orientation (QueryPageSettings) and aspect-ratio-preserving centered DrawImage; verified via offscreen PDFium tests.
- Complete Windows packaging: build-windows.yml bundles native libs (IncludeNativeLibrariesForSelfExtract=true), packages complete PrintBridge-win-x64-portable.zip, verifies --diagnose on extracted artifacts, tests silent Inno Setup install/service/uninstall lifecycle, and verifies SHA256SUMS.txt.
- Session revocation: verifySessionToken enforces staff tokenVersion + isActive against D1/memory (401 on revoked tokens).
- Live staging (https://print-bridge-api-staging.yapxyz19.workers.dev): queue_paused=true (verified by GPT), mock-printer-test only; Phase 4.7 repo changes await owner approval for staging redeploy.

Next objectives (after owner PC4 Stage 1 Mock Acceptance):
1. Deploy Phase 4.7 API changes to staging (with owner approval) and verify PC4 heartbeat + mock job round-trip.
2. Obtain separate owner approval for Stage 2 attended 1-page physical print test on HP LaserJet Professional M1136 MFP (docs/PHYSICAL_PRINT_TEST_PLAN.md).
3. Configure Cloudflare Dashboard production prerequisites (WAF Rate Limiting on /api/jobs and /api/admin/login, ALLOWED_ORIGINS, optional Turnstile) before production Worker deployment.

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

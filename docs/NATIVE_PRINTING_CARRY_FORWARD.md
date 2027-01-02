# PrintBridge Connect — NP-2.5 Carry-Forward & Status

**Branch:** `feat/native-printing-poc`  
**Latest Verified Code Commit:** `83011c4`  
**Latest Verified CI Run:** [53300432874](https://github.com/divyasomaiya/printbridge/actions/runs/53300432874) (**4/4 jobs passed**)

## Verified & Completed

1. **API Contract Alignment (`32e4a5d`, `5c50352`)**:
   - `CloudApiJobSubmitter.cs` sends `application/json` with `fileBase64`, `filename`, `printerId`, `guestName`, `settings: { copies, pageRange, duplex, orientation, paperSize: "a4", colorMode }`, `idempotencyKey`.
   - Strictly requires confirmed server-generated `job.id`.
2. **Milestone 1 — Document Integrity & Strict CI Assertions (`9a9798d`)**:
   - `BuildPrintableTwoPagePdf()` computes PDF stream `/Length` values programmatically from encoded ASCII bytes.
   - `real-worker-integration` asserts D1 row count (`1`), matching `id`, `tenant_id`, `user_id`, `printer_id`, `original_filename`, `status`, `file_size_bytes`, `settings_json`, and exact R2 blob byte size.
3. **Milestone 2 — API Gateway Round Trip & SHA-256 Match (`cc1f148`, `53297214963`)**:
   - End-to-end in `real-worker-integration` CI against actual `apps/api/src/index.ts` via `wrangler dev --local` with isolated D1/R2 and all 4 migrations.
   - Verified `POST /api/agent/heartbeat`, `POST /api/agent/claim`, `GET /api/agent/jobs/{jobId}/download`, exact `SHA-256` match, `spooling` → `completed`, and final D1 assertion.
4. **Milestones 3 & 4 — Hardened Device Auth & Atomic Idempotency (`a47b574`, `83011c4`, `53300432874`)**:
   - Atomic `INSERT OR IGNORE` reservation (`job_id = 'reserved'`) before `api.createJob(...)`, with cleanup on failure so retries are never permanently blocked.
   - Full request fingerprint (`userId | printerId | normalized settings | fileBase64`).
   - Atomic `AND expires_at > ?` check inside pairing-code redemption (`POST /api/devices/enroll`).
   - `X-Device-Token` auth in `POST /api/jobs` (no silent fallback to guest mode; `401` invalid/revoked, `403` wrong printer).
   - Preserves existing name-first browser guest printing when `X-Device-Token` is absent.

## Remaining Work

- Dedicated CI tests exercising pairing code generation, enrollment, expiry, reuse, revocation, concurrent idempotency, and wrong-printer rejection against `wrangler dev --local`.
- **Milestone 2B**: Execute actual `AgentWorker.cs` + `PdfiumDocumentPrinter.cs` (rather than `curl`) in CI with PNG comparison artifacts.
- **Milestone 5**: Running-process automatic offline recovery test (without manually invoking `FlushPendingAsync`).
- **Milestone 6**: WinForms graphical setup wizard and system tray application (`WinExe`, no console window) + physical Windows 10 22H2 desktop verification.

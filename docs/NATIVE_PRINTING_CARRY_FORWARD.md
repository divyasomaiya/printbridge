# PrintBridge Connect — NP-2.5 Carry-Forward & Status

**Branch:** `feat/native-printing-poc`  
**Latest Verified Code Commit:** `a47b574`  
**Latest Verified CI Run:** [53298052676](https://github.com/divyasomaiya/printbridge/actions/runs/53298052676) (**4/4 jobs passed**)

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
4. **Milestone 3 & Milestone 4 — Device Enrollment, Revocation & Idempotency (`a47b574`, `53298052676`)**:
   - Implemented in `apps/api/src/index.ts` using `0003_device_enrollment_and_idempotency.sql`:
     - `POST /api/admin/devices/pairing-code` (admin only, single-use expiring pairing code)
     - `POST /api/devices/enroll` (atomic single-use code redemption, returns submission-only `deviceToken`)
     - `GET /api/admin/devices` (lists enrolled devices without `token_hash`)
     - `POST /api/admin/devices/:id/revoke` (revokes device token)
     - `X-Device-Token` auth in `POST /api/jobs` (no silent fallback to guest mode; returns `401` if invalid/revoked, `403` if wrong printer)
     - `job_idempotency_keys` deduplication in `POST /api/jobs` (`200` idempotent replay on identical payload, `409` on different payload)
   - Preserves existing name-first browser guest printing when no `X-Device-Token` is sent.

## Remaining Milestones

- **Milestone 2B**: Execute actual `AgentWorker.cs` + `PdfiumDocumentPrinter.cs` (rather than `curl`) in CI with PNG comparison artifacts.
- **Milestone 5**: Running-process automatic offline recovery test (without manually invoking `FlushPendingAsync`).
- **Milestone 6**: WinForms graphical setup wizard and system tray application (`WinExe`, no console window) + physical Windows 10 22H2 desktop verification.

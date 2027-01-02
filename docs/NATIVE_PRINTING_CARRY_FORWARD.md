# PrintBridge Connect — NP-2.5 Carry-Forward & Status

**Branch:** `feat/native-printing-poc`  
**Latest Verified Code Commit:** `cc1f148`  
**Latest Verified CI Run:** [53297214963](https://github.com/divyasomaiya/printbridge/actions/runs/53297214963) (**4/4 jobs passed**)

## Verified & Completed

1. **API Contract Alignment (`32e4a5d`, `5c50352`)**:
   - `CloudApiJobSubmitter.cs` sends `application/json` with `fileBase64`, `filename`, `printerId`, `guestName`, `settings: { copies, pageRange, duplex, orientation, paperSize: "a4", colorMode }`, `idempotencyKey`.
   - Strictly requires confirmed server-generated `job.id` (no `idempotencyKey` fallback).
2. **Milestone 1 — Document Integrity & Strict CI Assertions (`9a9798d`)**:
   - `BuildPrintableTwoPagePdf()` computes PDF stream `/Length` values programmatically from encoded ASCII bytes.
   - `real-worker-integration` asserts D1 row count (`1`), matching `id`, `tenant_id`, `user_id`, `printer_id`, `original_filename`, `status`, `file_size_bytes`, `settings_json` (`copies: 2`, `paperSize: "a4"`), and exact R2 blob byte size.
3. **Milestone 2 — Gateway Round Trip & SHA-256 Match (`cc1f148`, run `53297214963`)**:
   - End-to-end in `real-worker-integration` CI against actual `apps/api/src/index.ts` via `wrangler dev --local` with isolated D1/R2 and all 4 migrations (`0001_init.sql`, `0001_staging_seed.sql`, `0002_phase3_1_staff_and_retention.sql`, `0003_device_enrollment_and_idempotency.sql`):
     - `POST /api/agent/heartbeat`
     - `POST /api/agent/claim` (verifies `job.id` and `leaseToken`)
     - `GET /api/agent/jobs/{jobId}/download?leaseToken=...`
     - Exact `SHA-256` match between original submitted PDF and gateway-downloaded PDF
     - `POST /api/agent/status` (`spooling` → `completed`)
     - Final D1 assertion confirming `print_jobs.status === 'completed'`
4. **Windows Installer Acceptance & 5-Sample Visual Proof (`53297214963`)**:
   - `Build, Test & Package PrintBridgeConnect (win-x64)`: passed (1m20s)
   - `Mandatory Installer Acceptance (Clean Install, Print, Restart, Uninstall)`: passed (32s)
   - `Experimental Windows IPP Registration & Print Pipeline`: passed (43s), `Synthetic-Print-Output-Samples.zip` uploaded.

## Remaining Milestones

- **Milestone 3**: Wire `/api/devices/enroll`, `/api/devices/revoke`, and `X-Device-Token` auth into `apps/api/src/index.ts` using `0003_device_enrollment_and_idempotency.sql` (no silent fallback to guest mode).
- **Milestone 4**: Wire atomic `job_idempotency_keys` deduplication into `POST /api/jobs`.
- **Milestone 5**: Running-process automatic offline recovery test (without manually invoking `FlushPendingAsync`).
- **Milestone 6**: WinForms graphical setup wizard and system tray application (`WinExe`, no console window) + physical Windows 10 22H2 desktop verification.

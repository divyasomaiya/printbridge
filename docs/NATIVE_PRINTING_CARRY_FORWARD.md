# PrintBridge Connect — NP-2.5 Carry-Forward & Status

**Branch:** `feat/native-printing-poc`  
**Latest Verified Commit:** `9a9798d`  
**Latest Verified CI Run:** [53296400040](https://github.com/divyasomaiya/printbridge/actions/runs/53296400040) (4/4 jobs passed)

## Verified & Completed

1. **API Contract Alignment (`32e4a5d`, `5c50352`)**:
   - `CloudApiJobSubmitter.cs` sends `application/json` with `fileBase64`, `filename`, `printerId`, `guestName`, `settings: { copies, pageRange, duplex, orientation, paperSize: "a4", colorMode }`, `idempotencyKey`.
   - Strictly requires confirmed server-generated `job.id` (no `idempotencyKey` fallback).
2. **Real Worker Integration CI (`9229e56`, `7cd2faa`, `9a9798d`)**:
   - Mandatory `real-worker-integration` job runs actual `apps/api/src/index.ts` via `wrangler dev --local` with isolated D1/R2 and all 4 migrations (`0001_init.sql`, `0001_staging_seed.sql`, `0002_phase3_1_staff_and_retention.sql`, `0003_device_enrollment_and_idempotency.sql`).
   - Programmatically computes PDF stream `/Length` values in `BuildPrintableTwoPagePdf()`.
   - Programmatically asserts D1 row count (`1`), `id`, `tenant_id`, `user_id`, `printer_id`, `original_filename`, `status`, `file_size_bytes`, `settings_json`, and R2 blob size.
3. **Windows Installer Acceptance & 5-Sample Visual Proof (`53296400040`)**:
   - `Build, Test & Package PrintBridgeConnect (win-x64)`: passed (1m37s).
   - `Mandatory Installer Acceptance (Clean Install, Print, Restart, Uninstall)`: passed (42s).
   - `Experimental Windows IPP Registration & Print Pipeline`: passed (2m22s), `Synthetic-Print-Output-Samples.zip` uploaded.
4. **Schema Ready**:
   - Additive migration `apps/api/migrations/0003_device_enrollment_and_idempotency.sql` defines `enrolled_devices`, `device_pairing_codes`, and `job_idempotency_keys`.

## Remaining Milestones

- **Milestone 2**: Gateway round-trip in CI (heartbeat -> claim -> lease -> download -> PDFium offscreen render -> mock spooler ack -> audit log + PNG comparison artifacts).
- **Milestone 3**: Wire `/api/devices/enroll`, `/api/devices/revoke`, and `X-Device-Token` auth into `apps/api/src/index.ts` (no silent fallback to guest mode).
- **Milestone 4**: Wire atomic `job_idempotency_keys` deduplication into `POST /api/jobs`.
- **Milestone 5**: End-to-end running-process automatic offline recovery test (without manually invoking `FlushPendingAsync`).
- **Milestone 6**: WinForms graphical setup wizard and system tray application (`WinExe`, no console window) + physical Windows 10 22H2 desktop verification.

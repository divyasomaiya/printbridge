# PrintBridge Connect — NP-2.5 Carry-Forward & Status

**Branch:** `feat/native-printing-poc`  
**Latest Verified Code Commit:** `c2df9df`  
**Latest Verified CI Run:** [53306476989](https://github.com/divyasomaiya/printbridge/actions/runs/53306476989) (**4/4 jobs passed**)

## Deliverable Status Summary

| Deliverable | Status | Evidence |
|---|---|---|
| **A — Mandatory Device Auth & Atomic Idempotency Tests** | **COMPLETE** | `scripts/test-device-and-idempotency.mjs` (16/16 passed in `real-worker-integration` CI run `53306476989` against actual `wrangler dev --local` + isolated D1/R2) |
| **B — Actual Gateway Execution (`AgentWorker.cs` + `PdfiumDocumentPrinter.cs`)** | **PARTIAL** | Full API round trip (`heartbeat` → `claim` → `download` → exact `SHA-256` match → `spooling` → `completed`) verified in CI; executing the compiled `AgentWorker.cs` + `PdfiumDocumentPrinter.cs` binaries with PNG comparison artifacts remains pending |
| **C — Running-Process Automatic Offline Recovery** | **PARTIAL** | Background `FlushPendingAsync` loop with bounded backoff is in `Program.cs` and unit-tested via `LocalPendingQueue` / `CloudEmulator_EndToEnd`; running-executable restart E2E test without direct `FlushPendingAsync` invocation remains pending |
| **D — WinForms Setup Wizard & System Tray App** | **NOT STARTED** | `EnrollmentStore` (DPAPI) and `LocalPendingQueue` are implemented; `WinExe` GUI setup wizard + system tray app remains pending |

## What Deliverable A Verified (`c2df9df`, run `53306476989`)

All 16 checks passed against the real `apps/api/src/index.ts` Worker via `wrangler dev --local`:
1. Unauthorized pairing code creation rejected (`401`)
2. Admin login succeeded (`admin123`)
3. Admin created single-use pairing code (`201`)
4. Valid device enrollment returned submission-only `deviceToken` (`201`)
5. Reused pairing code rejected (`409`)
6. Device listing excludes sensitive `token_hash` / `deviceToken`
7. Device token rejected on admin endpoint (`401`/`403`)
8. Wrong printer rejected for enrolled device (`403`)
9. Valid device submission created job (`201`)
10. Identical sequential retry returned original receipt (`200 idempotentReplay: true`)
11. Same `idempotencyKey` with different copies rejected (`409`)
12. Same `idempotencyKey` with different PDF rejected (`409`)
13. Simultaneous identical submissions created exactly 1 job
14. Revoked device rejected (`401`, no silent guest fallback)
15. Invalid device token rejected (`401`, no silent guest fallback)
16. Name-first browser guest printing preserved (`201`)

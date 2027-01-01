# PrintBridge by DTC — Consolidated Release Acceptance Matrix

**Last Updated:** 2027-01-01 (Phase 4.7.2)

| Requirement Area | Status | Evidence & Notes |
| --- | --- | --- |
| **Cloudflare Access RS256/JWKS Auth** | `AUTOMATED TEST VERIFIED` | `_testJwk` removed; RS256 + JWKS + `CF_ACCESS_AUD` + `CF_ACCESS_TEAM_DOMAIN` verified in `api.test.ts` |
| **4-Level RBAC, PBKDF2, Temp Password, Revocation** | `AUTOMATED TEST VERIFIED` | `staff_users`, PBKDF2-SHA256, `mustChangePassword`, `tokenVersion` + `isActive` enforced in `verifySessionToken` |
| **D1-Backed Login Brute-Force Rate Limiting** | `AUTOMATED TEST VERIFIED` | `checkRateLimit` / `recordRateLimitHit` via D1 `audit_logs` (`429` after 10 failures), compatible with `*.workers.dev` free tier |
| **Production Guest Default-Off & Restricted CORS** | `AUTOMATED TEST VERIFIED` | Production requires `GUEST_PRINTING_ENABLED=true` + D1 `'true'`; `ALLOWED_ORIGINS` fail-closed |
| **Replay-Safe Printing & Durable Reconciliation** | `AUTOMATED TEST VERIFIED` | `updateJobStatus` validates lease/expiry before replay; `AuthorizeSpoolingAsync` requires `authorized:true && !replayed`; `pending-reconciliation.json` + `/api/agent/reconcile` |
| **48m Terminal / 48h Pending & History Retention** | `AUTOMATED TEST VERIFIED` | Tested against real `node:sqlite` (`0001_init` + `0001_staging_seed` + `0002` migrations) including `document_deleted_at` and R2 failure retry |
| **Safe Job Cancellation (`TOO_LATE_TO_CANCEL`)** | `AUTOMATED TEST VERIFIED` | Atomic `WHERE id = ? AND status = ?` for `pending`/`claimed`/`rendering`; `409` manual review for `spooling` |
| **Custom PDF.js Preview & `pdf-lib` Composer** | `AUTOMATED TEST VERIFIED` | Vector-preserving `embedPages()`, N-up 1–16, margins, scale, portrait/landscape, SHA-256 single source of truth |
| **Windows PDFium Rendering & `--self-test`** | `AUTOMATED TEST VERIFIED` | Alpha-over-white compositing, A4/A5/Letter/mixed-orientation verified offscreen; `--self-test` verified on standalone, portable & installed CI packages |
| **Windows Non-Admin ACL Denial & Installer Lifecycle** | `AUTOMATED TEST VERIFIED` | Genuine non-admin Windows user (`pb_std_user`) denied read/write on CI; service start/stop/restart, `qfailure`, upgrade preservation & uninstall verified |
| **PWA & Android Test APK** | `IMPLEMENTED` / `INDEPENDENTLY TESTABLE` | Static-shell-only `sw.js`, `manifest.json`, HTTPS-only WebView APK (`PrintBridge-android-test-apk`) |
| **PC4 Setup Wizard, Service Heartbeat & Reboot Recovery** | `HARDWARE PENDING` (`REQUIRES LOCAL PC4`) | One-time GUI install & reboot test on PC4 (`docs/PC4_ACCEPTANCE_CHECKLIST.md` Stage 1) |
| **Physical Printing on HP LaserJet M1136 MFP** | `HARDWARE PENDING` (`REQUIRES OWNER APPROVAL`) | Attended 1-page synthetic print test (`docs/PHYSICAL_PRINT_TEST_PLAN.md` Stage 2); physical paper output **UNTESTED** |
| **Office Docs (`.docx`/`.xlsx`/`.pptx`) & Hindi/Gujarati Live Print** | `INCOMPLETE` (External Viewer Dependent) | No libreoffice/headless converter bundled; relies on installed Windows viewer or PDF export; physical Hindi/Gujarati glyph check pending |

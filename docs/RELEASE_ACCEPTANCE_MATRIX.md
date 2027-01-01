# PrintBridge by DTC — Consolidated Release Acceptance Matrix

**Last Updated:** 2027-01-01 (Phase 4.7.3)

| Requirement Area | Verification Level | Evidence & Notes |
| --- | --- | --- |
| **Cloudflare Access RS256/JWKS Auth** | `Mock test verified` | `_testJwk` removed; RS256 + JWKS + `CF_ACCESS_AUD` + `CF_ACCESS_TEAM_DOMAIN` verified in `api.test.ts` |
| **4-Level RBAC, PBKDF2, Temp Password, Revocation** | `Mock test verified` | `staff_users`, PBKDF2-SHA256, `mustChangePassword`, `tokenVersion` + `isActive` enforced in `verifySessionToken` |
| **D1-Backed Login Brute-Force Rate Limiting** | `Real database integration verified` | `checkRateLimit` / `recordRateLimitHit` via D1 `audit_logs` (`429` after 10 failures), tested on `node:sqlite` |
| **Production Guest Default-Off & Restricted CORS** | `Mock test verified` | Production requires `GUEST_PRINTING_ENABLED=true` + D1 `'true'`; `ALLOWED_ORIGINS` fail-closed |
| **Replay-Safe Printing & Durable Reconciliation** | `Mock test verified` | `AuthorizeSpoolingAsync` requires `replayed === false` JSON boolean; `ReconcilePendingOutcomesAsync` preserves 404/409/malformed records; `inflight.json` crash marker promoted without resubmission |
| **48m Terminal / 48h Pending Retention & Claim Concurrency** | `Real database integration verified` | Tested against `node:sqlite` (`0001_init` + `0001_staging_seed` + `0002`); `claimJob` rejects >48h pending; `cleanupExpired` atomically expires pending before R2 delete |
| **Safe Job Cancellation (`TOO_LATE_TO_CANCEL`)** | `Real database integration verified` | Atomic `WHERE id = ? AND status = ?` for `pending`/`claimed`/`rendering`; `409` manual review for `spooling` |
| **Custom PDF.js Preview & `pdf-lib` Composer** | `Mock test verified` | Vector-preserving `embedPages()`, N-up 1–16, margins, scale, portrait/landscape, SHA-256 single source of truth |
| **Windows PDFium Rendering & `--self-test`** | `Windows CI verified` | Alpha-over-white compositing, A4/A5/Letter/mixed-orientation verified offscreen; `--self-test` verified on standalone, portable & installed CI packages |
| **Windows Real `SecureConfigStore` ACLs & Installer Lifecycle** | `Windows CI verified` | `--init-acl-test` + genuine standard user (`pb_std_user`) denied read/write on CI; service start/stop/restart, `qfailure`, upgrade preservation & uninstall verified |
| **Browser UI E2E, Setup Wizard GUI, PWA & Android APK** | `Source implemented` (Incomplete live E2E) | `sw.js`, `manifest.json`, `PrintBridgeTray` wizard, Android WebView APK built; live browser automation, Android device install & licensing audit pending |
| **PC4 Setup Wizard, Service Heartbeat & Reboot Recovery** | `Actual PC4 acceptance pending` | One-time GUI install & reboot test on PC4 (`docs/PC4_ACCEPTANCE_CHECKLIST.md` Stage 1) |
| **Physical Printing on HP LaserJet M1136 MFP** | `Physical printer acceptance pending` | Attended 1-page synthetic print test (`docs/PHYSICAL_PRINT_TEST_PLAN.md` Stage 2); physical paper output **UNTESTED** |
| **Office Docs (`.docx`/`.xlsx`/`.pptx`) & Hindi/Gujarati Live Print** | `Production approval pending` / Incomplete | Relies on installed Windows viewer; physical Hindi/Gujarati glyph check pending |

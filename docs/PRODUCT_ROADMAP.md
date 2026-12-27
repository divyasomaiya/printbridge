# Product Roadmap — PrintBridge by DTC

- **Phase 1 (Complete)**: Critical auth fix (removed `_testJwk`, enforced Cloudflare Access JWKS RS256).
- **Phase 2 / 2.1 (Complete)**: Public upload hardening, D1/R2 rollback, staging safety gate, `npm ci` CI repair.
- **Phase 3 / 3.1 / 3.2 (Complete on Staging)**:
  - Isolated Cloudflare staging (`print-bridge-api-staging`, `print-bridge-d1-staging`, `print-bridge-documents-staging`).
  - Chrome-style print UI with locally vendored `pdf-lib` + `PDF.js` vector-preserving preview (single source of truth).
  - Individual staff accounts, PBKDF2-SHA256, `mustChangePassword`, 4-level RBAC, gateway heartbeat, 48m/48h retention, CSV export.
- **Phase 4 (Next)**:
  - PC4 mock-only verification & automatic startup via Task Scheduler.
  - Native PDFium rasterization on Windows x64 for deterministic prepared-PDF printing (no double margins/scaling).
  - Controlled attended physical print test on HP LaserJet Professional M1136 MFP.
- **Phase 5 (Commercialization)**:
  - Cloudflare WAF rate limiting, restricted CORS, optional Turnstile widget, multi-tenant onboarding, billing/quotas.

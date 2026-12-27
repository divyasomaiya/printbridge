# Commercial Readiness — PrintBridge by DTC

## Ready Today
- Vector-preserving browser-side PDF preparation (`pdf-lib`, MIT) and custom `<canvas>` preview (`pdfjs-dist`, Apache-2.0) with zero external conversion services.
- Single source of truth between previewed PDF and uploaded PDF (SHA-256 verified).
- Permissive third-party licenses suitable for commercial redistribution (see `docs/THIRD_PARTY_LICENSES.md`).
- Individual staff accounts (PBKDF2-SHA256), role isolation, and 48m/48h retention policy.

## Blockers Before Commercial / Production Launch
1. **Distributed rate limiting** (Cloudflare WAF Rate Limiting rules on `/api/jobs` and `/api/admin/login`).
2. **Restricted CORS** (narrow `Access-Control-Allow-Origin` from `*` to tenant domain).
3. **Turnstile frontend widget** (optional bot protection paired with `TURNSTILE_SECRET_KEY`).
4. **Deterministic Windows PDFium printing** on PC4 (replace shell `printto` reliance).
5. **Physical printing verification** on HP LaserJet Professional M1136 MFP.

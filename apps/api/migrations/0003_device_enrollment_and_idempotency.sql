-- Additive migration for PrintBridge Connect device enrollment, revocation, and server-side idempotency
-- SAFETY: Never apply to production D1 without explicit owner approval. Used in isolated local/CI tests only.

CREATE TABLE IF NOT EXISTS enrolled_devices (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    employee_name TEXT NOT NULL,
    printer_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    is_revoked INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    revoked_at INTEGER
);

CREATE TABLE IF NOT EXISTS device_pairing_codes (
    code_hash TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    printer_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
);

CREATE TABLE IF NOT EXISTS job_idempotency_keys (
    tenant_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    payload_sha256 TEXT NOT NULL,
    job_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (tenant_id, idempotency_key)
);

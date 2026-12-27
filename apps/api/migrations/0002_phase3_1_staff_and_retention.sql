-- Print Bridge by DTC — Phase 3.1 Incremental Migration
-- SAFETY: Incremental migration ONLY. Do NOT re-run 0001_init.sql on production.
-- Apply to isolated staging first after verifying the target D1 database ID.

-- Persistent individual staff accounts (never deleted by retention cleanup)
CREATE TABLE IF NOT EXISTS staff_users (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    staff_id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff', -- 'super_admin' | 'admin' | 'staff'
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 1,
    is_active INTEGER NOT NULL DEFAULT 1,
    max_copies_limit INTEGER NOT NULL DEFAULT 50,
    token_version INTEGER NOT NULL DEFAULT 1,
    last_login_at INTEGER,
    last_active_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

-- Live gateway agent heartbeat & printer availability
CREATE TABLE IF NOT EXISTS gateway_heartbeats (
    agent_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    hostname TEXT NOT NULL,
    os_version TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'online',
    printers_json TEXT NOT NULL DEFAULT '[]',
    last_seen_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

-- Incremental print_jobs columns for RBAC, scheduling, priority, and 48m/48h retention
ALTER TABLE print_jobs ADD COLUMN user_role TEXT DEFAULT 'guest';
ALTER TABLE print_jobs ADD COLUMN page_count INTEGER;
ALTER TABLE print_jobs ADD COLUMN priority TEXT DEFAULT 'normal';
ALTER TABLE print_jobs ADD COLUMN scheduled_at INTEGER;
ALTER TABLE print_jobs ADD COLUMN document_deleted_at INTEGER;

-- Default guest printing enabled (admins can toggle off via /admin)
INSERT OR IGNORE INTO system_settings (key, value, updated_at)
VALUES ('guest_printing_enabled', 'true', 1715000000);

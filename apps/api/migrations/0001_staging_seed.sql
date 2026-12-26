-- Print Bridge by DTC — STAGING ONLY Seed Script
-- SAFETY: NEVER execute this file against production D1 (print-bridge-d1).
-- Run ONLY on isolated staging D1 (print-bridge-d1-staging) after 0001_init.sql.

INSERT OR IGNORE INTO tenants (id, name, created_at)
VALUES ('dtc-staging', 'DTC Staging (Mock Only)', 1715000000);

INSERT OR IGNORE INTO printers (
    id, tenant_id, name, host, share_name, full_unc_path,
    is_online, supports_color, supports_auto_duplex, supports_manual_duplex,
    max_copies, description, updated_at
) VALUES (
    'mock-printer-test',
    'dtc-staging',
    'PrintBridge Mock Diagnostic Printer',
    'GATEWAY-LOCAL',
    'MockPrinter',
    'MockPrinter',
    1,
    1,
    1,
    1,
    5,
    'In-memory diagnostic mock printer for isolated staging only',
    1715000000
);

-- Force safe staging defaults: queue paused, low copy limit
INSERT OR REPLACE INTO system_settings (key, value, updated_at)
VALUES ('queue_paused', 'true', 1715000000);

INSERT OR REPLACE INTO system_settings (key, value, updated_at)
VALUES ('max_copies_limit', '5', 1715000000);

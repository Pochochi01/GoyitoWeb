-- Reversión de mp_oauth_migration.sql
-- Borra SOLO las dos tablas que creó esa migración. No toca órdenes, pagos
-- ni ninguna otra tabla. Al revertir, los cobros vuelven a usar
-- MP_ACCESS_TOKEN del .env (comportamiento anterior).
-- ⚠ Se pierde la vinculación OAuth y su auditoría: hacer backup antes si interesa.
DROP TABLE IF EXISTS integration_audit_log;
DROP TABLE IF EXISTS payment_integrations;

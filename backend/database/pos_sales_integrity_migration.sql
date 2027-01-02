-- ============================================================
--  GoyitoWeb · Integridad de ventas POS (incremental, NO destructiva)
--  - Solo AGREGA columnas NULL/DEFAULT y un índice a sales_orders.
--  - No modifica ni borra filas existentes.
--  - Idempotente: se puede ejecutar más de una vez.
--  Compatible MySQL 5.7 / 8.x
--  Uso: mysql -u USUARIO -p goyitoweb < pos_sales_integrity_migration.sql
-- ============================================================

-- Clave de idempotencia enviada por el POS (evita ventas duplicadas)
SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_orders' AND COLUMN_NAME = 'idempotency_key');
SET @s = IF(@c = 0, 'ALTER TABLE sales_orders ADD COLUMN idempotency_key VARCHAR(64) NULL DEFAULT NULL', 'SELECT 1');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

-- Detalle económico para reimprimir el ticket completo
SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_orders' AND COLUMN_NAME = 'subtotal');
SET @s = IF(@c = 0, 'ALTER TABLE sales_orders ADD COLUMN subtotal DECIMAL(12,2) NULL DEFAULT NULL', 'SELECT 1');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_orders' AND COLUMN_NAME = 'descuento_pct');
SET @s = IF(@c = 0, 'ALTER TABLE sales_orders ADD COLUMN descuento_pct DECIMAL(5,2) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_orders' AND COLUMN_NAME = 'monto_recibido');
SET @s = IF(@c = 0, 'ALTER TABLE sales_orders ADD COLUMN monto_recibido DECIMAL(12,2) NULL DEFAULT NULL', 'SELECT 1');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_orders' AND COLUMN_NAME = 'vuelto');
SET @s = IF(@c = 0, 'ALTER TABLE sales_orders ADD COLUMN vuelto DECIMAL(12,2) NULL DEFAULT NULL', 'SELECT 1');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

-- Índice único de idempotencia (admite varios NULL → no afecta ventas anteriores)
SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_orders' AND INDEX_NAME = 'uq_so_idempotency');
SET @s = IF(@c = 0, 'ALTER TABLE sales_orders ADD UNIQUE KEY uq_so_idempotency (idempotency_key)', 'SELECT 1');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

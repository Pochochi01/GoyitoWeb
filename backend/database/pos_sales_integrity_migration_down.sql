-- Reversión de pos_sales_integrity_migration.sql
-- ATENCIÓN: borra el detalle de recibido/vuelto/descuento/idempotencia guardado
-- desde que se aplicó la migración. Las ventas, ítems y stock NO se tocan.
-- Ejecutar solo manualmente y con backup previo.
ALTER TABLE sales_orders
  DROP INDEX uq_so_idempotency,
  DROP COLUMN idempotency_key,
  DROP COLUMN subtotal,
  DROP COLUMN descuento_pct,
  DROP COLUMN monto_recibido,
  DROP COLUMN vuelto;

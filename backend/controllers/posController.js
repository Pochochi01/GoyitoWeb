const { pool }   = require('../config/db')
const ProductStock  = require('../models/ProductStock')
const StockMovement = require('../models/StockMovement')

// ─── GET /api/pos/products?q=&limit=&barcode= ────────────────
// Devuelve productos activos (activo=1 = tienen stock).
// Si se pasa ?barcode=xxx busca por código de barras exacto.
async function searchProducts(req, res, next) {
  try {
    const { q = '', limit = 48, barcode } = req.query

    if (barcode) {
      // Búsqueda exacta por código de barras (para lectores)
      const Product = require('../models/Product')
      const product = await Product.findByBarcode(barcode)
      return res.json(product ? [product] : [])
    }

    const [rows] = await pool.query(
      `SELECT p.id, p.titulo AS title, p.precio AS price, p.descuento AS discount,
              -- Imagen principal = products.imagen. Respaldo coherente si falta:
              -- la primera imagen extra del MISMO producto según su orden.
              COALESCE(NULLIF(p.imagen, ''),
                (SELECT pi.ruta FROM product_images pi
                  WHERE pi.producto_id = p.id ORDER BY pi.orden, pi.id LIMIT 1)) AS image,
              p.barcode, c.nombre AS category,
              COALESCE(ps.stock, 0) AS stock, ps.costo
       FROM products p
       JOIN categories c ON c.id = p.categoria_id
       LEFT JOIN product_stock ps ON ps.producto_id = p.id
       WHERE p.activo = 1
         AND (p.titulo LIKE ? OR p.barcode = ?)
       ORDER BY p.titulo
       LIMIT ?`,
      [`%${q}%`, q, +limit]
    )
    res.json(rows)
  } catch (err) { next(err) }
}

// ─── GET /api/pos/customers?q= ───────────────────────────────
async function searchCustomers(req, res, next) {
  try {
    const { q = '' } = req.query
    const like = `%${q}%`
    const [rows] = await pool.query(
      `SELECT id, nombre, email, telefono, segmento
       FROM customers
       WHERE nombre LIKE ? OR email LIKE ? OR telefono LIKE ?
       ORDER BY nombre LIMIT 10`,
      [like, like, like]
    )
    res.json(rows)
  } catch (err) { next(err) }
}

// ─── GET /api/pos/branches ────────────────────────────────────
async function getBranches(req, res, next) {
  try {
    const [rows] = await pool.query(
      `SELECT * FROM pos_branches WHERE activa = 1 ORDER BY nombre`
    )
    res.json(rows)
  } catch (err) { next(err) }
}

// ─── POST /api/pos/sales ─────────────────────────────────────
// Registra una venta POS de confirmación inmediata en UNA transacción:
// valida → bloquea stock (FOR UPDATE) → inserta venta e ítems → descuenta
// stock → registra movimientos → commit. Si algo falla, rollback total.
//
// Los métodos del POS se confirman en el mostrador (efectivo, o terminal /
// transferencia / QR verificados por el cajero), por eso quedan 'Pagada'.
const METODOS_POS = ['Efectivo', 'Tarjeta Cred', 'Débito', 'Transferencia', 'MercadoPago']
const IDEM_RE     = /^[A-Za-z0-9-]{16,64}$/
const round2      = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100

class SaleError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.expose = true; Object.assign(this, extra) }
}

// ¿La migración pos_sales_integrity ya se aplicó? (se cachea el resultado
// positivo; si falta, se registra la venta igual con las columnas clásicas)
let extColsReady = false
async function hasExtCols() {
  if (extColsReady) return true
  const [[r]] = await pool.query(
    `SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_orders'
        AND COLUMN_NAME IN ('idempotency_key','subtotal','descuento_pct','monto_recibido','vuelto')`
  )
  extColsReady = r.n === 5
  return extColsReady
}

const SALE_SELECT = `
  SELECT so.*,
         u.nombre     AS operador_nombre,
         c.nombre     AS cliente_nombre,
         c.email      AS cliente_email,
         c.telefono   AS cliente_telefono,
         pb.nombre    AS sucursal_nombre,
         pb.direccion AS sucursal_direccion,
         pb.telefono  AS sucursal_telefono
  FROM sales_orders so
  LEFT JOIN users        u  ON u.id  = so.operador_id
  LEFT JOIN customers    c  ON c.id  = so.cliente_id
  LEFT JOIN pos_branches pb ON pb.id = so.sucursal_id
  WHERE so.id = ?`

/** Venta completa para el ticket (incluye movimientos de stock asociados). */
async function loadSale(id, db = pool) {
  const [[sale]] = await db.query(SALE_SELECT, [id])
  if (!sale) return null
  // LEFT JOIN: si un producto se borró después, la línea histórica se conserva
  const [items] = await db.query(
    `SELECT soi.*, p.titulo FROM sales_order_items soi
       LEFT JOIN products p ON p.id = soi.producto_id
      WHERE soi.orden_id = ? ORDER BY soi.id`, [id])
  const [movimientos] = await db.query(
    `SELECT m.id, m.fecha, m.tipo, m.cantidad, m.motivo, m.producto_id, p.titulo AS producto
       FROM stock_movements m LEFT JOIN products p ON p.id = m.producto_id
      WHERE m.motivo IN (?, ?) ORDER BY m.id`,
    [`Venta POS #${id}`, `Anulación venta POS #${id}`])
  const subtotalItems = round2(items.reduce((s, i) => s + Number(i.subtotal), 0))
  const subtotal  = sale.subtotal != null ? Number(sale.subtotal) : subtotalItems
  const descuento = sale.descuento_pct != null ? Number(sale.descuento_pct) : 0
  return {
    ...sale, items, movimientos, subtotal,
    descuento,                                   // % (compatibilidad con el ticket)
    descuento_monto: round2(subtotal - Number(sale.total)),
  }
}

async function createSale(req, res, next) {
  const { items, metodo_pago, cliente_id, descuento = 0, sucursal_id, monto_recibido, idempotency_key } = req.body || {}

  // ── Validación de entrada (antes de abrir la transacción) ──
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ message: 'La venta no tiene productos' })
  if (items.length > 200) return res.status(400).json({ message: 'Demasiados productos en una venta' })
  if (!METODOS_POS.includes(metodo_pago)) return res.status(400).json({ message: 'Método de pago inválido' })
  const desc = Number(descuento)
  if (!Number.isFinite(desc) || desc < 0 || desc > 100) return res.status(400).json({ message: 'Descuento inválido (0 a 100%)' })
  if (idempotency_key != null && !IDEM_RE.test(String(idempotency_key))) return res.status(400).json({ message: 'Clave de operación inválida' })

  // Agrupar por producto (dos líneas del mismo producto = una sola reserva de stock)
  const qtyById = new Map()
  for (const it of items) {
    const id = Number(it?.producto_id), qty = Number(it?.cantidad)
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: 'Producto inválido en la venta' })
    if (!Number.isInteger(qty) || qty <= 0 || qty > 100000) return res.status(400).json({ message: 'Cantidad inválida en la venta' })
    qtyById.set(id, (qtyById.get(id) || 0) + qty)
  }

  let recibido = null
  if (monto_recibido != null && monto_recibido !== '') {
    recibido = Number(monto_recibido)
    if (!Number.isFinite(recibido) || recibido < 0) return res.status(400).json({ message: 'Importe recibido inválido' })
  }

  const ext = await hasExtCols().catch(() => false)
  const key = ext && idempotency_key ? String(idempotency_key) : null

  // Reintento de una venta que ya se registró → se devuelve la misma venta
  if (key) {
    const [[prev]] = await pool.query('SELECT id FROM sales_orders WHERE idempotency_key = ?', [key])
    if (prev) return res.status(200).json({ ...(await loadSale(prev.id)), duplicate: true })
  }

  // IMPORTANTE: la conexión transaccional se libera ANTES de cualquier consulta
  // por el pool (loadSale, búsqueda por clave). Si se pidiera una segunda
  // conexión mientras se retiene la primera, con muchas ventas simultáneas el
  // pool se agotaría y todas quedarían esperándose entre sí.
  const conn = await pool.getConnection()
  let released = false
  const release = () => { if (!released) { released = true; conn.release() } }
  let orderId = null
  try {
    await conn.beginTransaction()

    // ── Bloqueo de stock: filas ordenadas por id (evita deadlocks entre cajas)
    const ids = [...qtyById.keys()].sort((a, b) => a - b)
    const [prods] = await conn.query(
      `SELECT p.id, p.titulo, p.precio, p.descuento, p.activo, ps.stock
         FROM products p
         LEFT JOIN product_stock ps ON ps.producto_id = p.id
        WHERE p.id IN (?) ORDER BY p.id FOR UPDATE`, [ids])
    const byId = new Map(prods.map(p => [p.id, p]))

    const faltantes = []
    for (const id of ids) {
      const p = byId.get(id)
      if (!p) throw new SaleError(409, 'Un producto de la venta ya no existe', { code: 'product_missing', producto_id: id })
      const disponible = Number(p.stock ?? 0)
      if (disponible < qtyById.get(id)) faltantes.push({ producto_id: id, titulo: p.titulo, disponible, solicitado: qtyById.get(id) })
    }
    if (faltantes.length) {
      const f = faltantes[0]
      throw new SaleError(409, faltantes.length === 1
        ? `Stock insuficiente de "${f.titulo}": hay ${f.disponible}, se pidieron ${f.solicitado}`
        : `Stock insuficiente en ${faltantes.length} productos`, { code: 'insufficient_stock', faltantes })
    }

    // ── Importes calculados en el servidor con el precio vigente (no se confía en el cliente)
    const lines = ids.map(id => {
      const p = byId.get(id)
      const unit = Number(p.descuento) > 0 ? round2(Number(p.precio) * (1 - Number(p.descuento) / 100)) : round2(p.precio)
      return { producto_id: id, nombre_producto: p.titulo, cantidad: qtyById.get(id), precio_unit: unit }
    })
    const subtotal = round2(lines.reduce((s, l) => s + l.cantidad * l.precio_unit, 0))
    const total    = round2(subtotal * (1 - desc / 100))

    let vuelto = null
    if (metodo_pago === 'Efectivo') {
      if (recibido == null) recibido = total                     // pago exacto
      if (recibido + 0.001 < total) throw new SaleError(400, `El importe recibido ($${recibido}) es menor al total ($${total})`, { code: 'insufficient_cash' })
      vuelto = round2(recibido - total)
    } else {
      recibido = null                                             // solo aplica a efectivo
    }

    const fecha = new Date().toISOString().split('T')[0]
    const cols  = ['fecha', 'canal', 'cliente_id', 'operador_id', 'estado', 'metodo_pago', 'total', 'sucursal_id']
    const vals  = [fecha, 'POS', cliente_id || null, req.user.id, 'Pagada', metodo_pago, total, sucursal_id || req.user.sucursal_id || null]
    if (ext) { cols.push('idempotency_key', 'subtotal', 'descuento_pct', 'monto_recibido', 'vuelto'); vals.push(key, subtotal, desc, recibido, vuelto) }
    const [result] = await conn.query(
      `INSERT INTO sales_orders (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals)
    orderId = result.insertId

    for (const l of lines) {
      await conn.query(
        `INSERT INTO sales_order_items (orden_id, producto_id, nombre_producto, cantidad, precio_unit)
         VALUES (?, ?, ?, ?, ?)`,
        [orderId, l.producto_id, l.nombre_producto, l.cantidad, l.precio_unit])
      // Fila ya bloqueada y validada: el descuento es exacto (nunca negativo)
      await ProductStock.adjustStock(l.producto_id, -l.cantidad, conn)
      await StockMovement.create({
        fecha, producto_id: l.producto_id, tipo: 'Salida', cantidad: l.cantidad,
        motivo: `Venta POS #${orderId}`, usuario_id: req.user.id,
      }, conn)
    }

    await conn.commit()
    release()
    res.status(201).json(await loadSale(orderId))
  } catch (err) {
    if (!released) { await conn.rollback().catch(() => {}); release() }
    // Dos envíos simultáneos con la misma clave: el segundo choca con el índice único
    if (err.code === 'ER_DUP_ENTRY' && key && /idempotency/.test(err.message)) {
      const [[prev]] = await pool.query('SELECT id FROM sales_orders WHERE idempotency_key = ?', [key])
      if (prev) return res.status(200).json({ ...(await loadSale(prev.id)), duplicate: true })
    }
    if (err instanceof SaleError) {
      const { status, message, code, faltantes } = err
      return res.status(status).json({ message, code, faltantes })
    }
    next(err)
  } finally {
    release()
  }
}

// ─── POST /api/pos/sales/:id/cancel ──────────────────────────
// Anula una venta POS pagada y devuelve el stock UNA sola vez
// (la fila de la venta se bloquea y el cambio de estado es la marca).
async function cancelSale(req, res, next) {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: 'Venta inválida' })
  const conn = await pool.getConnection()
  let released = false
  const release = () => { if (!released) { released = true; conn.release() } }
  try {
    await conn.beginTransaction()
    const [[sale]] = await conn.query('SELECT id, canal, estado, sucursal_id FROM sales_orders WHERE id = ? FOR UPDATE', [id])
    if (!sale || sale.canal !== 'POS') { await conn.rollback(); return res.status(404).json({ message: 'Venta no encontrada' }) }
    if (req.user.rol === 'pos' && req.user.sucursal_id && sale.sucursal_id !== req.user.sucursal_id) {
      await conn.rollback(); return res.status(403).json({ message: 'La venta pertenece a otra sucursal' })
    }
    if (sale.estado === 'Cancelada') { await conn.rollback(); return res.status(409).json({ message: 'La venta ya estaba anulada', code: 'already_cancelled' }) }

    // Solo se devuelve lo que efectivamente salió por esta venta
    const [salidas] = await conn.query(
      `SELECT producto_id, SUM(cantidad) AS cantidad FROM stock_movements
        WHERE motivo = ? AND tipo = 'Salida' GROUP BY producto_id ORDER BY producto_id`, [`Venta POS #${id}`])
    const fecha = new Date().toISOString().split('T')[0]
    for (const s of salidas) {
      const [[exists]] = await conn.query('SELECT id FROM products WHERE id = ? FOR UPDATE', [s.producto_id])
      if (!exists) continue
      await ProductStock.adjustStock(s.producto_id, Number(s.cantidad), conn)
      await StockMovement.create({
        fecha, producto_id: s.producto_id, tipo: 'Entrada', cantidad: Number(s.cantidad),
        motivo: `Anulación venta POS #${id}`, usuario_id: req.user.id,
      }, conn)
    }
    await conn.query("UPDATE sales_orders SET estado = 'Cancelada' WHERE id = ?", [id])
    await conn.commit()
    release()                                  // antes de consultar por el pool
    res.json(await loadSale(id))
  } catch (err) {
    if (!released) { await conn.rollback().catch(() => {}); release() }
    next(err)
  } finally {
    release()
  }
}

// ─── GET /api/pos/sales?fecha=&sucursal_id= ──────────────────
async function listSales(req, res, next) {
  try {
    const today  = req.query.fecha || new Date().toISOString().split('T')[0]
    const params = [today]
    let extra    = ''

    if (req.query.sucursal_id) {
      extra = 'AND so.sucursal_id = ?'
      params.push(+req.query.sucursal_id)
    } else if (req.user.rol === 'pos' && req.user.sucursal_id) {
      extra = 'AND so.sucursal_id = ?'
      params.push(req.user.sucursal_id)
    }

    const [rows] = await pool.query(
      `SELECT so.id, so.fecha, so.total, so.metodo_pago, so.estado,
              u.nombre  AS operador_nombre,
              c.nombre  AS cliente_nombre,
              pb.nombre AS sucursal_nombre,
              (SELECT COUNT(*) FROM sales_order_items WHERE orden_id = so.id) AS items_count
       FROM sales_orders so
       LEFT JOIN users        u  ON u.id  = so.operador_id
       LEFT JOIN customers    c  ON c.id  = so.cliente_id
       LEFT JOIN pos_branches pb ON pb.id = so.sucursal_id
       WHERE so.canal = 'POS' AND so.fecha = ? ${extra}
       ORDER BY so.id DESC`,
      params
    )
    res.json(rows)
  } catch (err) { next(err) }
}

// ─── GET /api/pos/sales/:id ───────────────────────────────────
// Solo lectura: reimprimir/compartir un ticket nunca crea ni modifica ventas.
async function getSaleById(req, res, next) {
  try {
    const sale = await loadSale(+req.params.id)
    if (!sale || sale.canal !== 'POS') return res.status(404).json({ message: 'Venta no encontrada' })
    res.json(sale)
  } catch (err) { next(err) }
}

// ─── GET /api/pos/reports?fecha=&sucursal_id= ────────────────
async function getReports(req, res, next) {
  try {
    const today  = req.query.fecha || new Date().toISOString().split('T')[0]
    const params = [today]
    let extra    = ''

    const sid = req.query.sucursal_id ||
      (req.user.rol === 'pos' ? req.user.sucursal_id : null)
    if (sid) { extra = 'AND so.sucursal_id = ?'; params.push(+sid) }

    const [[kpis]] = await pool.query(
      `SELECT COUNT(*)        AS total_ventas,
              SUM(total)      AS ingresos,
              ROUND(AVG(total),2) AS ticket_promedio,
              SUM(CASE WHEN estado='Cancelada' THEN 1 ELSE 0 END) AS canceladas
       FROM sales_orders so
       WHERE canal = 'POS' AND fecha = ? ${extra}`,
      params
    )
    const [byPayment] = await pool.query(
      `SELECT metodo_pago, COUNT(*) AS cantidad, SUM(total) AS total
       FROM sales_orders so
       WHERE canal='POS' AND fecha=? AND estado!='Cancelada' ${extra}
       GROUP BY metodo_pago ORDER BY total DESC`,
      params
    )
    const [topProducts] = await pool.query(
      `SELECT p.titulo, SUM(soi.cantidad) AS unidades, SUM(soi.subtotal) AS ingresos
       FROM sales_order_items soi
       JOIN products p ON p.id = soi.producto_id
       JOIN sales_orders so ON so.id = soi.orden_id
       WHERE so.canal='POS' AND so.fecha=? AND so.estado!='Cancelada' ${extra}
       GROUP BY soi.producto_id, p.titulo
       ORDER BY unidades DESC LIMIT 8`,
      params
    )
    const [hourly] = await pool.query(
      `SELECT HOUR(created_at) AS hora, COUNT(*) AS ventas, SUM(total) AS total
       FROM sales_orders so
       WHERE canal='POS' AND fecha=? AND estado!='Cancelada' ${extra}
       GROUP BY HOUR(created_at) ORDER BY hora`,
      params
    )

    res.json({ fecha: today, kpis, byPayment, topProducts, hourly })
  } catch (err) { next(err) }
}

module.exports = {
  searchProducts, searchCustomers, getBranches,
  createSale, cancelSale, listSales, getSaleById, getReports,
}

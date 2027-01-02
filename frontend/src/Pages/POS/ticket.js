// Ticket interno de venta POS: HTML (vista previa + impresión), texto para
// WhatsApp y normalización de teléfonos. Sin dependencias externas.

const EMPRESA   = 'ZolImportados'

export const money = (n) => `$${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const esc   = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const when  = (sale) => {
  const d = sale.created_at ? new Date(sale.created_at) : null
  return d && !isNaN(d) ? d.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : String(sale.fecha || '').slice(0, 10)
}

/** Totales del ticket a partir de lo guardado (compatibilidad con ventas viejas). */
function totalsOf(sale) {
  const items    = sale.items || []
  const subtotal = sale.subtotal != null ? Number(sale.subtotal) : items.reduce((s, i) => s + Number(i.subtotal), 0)
  const pct      = Number(sale.descuento || sale.descuento_pct || 0)
  const descMonto = sale.descuento_monto != null ? Number(sale.descuento_monto) : +(subtotal - Number(sale.total)).toFixed(2)
  return { items, subtotal, pct, descMonto: Math.max(0, descMonto) }
}

/**
 * HTML del ticket: una sola fuente para la vista previa y la impresión.
 * Ticket interno de venta — NO es un comprobante fiscal.
 */
export function ticketHtml(sale, mm = 80) {
  const { items, subtotal, pct, descMonto } = totalsOf(sale)
  const anulada = sale.estado === 'Cancelada'
  const row = (l, r, cls = '') => `<div class="row ${cls}"><span>${l}</span><span>${r}</span></div>`
  return `
  <div class="tk" style="--w:${mm === 58 ? '48mm' : '72mm'}">
    <div class="c b big">${esc(EMPRESA)}</div>
    ${sale.sucursal_nombre ? `<div class="c">${esc(sale.sucursal_nombre)}</div>` : ''}
    ${sale.sucursal_direccion ? `<div class="c s">${esc(sale.sucursal_direccion)}</div>` : ''}
    ${sale.sucursal_telefono ? `<div class="c s">Tel. ${esc(sale.sucursal_telefono)}</div>` : ''}
    <div class="c s b">TICKET INTERNO · NO VÁLIDO COMO FACTURA</div>
    ${anulada ? '<div class="c b big">*** VENTA ANULADA ***</div>' : ''}
    <hr/>
    ${row('Venta Nº', `<b>#${esc(sale.id)}</b>`)}
    ${row('Fecha', esc(when(sale)))}
    ${sale.operador_nombre ? row('Vendedor', esc(sale.operador_nombre)) : ''}
    ${sale.cliente_nombre ? row('Cliente', esc(sale.cliente_nombre)) : ''}
    <hr/>
    ${items.map(it => `
      <div class="it">${esc(it.nombre_producto || it.titulo)}</div>
      ${row(`${esc(it.cantidad)} x ${money(it.precio_unit)}`, money(it.subtotal), 's')}`).join('')}
    <hr/>
    ${row('Subtotal', money(subtotal))}
    ${descMonto > 0 ? row(`Descuento${pct ? ` ${esc(pct)}%` : ''}`, `-${money(descMonto)}`) : ''}
    ${row('TOTAL', money(sale.total), 'b big')}
    ${row('Pago', esc(sale.metodo_pago))}
    ${sale.monto_recibido != null ? row('Recibido', money(sale.monto_recibido)) : ''}
    ${sale.vuelto != null ? row('Vuelto', money(sale.vuelto)) : ''}
    <hr/>
    <div class="c">¡Gracias por su compra!</div>
  </div>`
}

export const TICKET_CSS = `
  .tk{width:var(--w);max-width:100%;margin:0 auto;font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;color:#000}
  .tk .c{text-align:center}.tk .b{font-weight:700}.tk .s{font-size:11px}.tk .big{font-size:14px}
  .tk .row{display:flex;justify-content:space-between;gap:8px}.tk .row span:last-child{text-align:right;white-space:nowrap}
  .tk .it{margin-top:3px;word-break:break-word}
  .tk hr{border:0;border-top:1px dashed #000;margin:6px 0}`

/** Texto legible para compartir por WhatsApp. */
export function ticketText(sale) {
  const { items, subtotal, pct, descMonto } = totalsOf(sale)
  return [
    `*${EMPRESA} — Venta #${sale.id}*`,
    sale.estado === 'Cancelada' ? '*VENTA ANULADA*' : '',
    `Fecha: ${when(sale)}`,
    sale.sucursal_nombre ? `Sucursal: ${sale.sucursal_nombre}` : '',
    '',
    ...items.map(i => `• ${i.nombre_producto || i.titulo} — ${i.cantidad} x ${money(i.precio_unit)} = ${money(i.subtotal)}`),
    '',
    `Subtotal: ${money(subtotal)}`,
    descMonto > 0 ? `Descuento${pct ? ` ${pct}%` : ''}: -${money(descMonto)}` : '',
    `*Total: ${money(sale.total)}*`,
    `Pago: ${sale.metodo_pago}`,
    sale.monto_recibido != null ? `Recibido: ${money(sale.monto_recibido)} · Vuelto: ${money(sale.vuelto)}` : '',
    '',
    '_Ticket interno, no válido como factura._',
    'Gracias por su compra 🛍️',
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i > 0)).join('\n')
}

/**
 * Normaliza un teléfono a formato internacional para wa.me (solo dígitos).
 * Argentina: 10 dígitos de área+número → 549XXXXXXXXXX. Acepta 0 y 15 locales.
 */
export function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '')
  if (!d) return null
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('0')) d = d.slice(1)
  if (/^\d{10}$/.test(d)) d = '549' + d                          // área + número
  else if (/^54\d{10}$/.test(d)) d = '549' + d.slice(2)           // 54 sin el 9 de celulares
  return /^\d{11,15}$/.test(d) ? d : null
}

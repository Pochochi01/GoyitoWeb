import { useEffect, useMemo, useRef, useState } from 'react'
import { ticketHtml, ticketText, normalizePhone, TICKET_CSS, money, esc } from './ticket.js'
import { FiPrinter, FiX, FiCheckCircle, FiList, FiShare2, FiAlertTriangle } from 'react-icons/fi'

const PAPER_KEY = 'pos_paper_mm'

const btn = 'flex items-center justify-center gap-2 min-h-[44px] rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50'

/**
 * POSReceipt — ticket de una venta ya registrada.
 * mode 'new': recién cobrada (muestra "VENTA REGISTRADA CORRECTAMENTE" y Nueva venta).
 * mode 'reprint': desde el historial (solo lectura, no crea ni modifica ventas).
 */
export default function POSReceipt({ sale, onClose, onNewSale, mode = 'new', onCancel, canceling = false }) {
  const [mm, setMm]           = useState(() => Number(localStorage.getItem(PAPER_KEY)) === 58 ? 58 : 80)
  const [detail, setDetail]   = useState(false)
  const [phone, setPhone]     = useState(sale.cliente_telefono || '')
  const [waState, setWaState] = useState(null)   // null | 'opened' | 'invalid' | 'blocked'
  const [printErr, setPrintErr] = useState(false)
  const frameRef = useRef(null)
  const html = useMemo(() => ticketHtml(sale, mm), [sale, mm])
  const isNew = mode === 'new'
  const anulada = sale.estado === 'Cancelada'

  useEffect(() => { localStorage.setItem(PAPER_KEY, String(mm)) }, [mm])
  // onClose llega como función nueva en cada render del padre (el POS se
  // re-renderiza cada segundo por el reloj): se lee por ref para no
  // re-suscribir el listener ni destruir el iframe de impresión.
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onCloseRef.current?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => () => frameRef.current?.remove(), [])     // solo al desmontar

  // Impresión en un iframe oculto: no abre ventanas (funciona en móviles y no
  // lo bloquea el bloqueador de pop-ups) y solo imprime el ticket.
  const handlePrint = () => {
    setPrintErr(false)
    try {
      frameRef.current?.remove()
      const f = document.createElement('iframe')
      f.setAttribute('aria-hidden', 'true')
      f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
      document.body.appendChild(f)
      frameRef.current = f
      const doc = f.contentWindow.document
      doc.open()
      doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>Venta #${esc(sale.id)}</title>
        <style>@page{size:${mm}mm auto;margin:3mm}html,body{margin:0;padding:0;background:#fff}${TICKET_CSS}</style>
        </head><body>${html}</body></html>`)
      doc.close()
      setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print() } catch { setPrintErr(true) } }, 60)
    } catch { setPrintErr(true) }
  }

  // WhatsApp: abre el chat con el mensaje listo. No hay confirmación de entrega
  // posible con wa.me, por eso nunca se marca como "enviado".
  const handleWhatsApp = () => {
    const num = normalizePhone(phone)
    if (!num) { setWaState('invalid'); return }
    const w = window.open(`https://wa.me/${num}?text=${encodeURIComponent(ticketText(sale))}`, '_blank', 'noopener')
    setWaState(w === null ? 'blocked' : 'opened')
  }
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const handleShare = async () => {
    try { await navigator.share({ title: `Venta #${sale.id}`, text: ticketText(sale) }) } catch { /* cancelado por el usuario */ }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/50 animate-[fadeIn_200ms_ease-out]"
      onClick={(e) => { if (e.target === e.currentTarget && !isNew) onClose?.() }}>
      <style>{TICKET_CSS}{'.dark .tk-paper .tk{color:#000}'}</style>
      <div role="dialog" aria-modal="true" aria-labelledby="receipt-title"
        className="bg-white dark:bg-gray-900 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[94dvh] flex flex-col animate-[sheetUp_280ms_cubic-bezier(0.32,0.72,0,1)] sm:animate-[popIn_200ms_ease-out]">

        {/* Encabezado */}
        <div className="flex items-start justify-between gap-2 p-4 border-b border-gray-100 dark:border-gray-700 shrink-0">
          {isNew ? (
            <div className="flex items-center gap-2 text-green-700 dark:text-green-400">
              <FiCheckCircle size={22} className="shrink-0"/>
              <div>
                <p id="receipt-title" className="font-bold text-sm leading-tight">VENTA REGISTRADA CORRECTAMENTE</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">Venta #{sale.id} · {money(sale.total)} · {sale.metodo_pago}</p>
              </div>
            </div>
          ) : (
            <div>
              <p id="receipt-title" className="font-bold text-sm text-gray-900 dark:text-white">Ticket venta #{sale.id}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">Reimpresión · no genera una venta nueva</p>
            </div>
          )}
          <button type="button" onClick={onClose} aria-label="Cerrar" className="-mr-2 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-gray-400 hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><FiX size={20}/></button>
        </div>

        <div className="overflow-y-auto overscroll-contain flex-1">
          {isNew && sale.vuelto != null && Number(sale.vuelto) > 0 && (
            <div className="mx-4 mt-4 rounded-xl bg-green-50 dark:bg-green-500/10 px-4 py-3 flex items-baseline justify-between">
              <span className="text-sm font-semibold text-green-800 dark:text-green-300">Vuelto a entregar</span>
              <span className="text-2xl font-bold tabular-nums text-green-800 dark:text-green-300">{money(sale.vuelto)}</span>
            </div>
          )}
          {anulada && (
            <p className="mx-4 mt-4 flex items-center gap-2 rounded-xl bg-red-50 dark:bg-red-500/10 px-3 py-2 text-sm font-semibold text-red-700 dark:text-red-300">
              <FiAlertTriangle/> Venta anulada · stock devuelto
            </p>
          )}

          {/* Formato de papel */}
          <div className="px-4 pt-4 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Papel</span>
            <div className="inline-flex rounded-lg bg-gray-100 dark:bg-gray-800 p-0.5" role="group" aria-label="Ancho del papel">
              {[58, 80].map(w => (
                <button key={w} type="button" onClick={() => setMm(w)} aria-pressed={mm === w}
                  className={`min-h-[36px] px-3 rounded-md text-xs font-semibold ${mm === w ? 'bg-white dark:bg-gray-600 shadow text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-300'}`}>
                  {w} mm
                </button>
              ))}
            </div>
          </div>

          {/* Vista previa del ticket (mismo HTML que se imprime) */}
          <div className="tk-paper m-4 rounded-lg bg-white p-3 ring-1 ring-gray-200 dark:ring-gray-700 overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }}/>

          {/* Detalle / trazabilidad */}
          {detail && (
            <div className="mx-4 mb-4 rounded-xl border border-gray-100 dark:border-gray-700 p-3 text-xs space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div><p className="text-gray-400">Estado</p><p className="font-semibold dark:text-white">{sale.estado}</p></div>
                <div><p className="text-gray-400">Canal</p><p className="font-semibold dark:text-white">{sale.canal || 'POS'}</p></div>
              </div>
              <div>
                <p className="text-gray-400 mb-1">Movimientos de stock</p>
                {sale.movimientos?.length ? (
                  <ul className="space-y-1">
                    {sale.movimientos.map(m => (
                      <li key={m.id} className="flex justify-between gap-2">
                        <span className="truncate dark:text-gray-200">{m.producto || `Producto #${m.producto_id}`}</span>
                        <span className={`shrink-0 font-semibold tabular-nums ${m.tipo === 'Salida' ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400'}`}>
                          {m.tipo === 'Salida' ? '−' : '+'}{m.cantidad} · {m.tipo}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-gray-500">Sin movimientos registrados para esta venta.</p>}
              </div>
            </div>
          )}

          {/* WhatsApp */}
          <div className="mx-4 mb-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">WhatsApp del cliente</span>
              <input type="tel" inputMode="tel" autoComplete="off" value={phone} data-pending-ignore
                onChange={e => { setPhone(e.target.value); setWaState(null) }}
                placeholder="Ej: 11 2345 6789 o +54 9 11 2345 6789"
                aria-invalid={waState === 'invalid' || undefined}
                className={`w-full min-h-[44px] rounded-xl border bg-white dark:bg-gray-800 px-3 text-base sm:text-sm text-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40 ${waState === 'invalid' ? 'border-red-400' : 'border-gray-200 dark:border-gray-700'}`}/>
            </label>
            <p className="mt-1 text-xs min-h-[1rem]" aria-live="polite">
              {waState === 'invalid' && <span className="text-red-600 dark:text-red-400">Número inválido. Incluí código de área (10 dígitos) o el formato internacional.</span>}
              {waState === 'blocked' && <span className="text-amber-600 dark:text-amber-400">El navegador bloqueó la ventana. Permití ventanas emergentes y reintentá.</span>}
              {waState === 'opened'  && <span className="text-gray-500 dark:text-gray-400">Se abrió WhatsApp con el ticket. Confirmá el envío allí; podés reintentar cuando quieras.</span>}
            </p>
          </div>
          {printErr && <p className="mx-4 mb-2 text-xs text-red-600 dark:text-red-400">No se pudo abrir la impresión en este dispositivo. Probá compartir el ticket.</p>}
        </div>

        {/* Acciones */}
        <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-2 border-t border-gray-100 dark:border-gray-700 shrink-0">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={handlePrint} className={`${btn} border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800`}>
              <FiPrinter size={15}/> Imprimir ticket
            </button>
            <button type="button" onClick={handleWhatsApp} className={`${btn} bg-green-600 hover:bg-green-700 text-white`}>
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.2-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.2-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.5-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3M12 21.8a9.9 9.9 0 0 1-5-1.4l-.4-.2-3.7 1 1-3.7-.2-.4A9.9 9.9 0 1 1 12 21.8M20.5 3.5A11.8 11.8 0 0 0 .2 11.9c0 2.1.5 4.1 1.6 5.9L0 24l6.4-1.7a11.9 11.9 0 0 0 5.7 1.4A11.9 11.9 0 0 0 20.5 3.5"/></svg>
              Enviar por WhatsApp
            </button>
            <button type="button" onClick={() => setDetail(d => !d)} aria-expanded={detail} className={`${btn} ${canShare ? '' : 'col-span-2'} border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800`}>
              <FiList size={15}/> {detail ? 'Ocultar detalle' : 'Ver detalle'}
            </button>
            {canShare && (
              <button type="button" onClick={handleShare} className={`${btn} border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800`}>
                <FiShare2 size={15}/> Compartir
              </button>
            )}
            {onCancel && !anulada && (
              <button type="button" onClick={onCancel} disabled={canceling} className={`${btn} col-span-2 border border-red-200 dark:border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10`}>
                {canceling ? 'Anulando…' : 'Anular venta y devolver stock'}
              </button>
            )}
          </div>
          {isNew && onNewSale && (
            <button type="button" onClick={onNewSale} className="w-full min-h-[52px] rounded-xl bg-primary hover:bg-red-600 text-white font-bold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
              Nueva venta
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

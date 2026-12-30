/**
 * pendingWork — ¿hay trabajo del usuario que una recarga podría perder?
 *
 * El proyecto no usa una librería de formularios común (cada módulo maneja
 * su estado con useState), así que la detección combina tres fuentes:
 *
 *  1. Automática (DOM): cualquier campo que el usuario editó y que sigue en
 *     pantalla, y cuyo formulario no se envió todavía. Cubre todos los
 *     formularios existentes sin tocarlos. Un campo editado deja de contar
 *     cuando se envía su <form> o cuando desaparece (modal cerrado, cambio
 *     de página). También cuenta un <input type="file"> con archivos.
 *  2. Peticiones de escritura en curso (POST/PUT/PATCH/DELETE) vía axios:
 *     guardados, subidas de imágenes, pagos.
 *  3. Explícita: usePendingWork(cond) para casos que el DOM no ve
 *     (p. ej. un editor con estado propio, una operación por pasos).
 *
 * Es conservadora a propósito: ante la duda, se considera que hay trabajo
 * y la app no se recarga sola.
 */
import { useEffect, useId } from 'react'

const explicit = new Map()          // id → motivo
const touched = new Set()           // elementos editados por el usuario
let inflightWrites = 0
const listeners = new Set()

const notify = () => listeners.forEach((fn) => fn())

const FIELD = 'input, textarea, select, [contenteditable="true"]'
// Campos que no representan trabajo del usuario
const IGNORED = (el) =>
  el.closest('[data-pending-ignore]') ||
  ['search', 'checkbox', 'radio', 'range', 'color', 'button', 'submit', 'reset'].includes(el.type) ||
  el.getAttribute('role') === 'searchbox' ||
  /buscar|search/i.test(el.getAttribute('placeholder') || '')

let installed = false
export function installPendingWorkTracking() {
  if (installed || typeof document === 'undefined') return
  installed = true
  const onEdit = (e) => {
    const el = e.target
    if (!(el instanceof Element) || !el.matches(FIELD) || IGNORED(el)) return
    if (!touched.has(el)) { touched.add(el); notify() }
  }
  document.addEventListener('input', onEdit, true)
  document.addEventListener('change', onEdit, true)
  // Al enviar un formulario sus campos dejan de estar "sin guardar"; si el
  // guardado sigue en curso lo cubre el contador de peticiones.
  document.addEventListener('submit', (e) => {
    for (const el of [...touched]) if (e.target.contains(el)) touched.delete(el)
    notify()
  }, true)
}

/** Lista de motivos actuales (vacía = se puede recargar sin perder nada). */
export function getPendingWork() {
  const reasons = [...explicit.values()]
  for (const el of [...touched]) if (!el.isConnected) touched.delete(el)
  if (touched.size) reasons.push('Hay campos editados sin guardar')
  const withFiles = [...document.querySelectorAll('input[type="file"]')].some((i) => i.files?.length)
  if (withFiles) reasons.push('Hay archivos seleccionados sin subir')
  if (inflightWrites > 0) reasons.push('Se está guardando información')
  return reasons
}

export const hasPendingWork = () => getPendingWork().length > 0

export function subscribePendingWork(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Marcar/desmarcar trabajo pendiente desde un componente. */
export function usePendingWork(active, reason = 'Hay cambios sin guardar') {
  const id = useId()
  useEffect(() => {
    if (!active) return
    explicit.set(id, reason)
    notify()
    return () => { explicit.delete(id); notify() }
  }, [active, reason, id])
}

/** Contador de escrituras en curso. Lo usan los interceptores de axios. */
const WRITE = /^(post|put|patch|delete)$/i
export function trackRequestStart(config) {
  if (WRITE.test(config?.method || '')) { config.__pendingWork = true; inflightWrites++; notify() }
  return config
}
export function trackRequestEnd(config) {
  if (config?.__pendingWork) { config.__pendingWork = false; inflightWrites = Math.max(0, inflightWrites - 1); notify() }
}

// Solo para pruebas
export const __resetPendingWork = () => { explicit.clear(); touched.clear(); inflightWrites = 0 }

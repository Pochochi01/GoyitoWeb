/**
 * useVersionCheck — detecta cuándo hay un frontend nuevo publicado.
 *
 * Compara la versión compilada en el bundle (__APP_VERSION__) con
 * /version.json del servidor (sin caché). Comprueba al abrir, al volver a la
 * pestaña, al recuperar conexión y cada N minutos con la pestaña visible.
 *
 * Seguridad de la recarga:
 *  - Nunca toca cookies, localStorage ni sessionStorage de la app; la
 *    recarga conserva sesión (JWT + cookie httpOnly), carrito y preferencias.
 *  - Solo se recarga sola si la pestaña está oculta y no hay trabajo
 *    pendiente (ver pendingWork.js). Si no, avisa y espera al usuario.
 *  - Anti-bucle: como máximo UNA recarga automática por versión destino; si
 *    después de recargar sigue cargada la versión vieja, deja de intentarlo.
 *  - Errores de red o respuestas inválidas se ignoran: nunca generan un
 *    aviso falso.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { hasPendingWork } from './pendingWork.js'

/* global __APP_VERSION__ */
export const CURRENT_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'

const MINUTES = Number(import.meta.env.VITE_VERSION_CHECK_MINUTES) || 5
const INTERVAL_MS = Math.max(1, MINUTES) * 60_000
const MIN_GAP_MS = 30_000               // no consultar más seguido que esto
const SNOOZE_MS = 30 * 60_000           // "Más tarde"
const GUARD_KEY = 'app_update_attempt'  // sessionStorage, solo de este módulo
const BUST_PARAM = '_v'

const readGuard = () => { try { return JSON.parse(sessionStorage.getItem(GUARD_KEY)) } catch { return null } }
const writeGuard = (g) => { try { sessionStorage.setItem(GUARD_KEY, JSON.stringify(g)) } catch { /* modo privado */ } }
const clearGuard = () => { try { sessionStorage.removeItem(GUARD_KEY) } catch { /* noop */ } }

// Quita el parámetro anti-caché de la URL tras recargar (sin recargar otra vez)
function stripBustParam() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(BUST_PARAM)) return
  url.searchParams.delete(BUST_PARAM)
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

/** Recarga a la misma ruta. El parámetro evita que un index.html viejo en caché se reutilice. */
export function reloadToVersion(target) {
  writeGuard({ from: CURRENT_VERSION, to: target, at: Date.now() })
  const url = new URL(window.location.href)
  url.searchParams.set(BUST_PARAM, String(target || Date.now()).slice(0, 40))
  window.location.replace(url.toString())
}

export async function fetchServerVersion(signal) {
  const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store', signal, headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  // Un fallback SPA devolvería index.html con 200: no es una versión válida
  const data = await res.json()
  const v = data && typeof data.version === 'string' ? data.version.trim() : ''
  if (!v || v.length > 100) throw new Error('version.json inválido')
  return v
}

export function useVersionCheck({ enabled = import.meta.env.PROD } = {}) {
  const [serverVersion, setServerVersion] = useState(null)
  const [snoozedUntil, setSnoozedUntil] = useState(0)
  const [stuck, setStuck] = useState(false)
  const lastCheck = useRef(0)
  const inflight = useRef(false)

  const available = !!serverVersion && serverVersion !== CURRENT_VERSION

  const check = useCallback(async (force = false) => {
    if (!enabled || inflight.current || !navigator.onLine) return
    if (!force && Date.now() - lastCheck.current < MIN_GAP_MS) return
    inflight.current = true
    lastCheck.current = Date.now()
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 10_000)
    try {
      const v = await fetchServerVersion(ctrl.signal)
      if (v === CURRENT_VERSION) { clearGuard(); setStuck(false) }
      else {
        // ¿Ya recargamos hacia esta versión y seguimos en la vieja? → no insistir
        const g = readGuard()
        if (g && g.to === v && g.from === CURRENT_VERSION) {
          setStuck((prev) => {
            if (!prev) console.warn('[version] Tras recargar sigue cargada la versión anterior; no se reintentará automáticamente.')
            return true
          })
        }
      }
      // "Más tarde" vence a los 30 min, o antes si se publica otra versión
      setServerVersion((prev) => { if (prev && prev !== v) setSnoozedUntil(0); return v })
      setSnoozedUntil((s) => (s && Date.now() >= s ? 0 : s))
    } catch {
      // Red caída, timeout o respuesta inválida: no hacemos nada
    } finally {
      clearTimeout(t)
      inflight.current = false
    }
  }, [enabled])

  // Comprobaciones: inicio, foco, conexión, periódica
  useEffect(() => {
    if (!enabled) return
    stripBustParam()
    const first = setTimeout(() => check(true), 2_000)
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    const onOnline = () => check(true)
    const iv = setInterval(() => { if (document.visibilityState === 'visible') check(true) }, INTERVAL_MS)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      clearTimeout(first); clearInterval(iv)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }, [enabled, check])

  // Actualización automática solo si es seguro: pestaña oculta y sin trabajo
  useEffect(() => {
    if (!enabled || !available || stuck) return
    const tryAuto = () => {
      if (document.visibilityState === 'hidden' && !hasPendingWork()) reloadToVersion(serverVersion)
    }
    tryAuto()
    document.addEventListener('visibilitychange', tryAuto)
    return () => document.removeEventListener('visibilitychange', tryAuto)
  }, [enabled, available, stuck, serverVersion])

  // Chunk viejo que ya no existe en el servidor (despliegue durante la sesión)
  useEffect(() => {
    if (!enabled) return
    const onPreloadError = (e) => {
      const g = readGuard()
      if (g && g.from === CURRENT_VERSION && Date.now() - g.at < 60_000) return // ya se intentó
      if (hasPendingWork()) return // el aviso permitirá actualizar al terminar
      e.preventDefault()
      reloadToVersion(serverVersion || 'chunk')
    }
    window.addEventListener('vite:preloadError', onPreloadError)
    return () => window.removeEventListener('vite:preloadError', onPreloadError)
  }, [enabled, serverVersion])

  const snooze = useCallback(() => setSnoozedUntil(Date.now() + SNOOZE_MS), [])
  const update = useCallback(() => reloadToVersion(serverVersion), [serverVersion])

  return {
    currentVersion: CURRENT_VERSION,
    serverVersion,
    available,
    stuck,
    showPrompt: available && snoozedUntil === 0,
    snooze,
    update,
    check,
  }
}

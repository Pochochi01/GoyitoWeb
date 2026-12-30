/**
 * DesignContext — contenido editable del sitio.
 *
 *  - hero: CENTRALIZADO en el backend (tabla site_settings, clave
 *    hero_slides). Es la única fuente de verdad; localStorage solo guarda
 *    una copia de la última respuesta del servidor para pintar al instante
 *    mientras llega la vigente (nunca se envía al servidor).
 *    Antes el Hero vivía solo en localStorage del navegador del admin, por eso
 *    Chrome, Edge y cada dispositivo mostraban contenidos distintos.
 *  - category.header, services, whatsapp: siguen en localStorage
 *    ('goyito_design'), sin cambios.
 *
 * Estructura del estado:
 *  {
 *    hero:     { slides: Slide[] }          -- máx. 5 slides
 *    category: { header: Header, cards: Card[] }
 *    services: Service[]
 *  }
 *
 * Para extender en el futuro:
 *  1. Agregar un campo nuevo al DEFAULT_DESIGN
 *  2. Crear un helper `updateMiSeccion` similar a los existentes
 *  3. El contexto guarda automáticamente en localStorage
 */
import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react'
import settingsService from '../api/services/settingsService.js'

const STORAGE_KEY = 'goyito_design'
// Copia de la última respuesta del servidor (solo lectura rápida, no es fuente)
const HERO_CACHE_KEY = 'goyito_hero_cache'

// ─── Datos por defecto ───────────────────────────────────────
export const DEFAULT_DESIGN = {
  whatsapp: {
    numero:  '',
    mensaje: 'Hola! Me comunico desde la tienda online de Goyito\'s Digital.',
  },

  hero: {
    // Cada slide: { id, title, subtitle, bg, imageUrl (base64 o null) }
    // imageUrl = null → el componente Hero.jsx usa la imagen de asset por defecto
    slides: [
      { id: 1, title: 'Inalambricos',   subtitle: 'Solo lo Mejor', bg: 'Auriculares',    imageUrl: null },
      { id: 2, title: 'Distintas Marcas', subtitle: 'Solo lo Mejor', bg: 'Notebooks',    imageUrl: null },
      { id: 3, title: 'Inalambricos',   subtitle: 'Solo lo Mejor', bg: 'Virtual',        imageUrl: null },
    ],
  },

  category: {
    // El header se sigue editando desde el módulo "Diseño" del admin.
    header: {
      tag:   'Nuestra Selección de Productos para ti',
      title: 'Productos',
      desc:  'Los productos más adquiridos para usar en casa o al aire libre.',
    },
    // Las tarjetas de categorías ahora se gestionan desde el módulo
    // "Categorías" del admin (CRUD contra la API). Este array queda
    // vacío y se mantiene únicamente por compatibilidad con el editor.
    cards: [],
  },

  // Cada service: { id, icon, title, description }
  // icon = nombre de string del componente (ej. 'FaCarSide')
  services: [
    { id: 1, icon: 'FaCarSide',       title: 'Envíos Gratis',   description: 'Para todo tipo de pedidos en nuestra ciudad' },
    { id: 2, icon: 'FaCheckCircle',   title: 'Compra Segura',   description: 'Devolución del producto hasta 30 días' },
    { id: 3, icon: 'FaWallet',        title: 'Pagos Seguros',   description: 'Todos los métodos de pagos asegurados' },
    { id: 4, icon: 'FaHeadphonesAlt', title: 'Soporte Online',  description: 'Ayuda Online 24/7' },
  ],
}

const DesignContext = createContext(null)

const readHeroCache = () => {
  try {
    const c = JSON.parse(localStorage.getItem(HERO_CACHE_KEY))
    return c && Array.isArray(c.hero?.slides) && c.hero.slides.length ? c : null
  } catch { return null }
}
const writeHeroCache = (hero, updatedAt) => {
  try { localStorage.setItem(HERO_CACHE_KEY, JSON.stringify({ hero, updatedAt })) } catch { /* cuota: no es crítico */ }
}

/**
 * Hero que un admin guardó en ESTE navegador con la versión anterior
 * (goyito_design.hero). No se borra ni se publica solo: el editor ofrece
 * cargarlo para revisarlo y guardarlo explícitamente.
 */
const readLegacyHero = () => {
  try {
    const slides = JSON.parse(localStorage.getItem(STORAGE_KEY))?.hero?.slides
    return Array.isArray(slides) && slides.length ? slides : null
  } catch { return null }
}

/** slides del servidor (string JSON) → array válido o null */
const parseServerSlides = (raw) => {
  if (!raw) return null
  try { const v = JSON.parse(raw); return Array.isArray(v) && v.length ? v : null } catch { return null }
}

const dataUrlToBlob = async (dataUrl) => (await fetch(dataUrl)).blob()

const apiError = (e, fallback) => e?.response?.data?.message || (e?.response ? fallback : 'Sin conexión con el servidor. Intentá de nuevo.')

const load = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_DESIGN, hero: readHeroCache()?.hero ?? DEFAULT_DESIGN.hero }
    // Merge con defaults para no perder campos nuevos
    const saved = JSON.parse(raw)
    return {
      whatsapp: { ...DEFAULT_DESIGN.whatsapp, ...(saved.whatsapp ?? {}) },
      hero:     readHeroCache()?.hero ?? DEFAULT_DESIGN.hero,
      category: { ...DEFAULT_DESIGN.category, ...saved.category },
      services: saved.services ?? DEFAULT_DESIGN.services,
    }
  } catch {
    return DEFAULT_DESIGN
  }
}

export const DesignProvider = ({ children }) => {
  const [design, setDesign] = useState(load)
  const designRef = useRef(design)
  designRef.current = design

  // ── Estado del Hero en el servidor ──────────────────────────
  // status: 'loading' | 'ready' | 'error'. updatedAt: marca de la versión
  // vigente (para detectar ediciones concurrentes al guardar).
  const [heroMeta, setHeroMeta] = useState(() => ({ status: 'loading', updatedAt: readHeroCache()?.updatedAt ?? null, fromCache: !!readHeroCache() }))
  const reqSeq = useRef(0)          // descarta respuestas viejas (carreras)

  const applyServerHero = useCallback((raw, updatedAt) => {
    const slides = parseServerSlides(raw)
    const hero = slides ? { slides } : DEFAULT_DESIGN.hero   // sin registro → por defecto
    setDesign(prev => ({ ...prev, hero }))
    designRef.current = { ...designRef.current, hero }
    if (slides) writeHeroCache(hero, updatedAt ?? null)
    else { try { localStorage.removeItem(HERO_CACHE_KEY) } catch { /* noop */ } }
    setHeroMeta({ status: 'ready', updatedAt: updatedAt ?? null, fromCache: false })
  }, [])

  const refreshHero = useCallback(async () => {
    const seq = ++reqSeq.current
    try {
      const data = await settingsService.getAll()
      if (seq !== reqSeq.current) return      // llegó otra más nueva o se guardó mientras tanto
      applyServerHero(data?.hero_slides, data?.hero_slides_updated_at)
    } catch {
      if (seq !== reqSeq.current) return
      // Se mantiene lo que se está mostrando (copia o por defecto); nunca se
      // reemplaza por datos locales del editor.
      setHeroMeta(m => ({ ...m, status: m.status === 'ready' ? 'ready' : 'error' }))
    }
  }, [applyServerHero])

  // Al cargar y al volver a la pestaña (respuesta 304 si no cambió)
  useEffect(() => {
    refreshHero()
    const onVisible = () => { if (document.visibilityState === 'visible') refreshHero() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refreshHero])

  /**
   * Persiste el diseño. Antes recibía un updater `(prev) => …` y hacía
   * JSON.stringify(función) → guardaba "undefined": nada sobrevivía al recargar.
   * Devuelve { ok, error } para que la UI no muestre "¡Guardado!" en falso
   * (p. ej. cuando las imágenes base64 superan la cuota de localStorage).
   */
  const save = useCallback((updater) => {
    const next = typeof updater === 'function' ? updater(designRef.current) : updater
    try {
      // El hero ya no se persiste aquí. Se conserva intacto el hero heredado
      // que hubiera en este navegador (no se borra información).
      const rest = { ...next }
      delete rest.hero
      const legacy = readLegacyHero()
      localStorage.setItem(STORAGE_KEY, JSON.stringify(legacy ? { ...rest, hero: { slides: legacy } } : rest))
    } catch (e) {
      const quota = e?.name === 'QuotaExceededError' || e?.code === 22
      return {
        ok: false,
        error: quota
          ? 'No hay espacio suficiente: las imágenes son muy pesadas. Usá imágenes más livianas.'
          : 'No se pudo guardar el diseño',
      }
    }
    designRef.current = next
    setDesign(next)
    return { ok: true }
  }, [])

  // ── Hero ────────────────────────────────────────────────────
  /**
   * Guarda el Hero en el servidor. Las imágenes nuevas (data: URL elegidas en
   * el editor) se suben primero como archivos y se reemplazan por su ruta.
   * Solo actualiza la vista cuando el backend confirma. Devuelve { ok, error, conflict }.
   */
  const updateHero = useCallback(async (heroData, { expectedUpdatedAt } = {}) => {
    try {
      const slides = await Promise.all((heroData?.slides || []).map(async (s, i) => {
        if (typeof s.imageUrl === 'string' && s.imageUrl.startsWith('data:')) {
          const blob = await dataUrlToBlob(s.imageUrl)
          const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg')
          return { ...s, imageUrl: await settingsService.uploadImage(blob, `hero-${i + 1}.${ext}`) }
        }
        return s
      }))
      const payload = { hero_slides: slides }
      if (expectedUpdatedAt) payload.expected_updated_at = expectedUpdatedAt
      const res = await settingsService.update(payload)
      ++reqSeq.current   // invalida cualquier GET en vuelo anterior al guardado
      applyServerHero(res?.settings?.hero_slides ?? JSON.stringify(slides), res?.settings?.hero_slides_updated_at)
      return { ok: true }
    } catch (e) {
      return { ok: false, conflict: e?.response?.status === 409, error: apiError(e, 'No se pudo guardar el Hero') }
    }
  }, [applyServerHero])

  // ── Category ────────────────────────────────────────────────
  const updateCategory = useCallback((categoryData) => {
    return save(prev => ({ ...prev, category: categoryData }))
  }, [save])

  // ── Services ────────────────────────────────────────────────
  const updateServices = useCallback((servicesArray) => {
    return save(prev => ({ ...prev, services: servicesArray }))
  }, [save])

  // ── WhatsApp ─────────────────────────────────────────────────
  const updateWhatsapp = useCallback((whatsappData) => {
    return save(prev => ({ ...prev, whatsapp: { ...prev.whatsapp, ...whatsappData } }))
  }, [save])

  /** Restablecer todo al estado por defecto */
  const resetDesign = useCallback(() => {
    // Restablece las secciones locales. El Hero es del servidor: no se toca.
    localStorage.removeItem(STORAGE_KEY)
    setDesign(prev => ({ ...DEFAULT_DESIGN, hero: prev.hero }))
  }, [])

  return (
    <DesignContext.Provider value={{ design, heroMeta, refreshHero, readLegacyHero, updateHero, updateCategory, updateServices, updateWhatsapp, resetDesign }}>
      {children}
    </DesignContext.Provider>
  )
}

export const useDesign = () => useContext(DesignContext)

/**
 * HeroSlide — presentación de un slide del Hero.
 *
 * Lo usan el Hero público (Hero.jsx) y la vista previa de Dashboard > Diseño,
 * así ambos aplican exactamente las mismas reglas.
 *
 * Responsive por CONTENEDOR, no por viewport: la tipografía (unidades cqi) y
 * el paso de 1 a 2 columnas (@container) dependen del ancho real donde se
 * dibuja el slide. Por eso la vista previa del panel se ve igual que el Hero
 * a ese mismo ancho.
 *
 * Los textos y la imagen los carga el administrador: nada depende de las
 * imágenes por defecto ni de textos de un largo concreto.
 */
import React, { useState, useRef, useLayoutEffect } from 'react'
import headphone from '../../assets/Hero/headphone.png'
import macbook   from '../../assets/Hero/macbook.png'
import vr        from '../../assets/Hero/vr.png'
import Button    from '../Shared/button.jsx'
import { TiltCard } from '../Motion/motion.jsx'
import { imgFallback } from '../Shared/ProductImage.jsx'
import { DEFAULT_DESIGN } from '../../context/DesignContext.jsx'
import { resolveSettingsImage } from '../../api/services/settingsService.js'

// Imágenes de asset por defecto, indexadas por posición del slide
export const DEFAULT_IMAGES = [headphone, macbook, vr]

export const defaultImageFor = (index) => DEFAULT_IMAGES[index % DEFAULT_IMAGES.length]

const text = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim())

/**
 * Valida y normaliza los slides que llegan de DesignContext (localStorage).
 * Tolera datos viejos o dañados: no es array, items nulos, campos faltantes,
 * ids repetidos. Si no queda ningún slide válido, usa los slides por defecto.
 * No modifica lo guardado: solo cómo se presenta.
 */
export function normalizeSlides(raw) {
  const list = Array.isArray(raw) ? raw : []
  const seen = new Set()
  const slides = list
    .filter((s) => s && typeof s === 'object')
    .map((s, i) => {
      let id = s.id ?? `slide-${i}`
      if (seen.has(id)) id = `${id}-${i}`
      seen.add(id)
      const img = typeof s.imageUrl === 'string' && s.imageUrl.trim() ? s.imageUrl.trim() : null
      return { id, title: text(s.title), subtitle: text(s.subtitle), bg: text(s.bg), imageUrl: img }
    })
  return slides.length ? slides : DEFAULT_DESIGN.hero.slides
}

// ─── Imagen del slide ─────────────────────────────────────────
// - Proporción original siempre (object-contain); nada de forzar cuadrado.
// - La caja tiene altura fluida fija por ancho de contenedor: todos los
//   slides miden lo mismo, sin saltos al cambiar ni al cargar.
// - Imágenes chicas no se agrandan (w-auto/h-auto con topes max-*).
// - Error → imagen por defecto de la posición → imagen genérica.
function HeroImage({ src, fallback, alt, priority, interactive }) {
  const [failed, setFailed] = useState(false)
  const [loadedSrc, setLoadedSrc] = useState(null)
  const ref = useRef(null)
  const current = failed || !src ? fallback : src
  const loaded = loadedSrc === current

  // Ya completa desde caché antes de que React enganche onLoad
  useLayoutEffect(() => {
    const img = ref.current
    if (img?.complete && img.naturalWidth > 0) setLoadedSrc(current)
  }, [current])

  const img = (
    <img
      ref={ref}
      key={current}
      src={current}
      alt={alt}
      draggable={false}
      // El primer slide se ve de entrada: carga prioritaria, sin lazy.
      loading={priority ? 'eager' : 'lazy'}
      fetchpriority={priority ? 'high' : 'auto'}
      decoding="async"
      onLoad={() => setLoadedSrc(current)}
      onError={(e) => { if (current !== fallback) setFailed(true); else imgFallback(e) }}
      className={`block w-auto h-auto max-w-full max-h-full object-contain select-none
        drop-shadow-[-12px_18px_24px_rgba(0,0,0,.35)]
        transition-opacity duration-500 ${loaded ? 'opacity-100' : 'opacity-0'}`}
    />
  )

  return (
    <div className="relative w-full h-[clamp(180px,48cqi,460px)] flex items-center justify-center">
      {!loaded && (
        <div aria-hidden="true" className="absolute inset-[12%] rounded-full bg-white/30 dark:bg-white/5 animate-pulse"/>
      )}
      {interactive ? (
        // El tilt sólo actúa con mouse (TiltCard lo desactiva en táctil y
        // con prefers-reduced-motion). Ocupa la caja para no alterar el layout.
        <TiltCard max={12} lift={40} glare={false} className="w-full h-full">
          <div className="w-full h-full flex items-center justify-center">{img}</div>
        </TiltCard>
      ) : img}
    </div>
  )
}

// ─── Slide ────────────────────────────────────────────────────
export default function HeroSlide({ slide, index = 0, onCta, priority = false, interactive = true, ctaTabbable = true }) {
  const { title, subtitle, bg, imageUrl } = slide
  const alt = title || subtitle || bg || `Slide ${index + 1}`

  return (
    <div className="[container-type:inline-size] w-full">
      <div className="grid grid-cols-1 items-center gap-4 [@container(min-width:600px)]:grid-cols-2 [@container(min-width:600px)]:gap-8">
        {/* Texto */}
        <div className="relative z-10 min-w-0 order-2 flex flex-col items-center gap-3 text-center
          [@container(min-width:600px)]:order-1 [@container(min-width:600px)]:items-start [@container(min-width:600px)]:text-left
          [@container(min-width:600px)]:pl-3">
          {subtitle && (
            <p className="font-bold leading-snug text-[clamp(0.95rem,2.2cqi,1.6rem)] [overflow-wrap:anywhere]">
              {subtitle}
            </p>
          )}
          {title && (
            // h2: la página no debe tener varios h1 (había 3 por slide)
            <h2 lang="es" className="font-bold leading-[1.05] tracking-tight hyphens-auto [overflow-wrap:anywhere]
              text-[clamp(1.75rem,6.5cqi,4.5rem)] max-w-full">
              {title}
            </h2>
          )}
          {bg && (
            // Decorativo: fuera del árbol accesible y acotado a 2 líneas para
            // que un texto largo nunca empuje ni tape el contenido.
            <p aria-hidden="true" className="uppercase font-bold leading-[0.9] text-white dark:text-white/5
              text-[clamp(2rem,10cqi,7.8rem)] line-clamp-2 max-w-full [overflow-wrap:anywhere] select-none">
              {bg}
            </p>
          )}
          <div className="pt-1">
            <Button text="Comprar Ahora" bgColor="bg-primary" textColor="text-white"
              handler={onCta} tabIndex={ctaTabbable ? 0 : -1}/>
          </div>
        </div>

        {/* Imagen */}
        <div className="min-w-0 order-1 [@container(min-width:600px)]:order-2">
          <HeroImage src={resolveSettingsImage(imageUrl)} fallback={defaultImageFor(index)} alt={alt}
            priority={priority} interactive={interactive}/>
        </div>
      </div>
    </div>
  )
}

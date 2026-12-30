import React, { useState, useRef, useLayoutEffect } from 'react'
import placeholder from '../../assets/placeholder-product.svg'

export const PRODUCT_PLACEHOLDER = placeholder

/** onError para <img> sueltos: reemplaza una sola vez por la imagen predeterminada */
export const imgFallback = (e) => {
  const img = e.currentTarget
  if (img.dataset.fallback) return
  img.dataset.fallback = '1'
  img.src = placeholder
}

/**
 * Imagen de producto con proporción fija.
 *
 * - El contenedor fija el aspect-ratio → la grilla nunca se desalinea.
 * - La foto se muestra completa (object-contain) sobre una versión desenfocada
 *   de sí misma: no se recorta el producto y no quedan franjas vacías.
 * - SIEMPRE muestra algo: si no hay URL o la imagen falla (404, red, archivo
 *   borrado en el servidor) usa la imagen predeterminada.
 * - El estado de carga se guarda por URL: una imagen que ya está en caché
 *   (onLoad disparado antes del efecto, o `complete` al montar) nunca queda
 *   oculta.
 */
export default function ProductImage({
  src,
  alt = '',
  ratio = 'aspect-square',
  className = '',
  imgClassName = '',
  eager = false,
  // 'blur': foto completa sobre una copia desenfocada (tienda).
  // 'tile': foto completa con margen interno sobre un fondo neutro claro,
  //         pensado para PNG transparentes y fotos con fondo blanco (home).
  variant = 'blur',
  children,
}) {
  const tile = variant === 'tile'
  const [failedSrc, setFailedSrc] = useState(null)
  const [loadedSrc, setLoadedSrc] = useState(null)
  const [natural, setNatural] = useState(null)   // { src, w, h }
  const imgRef = useRef(null)

  const usingFallback = !src || failedSrc === src
  const finalSrc = usingFallback ? placeholder : src
  const loaded = usingFallback || loadedSrc === src

  const markLoaded = (img) => {
    setLoadedSrc(src)
    setNatural({ src, w: img.naturalWidth, h: img.naturalHeight })
  }

  // Imagen ya completa desde caché antes de que React enganche onLoad
  useLayoutEffect(() => {
    const img = imgRef.current
    if (!img || usingFallback || !img.complete) return
    if (img.naturalWidth > 0) markLoaded(img)
    else setFailedSrc(src)
  }, [src, usingFallback]) // eslint-disable-line react-hooks/exhaustive-deps

  // En 'tile' una foto chica no se agranda por encima de su resolución real
  // (se vería pixelada): queda centrada a su tamaño natural.
  const tileLimit = tile && !usingFallback && natural?.src === src
    ? { maxWidth: natural.w, maxHeight: natural.h }
    : undefined

  return (
    <div className={`relative overflow-hidden ${ratio} ${className}
      ${tile
        // Fondo claro también en modo oscuro: un producto oscuro con fondo
        // transparente no desaparece sobre la card oscura.
        ? 'bg-gradient-to-b from-gray-50 to-gray-100 dark:from-gray-200 dark:to-gray-300'
        : 'bg-gray-100 dark:bg-gray-700/60'}`}>
      {!usingFallback && !tile && (
        <img
          src={finalSrc}
          alt=""
          aria-hidden="true"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          className={`absolute inset-0 w-full h-full object-cover scale-110 blur-xl saturate-150
                      transition-opacity duration-500 ${loaded ? 'opacity-40 dark:opacity-30' : 'opacity-0'}`}
        />
      )}
      <img
        ref={imgRef}
        key={finalSrc}
        src={finalSrc}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={(e) => { if (!usingFallback) markLoaded(e.currentTarget) }}
        onError={() => { if (!usingFallback) setFailedSrc(src) }}
        style={tileLimit}
        className={`${tile && !usingFallback
                      // inset: el producto no toca los bordes sea cual sea su proporción.
                      // m-auto: centra la imagen cuando queda limitada a su tamaño natural.
                      // multiply: el fondo blanco de un JPG se funde con el gris;
                      // la transparencia de un PNG queda intacta.
                      ? 'absolute inset-[8%] w-[84%] h-[84%] m-auto max-w-full max-h-full mix-blend-multiply'
                      : 'relative w-full h-full'}
                    ${usingFallback ? 'object-cover' : 'object-contain'} object-center
                    transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]
                    ${loaded ? 'opacity-100 scale-100' : 'opacity-0 scale-[0.98]'} ${imgClassName}`}
      />
      {!loaded && <div className="absolute inset-0 animate-pulse bg-gray-200/60 dark:bg-gray-600/40 pointer-events-none"/>}
      {children}
    </div>
  )
}

/**
 * Category.jsx — Sección de categorías
 *
 * Lee las categorías activas desde la API (`/categories`). El header
 * (tag/title/desc) sigue siendo configurable desde DesignContext.
 *
 * Estructura de la grilla:
 *  Desktop (lg, 4 columnas):  [1] [1] [2 ancha]  /  [2 ancha] [1] [1]
 *  Tablet  (sm, 2 columnas):  [1] [1] / [ancha] / [ancha] / [1] [1]
 *  Mobile  (1 columna):       todas a ancho completo
 *
 * Si hay menos de 6 categorías activas, los slots vacíos muestran un placeholder.
 * Si hay más, solo se muestran las primeras 6 (ordenadas por `orden`).
 *
 * El botón "Ver" navega a /tienda?categoria=<nombre> y la tienda
 * aplica ese filtro automáticamente.
 *
 * Diseño de la card: dos zonas que nunca se superponen.
 *  - Zona de texto: siempre sobre el tramo del gradiente con contraste AA
 *    verificado para su color de texto. La imagen no pasa por detrás del
 *    texto, así que su color no afecta la legibilidad.
 *  - Zona de imagen: una caja flexible con padding; la imagen la llena con
 *    object-contain. Cualquier imagen (cuadrada, horizontal, vertical, PNG
 *    transparente, JPG, WebP) se adapta sola, sin tamaños por imagen.
 */
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import earphone    from '../../assets/Category/earphone.png'
import watch       from '../../assets/Category/watch.png'
import speaker     from '../../assets/Category/speaker.png'
import gaming      from '../../assets/Category/gaming.png'
import macbook     from '../../assets/Category/macbook.png'
import smartwatch2 from '../../assets/Category/smartwatch2.png'
import { useDesign } from '../../context/DesignContext.jsx'
import categoryService from '../../api/services/categoryService'
import { TiltCard, Reveal } from '../Motion/motion.jsx'
import { imgFallback } from '../Shared/ProductImage.jsx'

// Imágenes de fallback por índice (cuando la categoría no tiene imagen propia)
const DEFAULT_IMGS = [earphone, watch, speaker, gaming, macbook, smartwatch2]

// ─── Identidad visual por posición ────────────────────────────
// Solo color: gradiente, tono del texto y botón. Nada de tamaños ni
// posiciones de imagen (eso lo resuelve el layout, igual para todas).
//
// `tone` decide el color del texto:
//   'dark'  → fondo oscuro, texto blanco
//   'light' → fondo claro, texto gray-900
// Contraste WCAG AA (≥ 4.5:1) verificado en el tramo del gradiente donde va
// el texto. Rojo y azul van del tono oscuro (texto) al color de marca (imagen).
const CARD_STYLES = [
  { gradient: 'from-gray-900 via-gray-800 to-gray-700',       tone: 'dark',  button: 'bg-primary text-white hover:bg-red-600' },
  { gradient: 'from-amber-400 via-brandYellow to-brandYellow', tone: 'light', button: 'bg-gray-900 text-white hover:bg-gray-800' },
  { gradient: 'from-red-700 via-red-600 to-primary',          tone: 'dark',  button: 'bg-white text-red-700 hover:bg-red-50' },
  { gradient: 'from-gray-300 via-gray-200 to-gray-100',       tone: 'light', button: 'bg-gray-900 text-white hover:bg-gray-800' },
  { gradient: 'from-green-500 via-brandGreen to-brandGreen',  tone: 'light', button: 'bg-gray-900 text-white hover:bg-gray-800' },
  { gradient: 'from-blue-700 via-blue-600 to-brandBlue',      tone: 'dark',  button: 'bg-white text-blue-700 hover:bg-blue-50' },
]

const TONE_TEXT = {
  dark:  { main: 'text-white',    soft: 'text-white/85' },
  light: { main: 'text-gray-900', soft: 'text-gray-800' },
}

// Composición de la grilla: posición → ancho. Fila 1: 1+1+2, fila 2: 2+1+1.
const SLOTS = [
  { span: 1, delay: 0.00 }, { span: 1, delay: 0.08 }, { span: 2, delay: 0.16 },
  { span: 2, delay: 0.00 }, { span: 1, delay: 0.08 }, { span: 1, delay: 0.16 },
]

// ─── Distribución por tipo de card ────────────────────────────
// Ancha:  texto | imagen. Mitad y mitad en mobile; 2fr | 3fr desde sm, donde
//         ocupa toda la fila (tablet) o dos columnas (desktop).
// Normal: en mobile la card es ancha → texto | imagen lado a lado.
//         Desde sm es una columna angosta → imagen arriba, texto abajo
//         (lado a lado, el texto quedaba en ~90px y los nombres se cortaban).
// El gradiente sigue la misma dirección: su tramo oscuro queda bajo el texto.
const LAYOUT = {
  wide:   { grid: 'grid-cols-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
            dir:  'bg-gradient-to-r',
            text: 'p-4 sm:p-5 lg:p-6',
            img:  'p-3 sm:p-4 lg:p-5' },
  narrow: { grid: 'grid-cols-2 sm:grid-cols-1 sm:grid-rows-[minmax(0,1fr)_auto]',
            dir:  'bg-gradient-to-r sm:bg-gradient-to-t',
            text: 'p-4 sm:p-5 sm:pt-0',
            img:  'p-3 sm:px-5 sm:pt-5 sm:pb-2 sm:order-first' },
}

const SPAN_CLS   = 'sm:col-span-2'                       // ancha: toda la fila en tablet, 2 de 4 en desktop
const HEIGHT_CLS = 'h-[232px] sm:h-[300px] lg:h-[340px]'

// Tamaño del nombre según el ancho de la card y el largo del texto.
// Regla general (no por categoría): nombres largos bajan un escalón para
// entrar en 2 líneas sin cortarse. En lg las angostas son columnas estrechas.
const nameSize = (nombre, wide) => {
  const long = nombre.length > 16
  if (wide) return long ? 'text-lg sm:text-2xl lg:text-xl xl:text-2xl' : 'text-2xl sm:text-3xl xl:text-4xl'
  return long ? 'text-lg xl:text-xl' : 'text-xl sm:text-2xl lg:text-xl xl:text-2xl'
}
const RADIUS_CLS = 'rounded-2xl sm:rounded-3xl'

// ─── Imagen de la categoría ───────────────────────────────────
function CategoryImage({ src, fallback, alt, tone }) {
  // Si la imagen del admin falla, se usa la imagen por defecto de la posición;
  // si esa también fallara, imgFallback pone la imagen genérica de producto.
  const [current, setCurrent] = useState(src)
  useEffect(() => { setCurrent(src) }, [src])

  return (
    <img
      src={current}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={(e) => {
        if (current !== fallback) setCurrent(fallback)
        else imgFallback(e)
      }}
      // Sin mix-blend: en cards de color teñiría el producto. La sombra da
      // volumen a los PNG transparentes sin alterar sus colores.
      className={`block w-full h-full object-contain object-center select-none
        transition-transform duration-500 ease-out-expo
        motion-safe:group-hover/cat:scale-105
        ${tone === 'light'
          ? 'drop-shadow-[0_10px_16px_rgba(0,0,0,0.18)]'
          : 'drop-shadow-[0_14px_22px_rgba(0,0,0,0.35)]'}`}
    />
  )
}

// ─── Card ─────────────────────────────────────────────────────
const CategoryCard = ({ category, style, defaultImg, span = 1, delay = 0 }) => {
  const wide    = span === 2
  const spanCls = wide ? SPAN_CLS : ''

  if (!category) {
    return (
      <div aria-hidden="true"
        className={`${spanCls} ${HEIGHT_CLS} ${RADIUS_CLS} bg-gray-100 dark:bg-gray-800/40 border border-dashed border-gray-200 dark:border-gray-700`}/>
    )
  }

  const imgSrc = category.imagenUrl || defaultImg
  const target = `/tienda?categoria=${encodeURIComponent(category.nombre)}`
  const layout = wide ? LAYOUT.wide : LAYOUT.narrow
  const text   = TONE_TEXT[style.tone]

  return (
    <Reveal delay={delay} className={`${spanCls} ${HEIGHT_CLS}`}>
      <TiltCard max={6} lift={0} className="h-full">
        {/* ring sutil en modo oscuro: la card oscura no se funde con el fondo de la página */}
        <article className={`group/cat relative h-full overflow-hidden ${RADIUS_CLS} dark:ring-1 dark:ring-inset dark:ring-white/10
          ${layout.dir} ${style.gradient} grid ${layout.grid}`}>

          {/* Zona de texto: por encima de la imagen y nunca tapada por ella */}
          <div className={`relative z-10 min-w-0 flex flex-col justify-end gap-1 ${layout.text}`}>
            {/* Una sola línea: libera altura para la imagen en las cards angostas */}
            <p className="text-sm sm:text-base leading-tight">
              <span className={`font-medium ${text.soft}`}>Disfruta</span>{' '}
              <span className={`font-semibold ${text.main}`}>con</span>
            </p>
            <h3 className={`font-extrabold leading-[1.1] tracking-tight line-clamp-3 break-words hyphens-auto
              ${nameSize(category.nombre, wide)} ${text.main}`}
              lang="es" title={category.nombre}>
              {category.nombre}
            </h3>
            <div className="pt-2 sm:pt-3">
              <Link to={target} aria-label={`Ver productos de ${category.nombre}`}
                className={`${style.button} inline-flex items-center justify-center min-h-[44px] px-6 sm:px-8 rounded-full
                  text-sm font-semibold shadow-sm transition-[background-color,transform] duration-200 ease-out
                  motion-safe:hover:scale-105 active:scale-[0.97]
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-current`}>
                Ver
              </Link>
            </div>
          </div>

          {/* Zona de imagen: caja flexible; la imagen la llena sin deformarse */}
          {/* Por debajo del texto (z-10); pointer-events-none: nunca bloquea el botón */}
          <div className={`relative min-w-0 min-h-0 flex items-center justify-center pointer-events-none ${layout.img}`}>
            <CategoryImage src={imgSrc} fallback={defaultImg} alt={category.nombre} tone={style.tone}/>
          </div>
        </article>
      </TiltCard>
    </Reveal>
  )
}

const Category = () => {
  const { design } = useDesign()
  const h = design.category.header

  const [categories, setCategories] = useState([])
  const [loading,    setLoading]    = useState(true)

  useEffect(() => {
    categoryService.getAll()
      .then(cats => setCategories(cats.filter(c => c.activo).slice(0, 6)))
      .catch(() => setCategories([]))
      .finally(() => setLoading(false))
  }, [])

  // Acceder a la posición n (0-5); si no existe devuelve null y se renderiza placeholder
  const cat = (i) => categories[i] || null

  // 1 columna → 2 en tablet → 4 en desktop. Con 2 columnas la ancha ocupa la
  // fila entera; con 3 (diseño anterior) dejaba huecos.
  const gridCls = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'

  return (
    <div className="py-5 relative overflow-hidden min-h-[550px]">
      <div className="container">
        {/* Header — sigue siendo editable desde Diseño */}
        <div className="text-center mb-10 max-w-[600px] mx-auto">
          <p data-aos="fade-up" className="text-sm text-primary">{h.tag}</p>
          <h1 data-aos="fade-up" className="text-3xl font-bold">{h.title}</h1>
          <p data-aos="fade-up" className="text-xs text-gray-400">{h.desc}</p>
        </div>

        {loading ? (
          <div className={gridCls} aria-busy="true" aria-label="Cargando categorías">
            {SLOTS.slice(0, 3).map((s, i) => (
              <div key={i} className={`${s.span === 2 ? SPAN_CLS : ''} ${HEIGHT_CLS} ${RADIUS_CLS} bg-gray-100 dark:bg-gray-800 animate-pulse`}/>
            ))}
          </div>
        ) : categories.length === 0 ? (
          <div className="text-center py-10 text-gray-400 text-sm">
            No hay categorías activas para mostrar.
          </div>
        ) : (
          <div className={gridCls}>
            {SLOTS.map((s, i) => (
              <CategoryCard key={i} category={cat(i)} style={CARD_STYLES[i]}
                defaultImg={DEFAULT_IMGS[i]} span={s.span} delay={s.delay}/>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default Category

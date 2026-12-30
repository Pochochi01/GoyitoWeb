/**
 * Hero.jsx — Slider principal
 * Lee el contenido dinámico de DesignContext.
 * Si no hay imagen personalizada (imageUrl = null) usa el asset por defecto.
 *
 * Para agregar un nuevo slide desde el admin:
 *  → Dashboard Admin → Diseño → Hero → botón "Agregar slide" (máx. 5)
 */
import React, { useRef } from 'react'
import Slider from 'react-slick'
import { motion, useScroll, useTransform, useReducedMotion } from 'framer-motion'
import { EASE_OUT } from '../Motion/motion.jsx'
import HeroSlide, { normalizeSlides } from './HeroSlide.jsx'
import { useDesign } from '../../context/DesignContext.jsx'

const Hero = ({ handleOrderPopup }) => {
  const { design, heroMeta } = useDesign()
  // Primera visita sin copia local: esperar al servidor en vez de mostrar
  // los slides por defecto y luego cambiarlos.
  const waiting = heroMeta?.status === 'loading' && !heroMeta?.fromCache
  // Datos validados: tolera null, items rotos y campos vacíos
  const slides = normalizeSlides(design?.hero?.slides)
  const multi  = slides.length > 1
  const reduce = useReducedMotion()

  // Progreso de salida del hero (0 = arriba, 1 = fuera de pantalla)
  const heroRef = useRef(null)
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] })
  const k = reduce ? 0 : 1
  const contentY       = useTransform(scrollYProgress, [0, 1], [0, 120 * k])
  const contentOpacity = useTransform(scrollYProgress, [0, 0.7], [1, reduce ? 1 : 0.15])
  const cardScale      = useTransform(scrollYProgress, [0, 1], [1, 1 - 0.06 * k])
  const blobY1         = useTransform(scrollYProgress, [0, 1], [0, 220 * k])
  const blobY2         = useTransform(scrollYProgress, [0, 1], [0, -160 * k])

  const settings = {
    // Con un solo slide no hay carrusel: sin dots, loop ni autoplay
    dots:           multi,
    arrows:         false,
    infinite:       multi,
    speed:          800,
    slidesToScroll: 1,
    autoplay:       multi && !reduce,
    autoplaySpeed:  4000,
    cssEase:        'cubic-bezier(0.22, 1, 0.36, 1)',
    pauseOnHover:   false,
    pauseOnFocus:   true,
    swipe:          multi,
    accessibility:  true,   // flechas del teclado con foco en el slider
    adaptiveHeight: false,  // altura igualada por CSS (.hero-slider)
  }

  return (
    <div ref={heroRef} className="relative overflow-hidden flex justify-center items-center">
      <div className="container pt-4 px-4 sm:px-6">
        <motion.div style={{ scale: cardScale }}
          className="relative overflow-hidden rounded-2xl sm:rounded-3xl
          hero-bg-color flex justify-center items-center origin-top">
          {/* Capas de profundidad: se mueven a distinta velocidad que el contenido */}
          <motion.div aria-hidden="true" style={{ y: blobY1 }}
            className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 sm:w-[28rem] sm:h-[28rem] rounded-full bg-primary/20 blur-3xl"/>
          <motion.div aria-hidden="true" style={{ y: blobY2 }}
            className="pointer-events-none absolute -bottom-32 right-0 w-80 h-80 sm:w-[32rem] sm:h-[32rem] rounded-full bg-brandYellow/25 dark:bg-brandBlue/20 blur-3xl"/>
          <motion.div style={{ y: contentY, opacity: contentOpacity }} className="w-full px-4 sm:px-8 py-8 sm:py-12 lg:py-16 relative">
          <motion.div initial={reduce ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, ease: EASE_OUT }}>
            {waiting ? (
              <div role="status" aria-label="Cargando destacados" className="grid grid-cols-1 sm:grid-cols-2 items-center gap-8 min-h-[420px] sm:min-h-[460px] animate-pulse">
                <div className="order-2 sm:order-1 flex flex-col items-center sm:items-start gap-4">
                  <div className="h-5 w-32 rounded-full bg-white/50 dark:bg-white/10"/>
                  <div className="h-12 w-3/4 rounded-2xl bg-white/50 dark:bg-white/10"/>
                  <div className="h-11 w-40 rounded-full bg-white/50 dark:bg-white/10"/>
                </div>
                <div className="order-1 sm:order-2 mx-auto w-[clamp(180px,40vw,420px)] aspect-square rounded-full bg-white/40 dark:bg-white/5"/>
              </div>
            ) : (
            <section aria-roledescription="carrusel" aria-label="Destacados"
              className={`hero-slider ${multi ? "hero-slider--dots" : ""}`}>
              <Slider {...settings}>
                {slides.map((slide, i) => (
                  <div key={slide.id}>
                    <HeroSlide slide={slide} index={i} onCta={handleOrderPopup} priority={i === 0}/>
                  </div>
                ))}
              </Slider>
            </section>
            )}
          </motion.div>
          </motion.div>
        </motion.div>
      </div>
    </div>
  )
}

export default Hero

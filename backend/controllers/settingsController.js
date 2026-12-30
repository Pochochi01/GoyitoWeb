const { pool } = require('../config/db')
const { saveWebP } = require('../services/imageService')

/*
 * Configuración del sitio (tabla site_settings, clave → valor TEXT).
 *
 * Claves:
 *  - whatsapp_numero, whatsapp_mensaje  (texto)
 *  - hero_slides                        (JSON: slides del Hero)
 *
 * El Hero antes vivía solo en el localStorage del navegador del admin, por
 * eso cada navegador mostraba algo distinto. Ahora esta tabla es la única
 * fuente de verdad; las imágenes se guardan como archivos en /uploads (mismo
 * servicio que productos y categorías) y aquí solo su ruta.
 */

const MAX_SLIDES = 5
const IMG_PATH   = /^uploads\/[\w.-]+\.(webp|png|jpe?g|gif|avif)$/i
const LIMITS     = { title: 120, subtitle: 160, bg: 60 }

const httpError = (status, message) => Object.assign(new Error(message), { status })
const isMissingTable = (err) => err?.code === 'ER_NO_SUCH_TABLE'
const MISSING_TABLE_MSG = 'Falta la tabla site_settings: aplicá backend/database/settings_migration.sql'

/** Valida y normaliza los slides. Lanza httpError(400) si algo no es válido. */
function validateHeroSlides(input) {
  let slides = input
  if (typeof slides === 'string') {
    try { slides = JSON.parse(slides) } catch { throw httpError(400, 'hero_slides no es JSON válido') }
  }
  if (!Array.isArray(slides)) throw httpError(400, 'hero_slides debe ser una lista')
  if (slides.length < 1 || slides.length > MAX_SLIDES) throw httpError(400, `El Hero debe tener entre 1 y ${MAX_SLIDES} slides`)

  const ids = new Set()
  return slides.map((s, i) => {
    if (!s || typeof s !== 'object') throw httpError(400, `Slide ${i + 1} inválido`)
    const out = { id: s.id ?? i + 1 }
    if (!['string', 'number'].includes(typeof out.id) || String(out.id).length > 40) throw httpError(400, `Slide ${i + 1}: id inválido`)
    if (ids.has(String(out.id))) out.id = `${out.id}-${i}`
    ids.add(String(out.id))

    for (const [field, max] of Object.entries(LIMITS)) {
      const v = s[field] == null ? '' : String(s[field]).trim()
      if (v.length > max) throw httpError(400, `Slide ${i + 1}: "${field}" supera ${max} caracteres`)
      out[field] = v
    }

    const img = s.imageUrl == null || s.imageUrl === '' ? null : String(s.imageUrl).trim()
    if (img && img.startsWith('data:')) throw httpError(400, `Slide ${i + 1}: la imagen debe subirse como archivo, no en base64`)
    if (img && !IMG_PATH.test(img)) throw httpError(400, `Slide ${i + 1}: ruta de imagen inválida`)
    out.imageUrl = img
    return out
  })
}

// ─── GET /api/settings ────────────────────────────────────────
// Público: todas las configuraciones como objeto clave:valor, más
// `<clave>_updated_at` para detectar ediciones concurrentes.
async function getAll(req, res, next) {
  try {
    // Siempre revalidar: el ETag de Express devuelve 304 si no cambió
    res.set('Cache-Control', 'no-cache')
    const [rows] = await pool.query('SELECT clave, valor, updated_at FROM site_settings')
    const obj = {}
    rows.forEach(r => {
      obj[r.clave] = r.valor
      obj[`${r.clave}_updated_at`] = r.updated_at ? new Date(r.updated_at).toISOString() : null
    })
    res.json(obj)
  } catch (err) {
    // Sin la tabla, el sitio público sigue funcionando con sus valores por defecto
    if (isMissingTable(err)) { console.warn('[settings]', MISSING_TABLE_MSG); return res.json({}) }
    next(err)
  }
}

// ─── PUT /api/settings ────────────────────────────────────────
// Admin: actualiza uno o más pares clave-valor (solo claves permitidas).
// Body: { whatsapp_numero, whatsapp_mensaje, hero_slides, expected_updated_at? }
//  - expected_updated_at (opcional, solo hero_slides): si otro admin guardó
//    después de que este cargó el editor, responde 409 en vez de pisarlo.
async function update(req, res, next) {
  const conn = await pool.getConnection().catch(next)
  if (!conn) return
  try {
    const ALLOWED = ['whatsapp_numero', 'whatsapp_mensaje', 'hero_slides']
    const entries = Object.entries(req.body || {}).filter(([k]) => ALLOWED.includes(k))
    if (entries.length === 0) return res.status(400).json({ message: 'No hay claves válidas para actualizar' })

    const values = entries.map(([clave, valor]) =>
      clave === 'hero_slides'
        ? [clave, JSON.stringify(validateHeroSlides(valor))]
        : [clave, valor == null ? '' : String(valor)])

    await conn.beginTransaction()

    const expected = req.body.expected_updated_at
    if (expected && values.some(([k]) => k === 'hero_slides')) {
      const [[row]] = await conn.query("SELECT updated_at FROM site_settings WHERE clave = 'hero_slides' FOR UPDATE")
      const current = row?.updated_at ? new Date(row.updated_at).toISOString() : null
      if (current && current !== expected) {
        await conn.rollback()
        return res.status(409).json({ message: 'Otro administrador modificó el Hero mientras editabas. Recargá para ver la versión actual.', current_updated_at: current })
      }
    }

    for (const [clave, valor] of values) {
      await conn.query(
        'INSERT INTO site_settings (clave, valor) VALUES (?, ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)',
        [clave, valor]
      )
    }
    await conn.commit()

    // Devuelve lo guardado tal como quedó en la base
    const keys = values.map(([k]) => k)
    const [rows] = await pool.query('SELECT clave, valor, updated_at FROM site_settings WHERE clave IN (?)', [keys])
    const saved = {}
    rows.forEach(r => {
      saved[r.clave] = r.valor
      saved[`${r.clave}_updated_at`] = r.updated_at ? new Date(r.updated_at).toISOString() : null
    })
    res.json({ message: 'Configuración guardada', updated: keys, settings: saved })
  } catch (err) {
    await conn.rollback().catch(() => {})
    if (err.status) return res.status(err.status).json({ message: err.message })
    if (isMissingTable(err)) return res.status(503).json({ message: MISSING_TABLE_MSG })
    next(err)
  } finally {
    conn.release()
  }
}

// ─── POST /api/settings/images ────────────────────────────────
// Admin: sube una imagen para la configuración del sitio (Hero).
// Reutiliza el pipeline de productos/categorías: WebP, máx. 1200px, sin
// agrandar. No borra imágenes anteriores (pueden estar en uso).
async function uploadImage(req, res, next) {
  try {
    if (!req.file) return res.status(400).json({ message: 'No se recibió ninguna imagen (campo "imagen")' })
    // Multer entrega el nombre en latin1 ("Panorámica" → "panorã¡mica"):
    // se normaliza a ASCII para que la ruta sea segura y pase la validación.
    const safeName = Buffer.from(req.file.originalname || 'hero', 'latin1').toString('utf8')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'hero'
    const ruta = await saveWebP(req.file.buffer, `${safeName}.png`)
    res.status(201).json({ ruta })
  } catch (err) { next(err) }
}

module.exports = { getAll, update, uploadImage, validateHeroSlides }

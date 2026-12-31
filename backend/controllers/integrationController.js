'use strict'
const mp = require('../services/mpOAuth.service')

const STATE_COOKIE = 'mp_oauth_state'
const COOKIE_PATH = '/api/integrations/mercadopago/callback'

// Adónde vuelve el navegador después del callback (panel → Configuración)
const FRONTEND_URL = (process.env.PUBLIC_URL || process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')[0].trim().replace(/\/$/, '')
const backToPanel = (params) => `${FRONTEND_URL}/admin?seccion=configuracion&${new URLSearchParams(params)}`

const ctx = (req) => ({ userId: req.user?.id ?? null, ip: req.ip })
const fail = (res, err, next) => (err instanceof mp.MpError
  ? res.status(err.status || 502).json({ message: err.message, code: err.code })
  : next(err))

// GET /api/integrations/mercadopago — estado (admin y admin_complejo)
async function status(req, res, next) {
  try { res.set('Cache-Control', 'no-store'); res.json(await mp.getStatus({ includeApp: req.user.rol === 'admin' })) }
  catch (e) { fail(res, e, next) }
}

// PUT /api/integrations/mercadopago/app — credenciales OAuth (solo admin)
async function saveApp(req, res, next) {
  try {
    const { clientId, clientSecret, redirectUri } = req.body || {}
    await mp.saveAppConfig({ clientId, clientSecret, redirectUri }, ctx(req))
    res.json(await mp.getStatus({ includeApp: true }))
  } catch (e) { fail(res, e, next) }
}

// POST /api/integrations/mercadopago/connect — inicia OAuth (solo admin)
async function connect(req, res, next) {
  try {
    const { url, cookie, maxAge } = await mp.buildAuthorization(req.user.id)
    res.cookie(STATE_COOKIE, cookie, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge, path: COOKIE_PATH,
    })
    res.json({ url })
  } catch (e) { fail(res, e, next) }
}

// GET /api/integrations/mercadopago/callback — vuelve de Mercado Pago
async function callback(req, res) {
  const { code, state, error } = req.query
  const cookie = req.cookies?.[STATE_COOKIE]
  res.clearCookie(STATE_COOKIE, { path: COOKIE_PATH })
  try {
    // El usuario canceló en Mercado Pago (o MP devolvió un error)
    if (error) {
      // Se valida igual el state para no registrar ruido de terceros
      try { mp.validateState(cookie, state) } catch { /* sin state válido: solo redirigir */ }
      await mp.audit('oauth_cancelled', { ip: req.ip, detail: String(error).slice(0, 80) })
      return res.redirect(302, backToPanel({ mp: 'cancelled' }))
    }
    const { userId, verifier } = mp.validateState(cookie, state)
    await mp.completeAuthorization({ code, verifier, userId, ip: req.ip })
    return res.redirect(302, backToPanel({ mp: 'connected' }))
  } catch (e) {
    const reason = e instanceof mp.MpError ? e.code : 'internal'
    await mp.audit('oauth_error', { ip: req.ip, detail: `${reason}: ${e.message}` })
    if (!(e instanceof mp.MpError)) console.error('[MP OAuth] callback:', e.message)
    return res.redirect(302, backToPanel({ mp: 'error', reason }))
  }
}

// POST /api/integrations/mercadopago/verify — (admin y admin_complejo)
async function verify(req, res, next) {
  try { res.json(await mp.verifyConnection(ctx(req))) } catch (e) { fail(res, e, next) }
}

// POST /api/integrations/mercadopago/disconnect — (solo admin)
async function disconnect(req, res, next) {
  try {
    if (req.body?.confirm !== true) return res.status(400).json({ message: 'Falta la confirmación' })
    await mp.disconnect(ctx(req))
    res.json(await mp.getStatus({ includeApp: true }))
  } catch (e) { fail(res, e, next) }
}

// GET /api/integrations/mercadopago/audit — (solo admin)
async function auditLog(req, res, next) {
  try { res.set('Cache-Control', 'no-store'); res.json(await mp.getAudit(req.query.limit)) } catch (e) { fail(res, e, next) }
}

module.exports = { status, saveApp, connect, callback, verify, disconnect, auditLog }

'use strict'
/**
 * Mercado Pago — vinculación de la cuenta de cobro de la tienda vía OAuth.
 *
 * Flujo (Authorization Code + state + PKCE S256):
 *   1. /connect (solo admin) genera state + code_verifier, los guarda CIFRADOS
 *      en una cookie httpOnly de 10 min y devuelve la URL de autorización.
 *   2. MP redirige a /callback?code&state → se valida el state contra la
 *      cookie (CSRF), se canjea el code por tokens y se consulta /users/me.
 *   3. Tokens cifrados en payment_integrations. Nunca salen del backend.
 *
 * Tokens: el access_token de MP dura 180 días. Se renueva con el
 * refresh_token cuando faltan menos de REFRESH_BEFORE_DAYS días (bajo demanda
 * y con un chequeo periódico). Renovación single-flight: una sola a la vez
 * aunque lleguen varios cobros simultáneos (promesa compartida + bloqueo de
 * fila en la base). Si MP rechaza el refresh (invalid_grant) la integración
 * queda en "requires_reconnect".
 *
 * Compatibilidad: si no hay cuenta vinculada se usa MP_ACCESS_TOKEN del .env
 * (comportamiento anterior), así producción sigue cobrando hasta vincular.
 */
const crypto = require('crypto')
const { pool } = require('../config/db')
const box = require('../utils/secretBox')

const PROVIDER = 'mercadopago'
const AUTH_BASE = (process.env.MP_AUTH_BASE || 'https://auth.mercadopago.com').replace(/\/$/, '')
const API_BASE  = (process.env.MP_API_BASE  || 'https://api.mercadopago.com').replace(/\/$/, '')
const USE_PKCE  = process.env.MP_OAUTH_PKCE !== 'false'
const REFRESH_BEFORE_DAYS = Number(process.env.MP_REFRESH_BEFORE_DAYS) || 15
const STATE_TTL_MS = 10 * 60_000
const HTTP_TIMEOUT_MS = 10_000

const log = (...a) => console.info('[MP OAuth]', ...a)
const warn = (...a) => console.warn('[MP OAuth]', ...a)

class MpError extends Error {
  constructor(message, { code = 'mp_error', status = 502 } = {}) { super(message); this.code = code; this.status = status }
}

// ─── Base de datos ────────────────────────────────────────────
async function getRow(conn = pool, { lock = false } = {}) {
  const [rows] = await conn.query(
    `SELECT * FROM payment_integrations WHERE provider = ? ${lock ? 'FOR UPDATE' : ''}`, [PROVIDER])
  if (rows[0]) return rows[0]
  await conn.query('INSERT IGNORE INTO payment_integrations (provider, status) VALUES (?, ?)', [PROVIDER, 'disconnected'])
  const [again] = await conn.query('SELECT * FROM payment_integrations WHERE provider = ?', [PROVIDER])
  return again[0]
}

async function updateRow(fields, conn = pool) {
  const keys = Object.keys(fields)
  if (!keys.length) return
  await conn.query(
    `UPDATE payment_integrations SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE provider = ?`,
    [...keys.map(k => fields[k]), PROVIDER])
}

async function audit(action, { userId = null, detail = null, ip = null } = {}) {
  try {
    await pool.query('INSERT INTO integration_audit_log (provider, action, user_id, detail, ip) VALUES (?, ?, ?, ?, ?)',
      [PROVIDER, action, userId, detail ? String(detail).slice(0, 500) : null, ip])
  } catch (e) { warn('No se pudo registrar auditoría:', e.message) }
}

// ─── Configuración de la aplicación OAuth ─────────────────────
// Variables de entorno tienen prioridad (recomendado). Si no están, se usan
// las cargadas desde el panel (client secret cifrado).
async function getAppConfig(row) {
  row = row || await getRow()
  const env = { clientId: process.env.MP_CLIENT_ID, clientSecret: process.env.MP_CLIENT_SECRET, redirectUri: process.env.MP_REDIRECT_URI }
  const fromEnv = !!(env.clientId && env.clientSecret && env.redirectUri)
  if (fromEnv) return { ...env, source: 'env' }
  let clientSecret = null
  try { clientSecret = row.app_client_secret_enc ? box.decrypt(row.app_client_secret_enc) : null } catch { clientSecret = null }
  return { clientId: row.app_client_id, clientSecret, redirectUri: row.app_redirect_uri, source: row.app_client_id ? 'db' : 'none' }
}

const appConfigured = (cfg) => !!(cfg.clientId && cfg.clientSecret && cfg.redirectUri)

async function saveAppConfig({ clientId, clientSecret, redirectUri }, { userId, ip }) {
  if (process.env.MP_CLIENT_ID && process.env.MP_CLIENT_SECRET && process.env.MP_REDIRECT_URI)
    throw new MpError('Las credenciales están definidas por variables de entorno en el servidor', { code: 'env_managed', status: 409 })
  if (!box.isConfigured()) throw new MpError('Falta INTEGRATIONS_ENC_KEY en el servidor: no se pueden guardar secretos', { code: 'no_enc_key', status: 503 })
  clientId = String(clientId || '').trim()
  redirectUri = String(redirectUri || '').trim()
  if (!/^\d{5,25}$/.test(clientId)) throw new MpError('Client ID inválido (solo números)', { code: 'invalid', status: 400 })
  let url
  try { url = new URL(redirectUri) } catch { throw new MpError('Redirect URI inválida', { code: 'invalid', status: 400 }) }
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
    throw new MpError('La Redirect URI debe usar HTTPS', { code: 'invalid', status: 400 })
  const fields = { app_client_id: clientId, app_redirect_uri: redirectUri }
  if (clientSecret) {
    if (String(clientSecret).length < 10) throw new MpError('Client Secret inválido', { code: 'invalid', status: 400 })
    fields.app_client_secret_enc = box.encrypt(String(clientSecret).trim())
  } else {
    const row = await getRow()
    if (!row.app_client_secret_enc) throw new MpError('Falta el Client Secret', { code: 'invalid', status: 400 })
  }
  await updateRow(fields)
  await audit('app_config', { userId, ip, detail: `client_id=${clientId} redirect=${redirectUri}${clientSecret ? ' (secret actualizado)' : ''}` })
}

// ─── HTTP a Mercado Pago ──────────────────────────────────────
async function mpFetch(path, { method = 'GET', token, form } = {}) {
  let res
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(form && { 'Content-Type': 'application/x-www-form-urlencoded' }),
      },
      body: form ? new URLSearchParams(form).toString() : undefined,
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    })
  } catch (e) {
    throw new MpError('No se pudo comunicar con Mercado Pago', { code: 'network', status: 502 })
  }
  let data = null
  try { data = await res.json() } catch { /* cuerpo vacío o no JSON */ }
  if (!res.ok) {
    // Nunca incluir el cuerpo completo: puede traer datos sensibles
    const mpCode = data?.error || data?.code || data?.cause?.[0]?.code || `http_${res.status}`
    throw new MpError(`Mercado Pago respondió ${res.status} (${mpCode})`, { code: String(mpCode), status: res.status })
  }
  return data
}

async function fetchAccount(token) {
  const me = await mpFetch('/users/me', { token })
  return {
    account_id: me?.id != null ? String(me.id) : null,
    account_nickname: me?.nickname ? String(me.nickname).slice(0, 120) : null,
    account_email_hint: box.maskEmail(me?.email),
    account_site_id: me?.site_id || null,
  }
}

const expiresAtFrom = (expiresIn) => new Date(Date.now() + (Number(expiresIn) || 15552000) * 1000)

// ─── Paso 1: autorización ─────────────────────────────────────
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

async function buildAuthorization(userId) {
  if (!box.isConfigured()) throw new MpError('Falta INTEGRATIONS_ENC_KEY en el servidor', { code: 'no_enc_key', status: 503 })
  const cfg = await getAppConfig()
  if (!appConfigured(cfg)) throw new MpError('Configurá primero las credenciales de la aplicación OAuth', { code: 'no_app', status: 409 })

  const state = b64url(crypto.randomBytes(32))
  const verifier = b64url(crypto.randomBytes(48))
  const params = new URLSearchParams({
    client_id: cfg.clientId, response_type: 'code', platform_id: 'mp', state, redirect_uri: cfg.redirectUri,
  })
  if (USE_PKCE) {
    params.set('code_challenge', b64url(crypto.createHash('sha256').update(verifier).digest()))
    params.set('code_challenge_method', 'S256')
  }
  const cookie = box.encrypt(JSON.stringify({ state, verifier, userId, exp: Date.now() + STATE_TTL_MS }))
  return { url: `${AUTH_BASE}/authorization?${params}`, cookie, maxAge: STATE_TTL_MS }
}

// state ya usados (anti-replay dentro de la ventana de validez)
const usedStates = new Map()
function consumeState(state) {
  const now = Date.now()
  for (const [s, exp] of usedStates) if (exp < now) usedStates.delete(s)
  if (usedStates.has(state)) return false
  usedStates.set(state, now + STATE_TTL_MS)
  return true
}

/** Valida state contra la cookie cifrada. Devuelve { userId, verifier } o lanza. */
function validateState(cookieValue, stateParam) {
  if (!cookieValue || !stateParam) throw new MpError('Solicitud de vinculación inválida o vencida', { code: 'invalid_state', status: 400 })
  let data
  try { data = JSON.parse(box.decrypt(cookieValue)) } catch { throw new MpError('Solicitud de vinculación inválida', { code: 'invalid_state', status: 400 }) }
  const a = Buffer.from(String(data.state)), b = Buffer.from(String(stateParam))
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new MpError('El parámetro state no coincide', { code: 'invalid_state', status: 400 })
  if (!data.exp || data.exp < Date.now()) throw new MpError('La solicitud de vinculación venció. Intentá de nuevo.', { code: 'expired_state', status: 400 })
  if (!consumeState(data.state)) throw new MpError('Esta solicitud ya fue utilizada', { code: 'replayed_state', status: 400 })
  return { userId: data.userId, verifier: data.verifier }
}

// ─── Paso 2: canje del code ───────────────────────────────────
async function completeAuthorization({ code, verifier, userId, ip }) {
  const cfg = await getAppConfig()
  if (!appConfigured(cfg)) throw new MpError('La aplicación OAuth no está configurada', { code: 'no_app', status: 409 })
  if (!code || String(code).length > 300) throw new MpError('Código de autorización inválido', { code: 'invalid_code', status: 400 })

  const form = {
    client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: 'authorization_code',
    code: String(code), redirect_uri: cfg.redirectUri,
  }
  if (USE_PKCE && verifier) form.code_verifier = verifier
  const tok = await mpFetch('/oauth/token', { method: 'POST', form })
  if (!tok?.access_token) throw new MpError('Mercado Pago no devolvió un access token', { code: 'no_token' })

  const account = await fetchAccount(tok.access_token)
  if (!account.account_id && tok.user_id) account.account_id = String(tok.user_id)

  await updateRow({
    status: 'connected',
    ...account,
    live_mode: tok.live_mode == null ? null : (tok.live_mode ? 1 : 0),
    public_key: tok.public_key || null,
    access_token_enc: box.encrypt(tok.access_token),
    refresh_token_enc: tok.refresh_token ? box.encrypt(tok.refresh_token) : null,
    token_expires_at: expiresAtFrom(tok.expires_in),
    scope: tok.scope ? String(tok.scope).slice(0, 255) : null,
    linked_at: new Date(), last_refresh_at: null, last_verified_at: new Date(),
    last_error: null, last_error_at: null,
  })
  await audit('connect', { userId, ip, detail: `cuenta ${account.account_nickname || account.account_id} (${account.account_id})` })
  log(`Cuenta vinculada: ${account.account_id}`)
  return account
}

// ─── Renovación ───────────────────────────────────────────────
let refreshing = null   // single-flight dentro del proceso

function needsRefresh(row) {
  if (!row.token_expires_at) return false
  return new Date(row.token_expires_at).getTime() - Date.now() < REFRESH_BEFORE_DAYS * 86_400_000
}

async function refreshTokens({ force = false, reason = 'auto' } = {}) {
  if (refreshing) return refreshing
  refreshing = (async () => {
    const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
      const row = await getRow(conn, { lock: true })          // bloqueo entre procesos
      if (row.status !== 'connected' && row.status !== 'error') { await conn.rollback(); return row }
      if (!force && !needsRefresh(row)) { await conn.rollback(); return row } // otro ya renovó
      if (!row.refresh_token_enc) {
        await updateRow({ status: 'requires_reconnect', last_error: 'Sin refresh token: volvé a vincular la cuenta', last_error_at: new Date() }, conn)
        await conn.commit()
        await audit('refresh_failed', { detail: 'sin refresh token' })
        return null
      }
      const cfg = await getAppConfig(row)
      try {
        const tok = await mpFetch('/oauth/token', { method: 'POST', form: {
          client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: 'refresh_token',
          refresh_token: box.decrypt(row.refresh_token_enc),
        } })
        await updateRow({
          status: 'connected',
          access_token_enc: box.encrypt(tok.access_token),
          refresh_token_enc: tok.refresh_token ? box.encrypt(tok.refresh_token) : row.refresh_token_enc,
          token_expires_at: expiresAtFrom(tok.expires_in),
          public_key: tok.public_key || row.public_key,
          last_refresh_at: new Date(), last_error: null, last_error_at: null,
        }, conn)
        await conn.commit()
        await audit('refresh', { detail: reason })
        log('Token renovado')
        return getRow()
      } catch (e) {
        // invalid_grant / 400 / 401 → MP rechazó la autorización: reconectar.
        // Error de red o 5xx → transitorio: se conserva el token vigente.
        const revoked = e.status === 400 || e.status === 401 || e.code === 'invalid_grant'
        const expired = row.token_expires_at && new Date(row.token_expires_at) < new Date()
        await updateRow({
          status: revoked ? 'requires_reconnect' : (expired ? 'error' : row.status),
          last_error: revoked ? 'Mercado Pago rechazó la renovación: volvé a vincular la cuenta' : `Renovación fallida: ${e.message}`,
          last_error_at: new Date(),
        }, conn)
        await conn.commit()
        await audit('refresh_failed', { detail: e.message })
        warn('Renovación fallida:', e.message)
        return revoked ? null : getRow()
      }
    } catch (e) {
      await conn.rollback().catch(() => {})
      throw e
    } finally {
      conn.release()
    }
  })().finally(() => { refreshing = null })
  return refreshing
}

// ─── Token para cobrar ────────────────────────────────────────
const envToken = () => {
  const t = (process.env.MP_ACCESS_TOKEN || '').trim()
  return t && !/x{4}/i.test(t) ? t : null
}

/**
 * Access token vigente para operar con la cuenta de la tienda.
 * Prioridad: cuenta vinculada por OAuth → MP_ACCESS_TOKEN (.env, legado).
 * Si la integración OAuth existe pero requiere reconexión, NO se cae al .env
 * en silencio salvo que haya token de entorno (se informa en el estado).
 */
async function getAccessToken() {
  let row = null
  try { row = await getRow() } catch (e) {
    if (e.code !== 'ER_NO_SUCH_TABLE') throw e          // sin migración → modo .env
  }
  if (row && (row.status === 'connected' || row.status === 'error') && row.access_token_enc) {
    // Si la renovación fue rechazada devuelve null: se relee el estado real
    // (requires_reconnect) en vez de seguir con la fila vieja en memoria.
    if (needsRefresh(row)) row = (await refreshTokens({ reason: 'bajo demanda' })) || await getRow()
    if (row.access_token_enc && row.status !== 'requires_reconnect' && new Date(row.token_expires_at) > new Date()) {
      return { token: box.decrypt(row.access_token_enc), source: 'oauth', publicKey: row.public_key, accountId: row.account_id }
    }
  }
  const t = envToken()
  if (t) return { token: t, source: 'env', publicKey: process.env.MP_PUBLIC_KEY || '', accountId: null }
  throw new MpError('Mercado Pago no está conectado', { code: 'not_connected', status: 503 })
}

/** Lo llaman los cobros cuando MP responde 401 con el token OAuth. */
async function markAuthRejected(detail) {
  try {
    const row = await getRow()
    if (row.status !== 'connected') return
    await updateRow({ status: 'requires_reconnect', last_error: 'Mercado Pago rechazó el token (autorización revocada)', last_error_at: new Date() })
    await audit('token_rejected', { detail })
  } catch { /* noop */ }
}

// ─── Verificar / desconectar / estado ─────────────────────────
async function verifyConnection({ userId, ip } = {}) {
  const row = await getRow()
  if (!row.access_token_enc) throw new MpError('No hay una cuenta vinculada', { code: 'not_connected', status: 409 })
  try {
    const { token } = await getAccessToken()
    const account = await fetchAccount(token)
    await updateRow({ ...account, status: 'connected', last_verified_at: new Date(), last_error: null, last_error_at: null })
    await audit('verify', { userId, ip, detail: 'ok' })
  } catch (e) {
    const revoked = e.status === 401 || e.status === 403
    await updateRow({ status: revoked ? 'requires_reconnect' : 'error', last_error: e.message, last_error_at: new Date(), last_verified_at: new Date() })
    await audit('verify', { userId, ip, detail: `falló: ${e.message}` })
  }
  return getStatus()
}

/**
 * Desvincula localmente: borra los tokens (dejan de poder usarse) y conserva
 * los datos no sensibles de la cuenta y la fecha para historial. Los pagos y
 * órdenes existentes no se tocan. Mercado Pago no ofrece un endpoint público
 * de revocación para este flujo: el titular puede revocar el acceso desde su
 * cuenta (Seguridad → Aplicaciones conectadas).
 */
async function disconnect({ userId, ip }) {
  const row = await getRow()
  await updateRow({ status: 'disconnected', access_token_enc: null, refresh_token_enc: null, token_expires_at: null, last_error: null, last_error_at: null })
  await audit('disconnect', { userId, ip, detail: `cuenta ${row.account_nickname || row.account_id || '—'}` })
}

async function getStatus({ includeApp = false } = {}) {
  let row
  try { row = await getRow() } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') return { migrated: false, status: 'disconnected', usingSource: envToken() ? 'env' : 'none' }
    throw e
  }
  const cfg = await getAppConfig(row)
  const out = {
    migrated: true,
    encryptionReady: box.isConfigured(),
    status: row.status,
    account: row.account_id ? { id: row.account_id, nickname: row.account_nickname, emailHint: row.account_email_hint, siteId: row.account_site_id, liveMode: row.live_mode == null ? null : !!row.live_mode } : null,
    linkedAt: row.linked_at, tokenExpiresAt: row.token_expires_at, lastRefreshAt: row.last_refresh_at,
    lastVerifiedAt: row.last_verified_at, lastError: row.last_error, lastErrorAt: row.last_error_at,
    appConfigured: appConfigured(cfg),
    // Qué credencial usan hoy los cobros
    usingSource: row.status === 'connected' && row.access_token_enc ? 'oauth' : (envToken() ? 'env' : 'none'),
  }
  if (includeApp) {
    out.app = { source: cfg.source, clientId: cfg.clientId || null, clientSecretHint: cfg.clientSecret ? box.mask(cfg.clientSecret) : null, redirectUri: cfg.redirectUri || null, pkce: USE_PKCE }
  }
  return out
}

async function getAudit(limit = 30) {
  const [rows] = await pool.query(
    `SELECT a.id, a.action, a.detail, a.created_at, u.username
       FROM integration_audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.provider = ? ORDER BY a.id DESC LIMIT ?`, [PROVIDER, Math.min(+limit || 30, 100)])
  return rows
}

// ─── Chequeo periódico ────────────────────────────────────────
let timer = null
function startRefreshScheduler(intervalMs = 6 * 3600_000) {
  if (timer || process.env.NODE_ENV === 'test') return
  const tick = async () => {
    try {
      const row = await getRow()
      if (row.status === 'connected' && needsRefresh(row)) await refreshTokens({ reason: 'programada' })
    } catch (e) { if (e.code !== 'ER_NO_SUCH_TABLE') warn('Chequeo periódico:', e.message) }
  }
  setTimeout(tick, 30_000).unref?.()
  timer = setInterval(tick, intervalMs)
  timer.unref?.()
}

module.exports = {
  MpError, buildAuthorization, validateState, completeAuthorization, refreshTokens, getAccessToken,
  markAuthRejected, verifyConnection, disconnect, getStatus, getAudit, saveAppConfig, audit,
  startRefreshScheduler, needsRefresh, API_BASE,
}

'use strict'
/**
 * secretBox — cifrado simétrico autenticado (AES-256-GCM) para secretos en
 * reposo (tokens OAuth, client secret).
 *
 * Clave: INTEGRATIONS_ENC_KEY (32 bytes en hex o base64). Vive solo en el
 * entorno del servidor, nunca en la base ni en Git.
 * Formato: "v1:<iv b64>:<tag b64>:<datos b64>". El tag GCM detecta cualquier
 * alteración del texto cifrado.
 */
const crypto = require('crypto')

function loadKey() {
  const raw = (process.env.INTEGRATIONS_ENC_KEY || '').trim()
  if (!raw) return null
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')
  return key.length === 32 ? key : null
}

const isConfigured = () => loadKey() !== null

function encrypt(plain) {
  if (plain == null) return null
  const key = loadKey()
  if (!key) throw new Error('INTEGRATIONS_ENC_KEY no configurada (32 bytes hex/base64)')
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()])
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${data.toString('base64')}`
}

function decrypt(box) {
  if (!box) return null
  const key = loadKey()
  if (!key) throw new Error('INTEGRATIONS_ENC_KEY no configurada')
  const [v, iv, tag, data] = String(box).split(':')
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Formato de secreto cifrado inválido')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'))
  decipher.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8')
}

/** Muestra solo los últimos caracteres: "••••••1234" */
const mask = (s, visible = 4) => (s ? `${'•'.repeat(6)}${String(s).slice(-visible)}` : null)

/** "juan.perez@gmail.com" → "ju•••@gmail.com" */
const maskEmail = (email) => {
  if (!email || !email.includes('@')) return null
  const [u, d] = email.split('@')
  return `${u.slice(0, 2)}•••@${d}`
}

module.exports = { encrypt, decrypt, isConfigured, mask, maskEmail }

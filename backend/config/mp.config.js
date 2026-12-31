'use strict'
const { MercadoPagoConfig } = require('mercadopago')

/*
 * Cliente de Mercado Pago.
 *
 * Antes: un cliente fijo con MP_ACCESS_TOKEN del .env.
 * Ahora: getMpClient() arma el cliente con la credencial vigente:
 *   1. Cuenta vinculada por OAuth (Configuración → Integraciones de pago),
 *      con renovación automática del token.
 *   2. Si no hay cuenta vinculada: MP_ACCESS_TOKEN del .env (como antes).
 */

// Solo para pruebas automatizadas: apunta el SDK a un servidor simulado.
// En producción NO se define.
if (process.env.MP_API_BASE) {
  require('mercadopago/dist/utils/config').AppConfig.BASE_URL = process.env.MP_API_BASE.replace(/\/$/, '')
}

const OPTIONS = { timeout: 5000, retries: 3 }

const envToken = process.env.MP_ACCESS_TOKEN
if (!envToken || /x{4}/i.test(envToken)) {
  console.warn('[MercadoPago] MP_ACCESS_TOKEN no configurado: los cobros requieren vincular la cuenta por OAuth.')
}

/** Cliente con la credencial vigente + metadatos (sin exponer el token). */
async function getMpClient() {
  const { getAccessToken } = require('../services/mpOAuth.service')
  const cred = await getAccessToken()
  return {
    client: new MercadoPagoConfig({ accessToken: cred.token, options: OPTIONS }),
    source: cred.source,          // 'oauth' | 'env'
    publicKey: cred.publicKey || '',
    environment: cred.token.startsWith('TEST-') ? 'sandbox (TEST)' : 'producción',
  }
}

module.exports = { getMpClient }

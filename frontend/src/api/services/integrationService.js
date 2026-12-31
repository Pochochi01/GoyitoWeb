import api from '../axios'

// Integraciones de pago. Ningún endpoint devuelve tokens ni secretos.
const integrationService = {
  async getMercadoPago()        { const { data } = await api.get('/integrations/mercadopago'); return data },
  async saveMercadoPagoApp(body) { const { data } = await api.put('/integrations/mercadopago/app', body); return data },
  /** Devuelve la URL de autorización de Mercado Pago (el navegador debe ir ahí). */
  async connectMercadoPago()    { const { data } = await api.post('/integrations/mercadopago/connect'); return data.url },
  async verifyMercadoPago()     { const { data } = await api.post('/integrations/mercadopago/verify'); return data },
  async disconnectMercadoPago() { const { data } = await api.post('/integrations/mercadopago/disconnect', { confirm: true }); return data },
  async getMercadoPagoAudit()   { const { data } = await api.get('/integrations/mercadopago/audit'); return data },
}

export default integrationService

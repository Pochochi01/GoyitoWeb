import api from '../axios'

// Origen del backend (las imágenes se sirven en <origen>/uploads/...)
const _apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5001/api'
const BASE = (() => {
  try { return new URL(_apiUrl).origin } catch { return 'http://localhost:5001' }
})()

/** Ruta guardada en la base ("uploads/x.webp") → URL absoluta. Deja intactas data:, blob:, http(s) y assets. */
export const resolveSettingsImage = (ruta) => {
  if (!ruta || typeof ruta !== 'string') return null
  return ruta.startsWith('uploads/') ? `${BASE}/${ruta}` : ruta
}

const settingsService = {
  async getAll(config) { const { data } = await api.get('/settings', config); return data },
  async update(payload) { const { data } = await api.put('/settings', payload); return data },
  /** Sube una imagen (File/Blob) y devuelve su ruta relativa "uploads/…webp". */
  async uploadImage(file, name = 'hero.png') {
    const fd = new FormData()
    fd.append('imagen', file, file.name || name)
    // Content-Type undefined → el navegador agrega multipart con su boundary
    const { data } = await api.post('/settings/images', fd, { headers: { 'Content-Type': undefined } })
    return data.ruta
  },
}

export default settingsService

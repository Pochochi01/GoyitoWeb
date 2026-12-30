import axios from 'axios'
import { trackRequestStart, trackRequestEnd } from '../version/pendingWork.js'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5001/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})

// Adjunta el JWT de localStorage en cada petición
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('goyito_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  // Escrituras en curso: evitan que una actualización recargue la página
  return trackRequestStart(config)
})

// Manejo global: si el servidor responde 401 limpia la sesión
api.interceptors.response.use(
  (res) => { trackRequestEnd(res.config); return res },
  (err) => {
    trackRequestEnd(err.config)
    if (err.response?.status === 401) {
      localStorage.removeItem('goyito_token')
      localStorage.removeItem('goyito_user')
    }
    return Promise.reject(err)
  }
)

export default api

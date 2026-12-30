import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import process from 'node:process'

/**
 * Versión del build.
 * Prioridad: APP_VERSION (la define deploy.sh) → hash corto del commit Git
 * → "dev". Se le suma un id de build para distinguir dos compilaciones del
 * mismo commit (p. ej. con cambios sin commitear en el VPS).
 * No incluye nada sensible: solo hash de commit y fecha de compilación.
 */
function resolveVersion() {
  let commit = 'nogit'
  try { commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { /* sin git */ }
  const builtAt = new Date().toISOString()
  const buildId = builtAt.replace(/[-:TZ.]/g, '').slice(0, 14)
  const version = process.env.APP_VERSION || `${commit}-${buildId}`
  return { version, commit, builtAt }
}

/**
 * Inyecta la versión en el bundle (__APP_VERSION__) y publica /version.json
 * junto a index.html. El frontend compara ambas para detectar despliegues.
 */
function appVersionPlugin() {
  const info = resolveVersion()
  return {
    name: 'app-version',
    config: () => ({ define: { __APP_VERSION__: JSON.stringify(info.version) } }),
    transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'app-version', content: info.version }, injectTo: 'head' }],
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ version: info.version, commit: info.commit, builtAt: info.builtAt, environment: 'production' }, null, 2),
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), appVersionPlugin()],
})

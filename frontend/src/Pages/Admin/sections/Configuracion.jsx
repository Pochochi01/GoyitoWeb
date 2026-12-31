/**
 * Configuración → Integraciones de pago → Mercado Pago
 *
 * - Admin general: credenciales de la app OAuth, conectar / desconectar /
 *   volver a vincular, verificar, auditoría.
 * - Admin de complejo: ve el estado y puede verificar la conexión (no puede
 *   cambiar la cuenta que recibe los cobros).
 * Ningún token ni secreto llega al navegador.
 */
import { useCallback, useEffect, useState } from 'react'
import { FiCheckCircle, FiAlertTriangle, FiXCircle, FiLink, FiRefreshCw, FiLogOut, FiShield, FiClock, FiKey, FiInfo } from 'react-icons/fi'
import integrationService from '../../../api/services/integrationService'
import { useAuth } from '../../../context/AuthContext.jsx'
import AdminModal from '../../../Components/Admin/AdminModal.jsx'
import Toast, { useToast } from '../../../Components/Shared/Toast.jsx'

const fmtDate = (d) => (d ? new Date(d).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' }) : '—')
const apiMsg = (e, fb) => e?.response?.data?.message || (e?.response ? fb : 'Sin conexión con el servidor')

const STATUS = {
  connected:          { label: 'Conectado',           cls: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300', Icon: FiCheckCircle },
  disconnected:       { label: 'No conectado',        cls: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',          Icon: FiXCircle },
  requires_reconnect: { label: 'Requiere reconexión', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', Icon: FiAlertTriangle },
  error:              { label: 'Error de conexión',   cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',          Icon: FiAlertTriangle },
}

const AUDIT_LABEL = {
  connect: 'Cuenta vinculada', disconnect: 'Cuenta desvinculada', app_config: 'Credenciales de la app actualizadas',
  refresh: 'Token renovado', refresh_failed: 'Renovación fallida', verify: 'Verificación', oauth_error: 'Error en la vinculación',
  oauth_cancelled: 'Vinculación cancelada', token_rejected: 'Token rechazado por MP',
}

const card = 'bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700'
const btn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-full text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-800 disabled:opacity-50 disabled:cursor-not-allowed'
const input = 'w-full px-4 min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-base sm:text-sm text-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary'

// Isotipo genérico (no se descargan logos externos); color de marca de MP.
const MpBadge = () => (
  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#009EE3] text-white shadow-sm" aria-hidden="true">
    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 12.5 7 8.5l3 2 2.5-2 3 2 4.5-2v6L16 17l-3-2.5L10 17l-3-2.5-4.5 2z"/>
    </svg>
  </span>
)

function Row({ label, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-4 py-2.5 border-b border-gray-100 dark:border-gray-700/70 last:border-0">
      <dt className="sm:w-48 shrink-0 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="min-w-0 text-sm text-gray-800 dark:text-gray-100 break-words">{children}</dd>
    </div>
  )
}

// ─── Credenciales de la aplicación (admin) ────────────────────
function AppCredentials({ app, encryptionReady, onSaved, showToast }) {
  const envManaged = app?.source === 'env'
  const [form, setForm] = useState({ clientId: app?.clientId || '', clientSecret: '', redirectUri: app?.redirectUri || '' })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { setForm(f => ({ ...f, clientId: app?.clientId || '', redirectUri: app?.redirectUri || '' })) }, [app?.clientId, app?.redirectUri])

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setSaving(true)
    try {
      const s = await integrationService.saveMercadoPagoApp(form)
      setForm(f => ({ ...f, clientSecret: '' }))
      onSaved(s); showToast('Credenciales guardadas')
    } catch (ex) { setErr(apiMsg(ex, 'No se pudieron guardar')) } finally { setSaving(false) }
  }

  return (
    <section className={`${card} p-5 sm:p-6`} aria-labelledby="mp-app">
      <div className="flex items-start gap-3">
        <FiKey className="mt-1 shrink-0 text-gray-400" size={18}/>
        <div className="min-w-0">
          <h3 id="mp-app" className="font-bold text-gray-900 dark:text-white">Aplicación OAuth de Mercado Pago</h3>
          <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">Datos de tu aplicación en el panel de desarrolladores de Mercado Pago. El Client Secret se guarda cifrado y nunca se vuelve a mostrar completo.</p>
        </div>
      </div>

      {envManaged ? (
        <dl className="mt-4">
          <Row label="Origen">Variables de entorno del servidor (recomendado)</Row>
          <Row label="Client ID">{app.clientId}</Row>
          <Row label="Client Secret"><span className="font-mono">{app.clientSecretHint}</span></Row>
          <Row label="Redirect URI"><span className="break-all">{app.redirectUri}</span></Row>
          <Row label="PKCE">{app.pkce ? 'Activado (S256)' : 'Desactivado'}</Row>
        </dl>
      ) : (
        <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2" noValidate>
          {!encryptionReady && (
            <p role="alert" className="sm:col-span-2 flex gap-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
              <FiAlertTriangle className="mt-0.5 shrink-0"/> Falta configurar INTEGRATIONS_ENC_KEY en el servidor. Sin esa clave no se pueden guardar secretos ni vincular la cuenta.
            </p>
          )}
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Client ID</span>
            <input className={input} inputMode="numeric" autoComplete="off" value={form.clientId} onChange={e => setForm({ ...form, clientId: e.target.value })} placeholder="1234567890123456"/>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Client Secret</span>
            <input className={input} type="password" autoComplete="new-password" value={form.clientSecret} onChange={e => setForm({ ...form, clientSecret: e.target.value })}
              placeholder={app?.clientSecretHint ? `Guardado ${app.clientSecretHint} — dejar vacío para conservar` : 'Pegá el Client Secret'}/>
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Redirect URI</span>
            <input className={input} type="url" autoComplete="off" value={form.redirectUri} onChange={e => setForm({ ...form, redirectUri: e.target.value })} placeholder="https://api.tudominio.com/api/integrations/mercadopago/callback"/>
            <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">Debe coincidir exactamente con la registrada en la aplicación de Mercado Pago.</span>
          </label>
          {err && <p role="alert" className="sm:col-span-2 text-sm text-red-600 dark:text-red-400">{err}</p>}
          <div className="sm:col-span-2 flex justify-end">
            <button type="submit" disabled={saving || !encryptionReady} className={`${btn} bg-gray-900 text-white hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200`}>
              {saving ? 'Guardando…' : 'Guardar credenciales'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

// ─── Módulo ───────────────────────────────────────────────────
export default function Configuracion() {
  const { user } = useAuth()
  const isOwner = user?.role === 'admin'
  const { toast, showToast } = useToast(4000)
  const [st, setSt] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState('')
  const [busy, setBusy] = useState('')            // 'connect' | 'verify' | 'disconnect'
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [banner, setBanner] = useState(null)      // resultado del callback
  const [audit, setAudit] = useState([])

  const load = useCallback(async () => {
    setLoadErr('')
    try {
      setSt(await integrationService.getMercadoPago())
      if (isOwner) integrationService.getMercadoPagoAudit().then(setAudit).catch(() => {})
    } catch (e) { setLoadErr(apiMsg(e, 'No se pudo cargar el estado')) } finally { setLoading(false) }
  }, [isOwner])

  useEffect(() => { load() }, [load])

  // Resultado de la vuelta desde Mercado Pago (?mp=connected|cancelled|error)
  useEffect(() => {
    const p = new URLSearchParams(window.location.search)
    const r = p.get('mp')
    if (!r) return
    const reasons = {
      invalid_state: 'La solicitud no es válida (posible intento de falsificación o pestaña antigua).',
      expired_state: 'La solicitud venció. Volvé a intentarlo.', replayed_state: 'La solicitud ya había sido utilizada.',
      invalid_grant: 'Mercado Pago rechazó el código de autorización.', network: 'No se pudo comunicar con Mercado Pago.',
      no_app: 'La aplicación OAuth no está configurada.',
    }
    setBanner(r === 'connected'
      ? { type: 'ok', text: 'MERCADO PAGO CONECTADO CORRECTAMENTE' }
      : r === 'cancelled'
        ? { type: 'warn', text: 'Cancelaste la autorización en Mercado Pago. No se realizó ningún cambio.' }
        : { type: 'error', text: `No se pudo vincular la cuenta. ${reasons[p.get('reason')] || 'Intentá de nuevo.'}` })
    // Limpia la URL para que un refresco no repita el mensaje
    p.delete('mp'); p.delete('reason')
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${p.toString() ? `?${p}` : ''}`)
  }, [])

  const connect = async () => {
    setBusy('connect')
    try { window.location.assign(await integrationService.connectMercadoPago()) }
    catch (e) { showToast(apiMsg(e, 'No se pudo iniciar la vinculación'), 'error'); setBusy('') }
  }
  const verify = async () => {
    setBusy('verify')
    try {
      const s = await integrationService.verifyMercadoPago(); setSt(s)
      showToast(s.status === 'connected' ? 'Conexión verificada correctamente' : 'La verificación encontró un problema', s.status === 'connected' ? 'success' : 'error')
      if (isOwner) integrationService.getMercadoPagoAudit().then(setAudit).catch(() => {})
    } catch (e) { showToast(apiMsg(e, 'No se pudo verificar'), 'error') } finally { setBusy('') }
  }
  const disconnect = async () => {
    setBusy('disconnect')
    try {
      setSt(await integrationService.disconnectMercadoPago()); setConfirmOpen(false); setBanner(null)
      showToast('Mercado Pago desconectado')
      integrationService.getMercadoPagoAudit().then(setAudit).catch(() => {})
    } catch (e) { showToast(apiMsg(e, 'No se pudo desconectar'), 'error') } finally { setBusy('') }
  }

  const status = STATUS[st?.status] || STATUS.disconnected
  const linked = st?.status === 'connected' || st?.status === 'error'
  const needsReconnect = st?.status === 'requires_reconnect'

  return (
    <div className="mx-auto max-w-4xl flex flex-col gap-5">
      <Toast toast={toast}/>
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-400">Configuración</p>
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">Integraciones de pago</h2>
      </header>

      {banner && (
        <div role="status" className={`flex items-start gap-3 rounded-2xl px-4 py-3 text-sm font-semibold
          ${banner.type === 'ok' ? 'bg-green-50 text-green-800 dark:bg-green-500/10 dark:text-green-300' : banner.type === 'warn' ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200' : 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'}`}>
          {banner.type === 'ok' ? <FiCheckCircle className="mt-0.5 shrink-0" size={18}/> : <FiAlertTriangle className="mt-0.5 shrink-0" size={18}/>}
          <span className="flex-1">{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-xs underline opacity-70 hover:opacity-100">Cerrar</button>
        </div>
      )}

      {/* ── Tarjeta Mercado Pago ── */}
      <section className={`${card} p-5 sm:p-6`} aria-labelledby="mp-title" aria-busy={loading}>
        <div className="flex flex-wrap items-center gap-4">
          <MpBadge/>
          <div className="min-w-0 flex-1">
            <h3 id="mp-title" className="text-lg font-bold text-gray-900 dark:text-white">Mercado Pago</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">Cuenta que recibe los cobros de la tienda y del POS</p>
          </div>
          {!loading && st && (
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${status.cls}`}>
              <status.Icon size={15}/> {status.label}
            </span>
          )}
        </div>

        {loading ? (
          <div className="mt-5 space-y-3" aria-hidden="true">
            {[0, 1, 2].map(i => <div key={i} className="h-5 rounded bg-gray-100 dark:bg-gray-700 animate-pulse"/>)}
          </div>
        ) : loadErr ? (
          <div role="alert" className="mt-5 flex flex-wrap items-center gap-3 text-sm text-red-600 dark:text-red-400">
            {loadErr}<button type="button" onClick={() => { setLoading(true); load() }} className="font-semibold underline">Reintentar</button>
          </div>
        ) : st?.migrated === false ? (
          <p role="alert" className="mt-5 rounded-xl bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
            Falta aplicar la migración <code>backend/database/mp_oauth_migration.sql</code> en el servidor.
          </p>
        ) : (
          <>
            {!linked && !needsReconnect && (
              <p className="mt-5 text-center text-base font-bold tracking-wide text-gray-700 dark:text-gray-200">MERCADO PAGO NO CONECTADO</p>
            )}
            {needsReconnect && (
              <p role="alert" className="mt-5 flex gap-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
                <FiAlertTriangle className="mt-0.5 shrink-0"/>
                <span><strong>REQUIERE RECONEXIÓN.</strong> Mercado Pago ya no acepta la autorización de la cuenta vinculada. {isOwner ? 'Volvé a vincularla para seguir cobrando con ella.' : 'Pedile al administrador general que la vuelva a vincular.'}</span>
              </p>
            )}

            <dl className="mt-4">
              {st?.account && (
                <Row label="Cuenta vinculada">
                  <span className="font-semibold">{st.account.nickname || `ID ${st.account.id}`}</span>
                  <span className="text-gray-500 dark:text-gray-400"> · ID {st.account.id}{st.account.emailHint ? ` · ${st.account.emailHint}` : ''}{st.account.liveMode === false ? ' · modo prueba' : ''}</span>
                </Row>
              )}
              {st?.linkedAt && <Row label="Fecha de vinculación">{fmtDate(st.linkedAt)}</Row>}
              {linked && st?.tokenExpiresAt && <Row label="Autorización vigente hasta"><span className="inline-flex items-center gap-1.5"><FiClock size={13}/>{fmtDate(st.tokenExpiresAt)} <span className="text-gray-500 dark:text-gray-400">(se renueva sola)</span></span></Row>}
              {st?.lastVerifiedAt && <Row label="Última verificación">{fmtDate(st.lastVerifiedAt)}</Row>}
              {st?.lastError && <Row label="Último error"><span className="text-red-600 dark:text-red-400">{st.lastError}</span> <span className="text-gray-500">({fmtDate(st.lastErrorAt)})</span></Row>}
              <Row label="Cobros usan">
                {st?.usingSource === 'oauth' ? 'La cuenta vinculada por OAuth'
                  : st?.usingSource === 'env' ? <span className="inline-flex items-start gap-1.5"><FiInfo className="mt-0.5 shrink-0" size={14}/>El token configurado en el servidor (.env). Vinculá la cuenta para gestionarla desde aquí.</span>
                  : <span className="text-red-600 dark:text-red-400">Ninguna credencial: los pagos con Mercado Pago no están disponibles</span>}
              </Row>
            </dl>

            <div className="mt-5 flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end gap-2">
              {linked && (
                <button type="button" onClick={verify} disabled={!!busy} className={`${btn} border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700`}>
                  <FiRefreshCw size={15} className={busy === 'verify' ? 'animate-spin' : ''}/> Verificar conexión
                </button>
              )}
              {isOwner && (linked || needsReconnect) && (
                <button type="button" onClick={() => setConfirmOpen(true)} disabled={!!busy} className={`${btn} border border-red-200 dark:border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10`}>
                  <FiLogOut size={15}/> Desconectar Mercado Pago
                </button>
              )}
              {isOwner && (
                <button type="button" onClick={connect} disabled={!!busy || !st?.appConfigured || !st?.encryptionReady}
                  className={`${btn} bg-[#009EE3] text-white hover:bg-[#008ACB]`}>
                  <FiLink size={15}/> {busy === 'connect' ? 'Redirigiendo…' : linked || needsReconnect ? 'Volver a vincular' : 'Conectar con Mercado Pago'}
                </button>
              )}
            </div>
            {isOwner && (!st?.appConfigured || !st?.encryptionReady) && (
              <p className="mt-2 text-right text-xs text-gray-500 dark:text-gray-400">
                {!st?.encryptionReady ? 'Falta INTEGRATIONS_ENC_KEY en el servidor.' : 'Cargá primero las credenciales de la aplicación OAuth.'}
              </p>
            )}
            {!isOwner && (
              <p className="mt-3 flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                <FiShield className="mt-0.5 shrink-0" size={13}/> Solo el administrador general puede cambiar la cuenta que recibe los cobros.
              </p>
            )}
          </>
        )}
      </section>

      {isOwner && st?.migrated !== false && st?.app && (
        <AppCredentials app={st.app} encryptionReady={st.encryptionReady} onSaved={setSt} showToast={showToast}/>
      )}

      {isOwner && audit.length > 0 && (
        <section className={`${card} p-5 sm:p-6`} aria-labelledby="mp-audit">
          <h3 id="mp-audit" className="font-bold text-gray-900 dark:text-white">Actividad reciente</h3>
          <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-700/70">
            {audit.slice(0, 15).map(a => (
              <li key={a.id} className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-4 py-2.5 text-sm">
                <span className="sm:w-40 shrink-0 text-xs text-gray-500 dark:text-gray-400 tabular-nums">{fmtDate(a.created_at)}</span>
                <span className="min-w-0 text-gray-800 dark:text-gray-100">
                  <strong className="font-semibold">{AUDIT_LABEL[a.action] || a.action}</strong>
                  {a.username && <span className="text-gray-500 dark:text-gray-400"> · {a.username}</span>}
                  {a.detail && <span className="block text-xs text-gray-500 dark:text-gray-400 break-words">{a.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {confirmOpen && (
        <AdminModal title="¿Desconectar Mercado Pago?" onClose={() => setConfirmOpen(false)} busy={busy === 'disconnect'}
          footer={(
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button type="button" onClick={() => setConfirmOpen(false)} disabled={busy === 'disconnect'} className={`${btn} border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200`}>Cancelar</button>
              <button type="button" onClick={disconnect} disabled={busy === 'disconnect'} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>{busy === 'disconnect' ? 'Desconectando…' : 'Sí, desconectar'}</button>
            </div>
          )}>
          <div className="space-y-3 text-sm text-gray-600 dark:text-gray-300">
            <p>Se borrarán las credenciales guardadas de la cuenta <strong>{st?.account?.nickname || st?.account?.id}</strong>. Los pagos y órdenes existentes no se modifican.</p>
            <p>{st?.usingSource === 'oauth' && 'Después de desconectar, '}{'los nuevos cobros usarán el token del servidor (.env) si existe; si no, Mercado Pago quedará deshabilitado como medio de pago.'}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">Para revocar también el permiso desde Mercado Pago, el titular puede hacerlo en su cuenta: Seguridad → Aplicaciones conectadas.</p>
          </div>
        </AdminModal>
      )}
    </div>
  )
}

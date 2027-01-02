import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { FiArrowLeft, FiRefreshCw, FiShoppingBag, FiDollarSign, FiUsers, FiTrendingUp } from 'react-icons/fi'
import posService from '../../api/services/posService'
import DarkMode   from '../../Components/NavBar/DarkMode.jsx'
import POSReceipt from './POSReceipt.jsx'

const fmt = (n) => Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })

const KpiCard = ({ title, value, icon, color = 'text-primary', bg = 'bg-primary/10' }) => (
  <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-4 flex items-center gap-4">
    <div className={`w-11 h-11 rounded-xl ${bg} flex items-center justify-center ${color} flex-shrink-0`}>
      {icon}
    </div>
    <div>
      <p className="text-xs text-gray-400 font-medium">{title}</p>
      <p className={`text-xl font-bold ${color}`}>{value}</p>
    </div>
  </div>
)

export default function POSReports() {
  const [fecha,   setFecha]   = useState(new Date().toISOString().split('T')[0])
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(true)
  const [sales,   setSales]   = useState([])
  const [selected,setSelected]= useState(null)
  const [detailErr, setDetailErr] = useState('')
  const [cancelAsk, setCancelAsk] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [cancelErr, setCancelErr] = useState('')

  const branch = (() => {
    try { return JSON.parse(localStorage.getItem('pos_branch')) } catch { return null }
  })()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { fecha }
      if (branch?.id) params.sucursal_id = branch.id
      const [report, salesData] = await Promise.all([
        posService.getReports(params),
        posService.getSales(params),
      ])
      setData(report)
      setSales(salesData)
    } catch { /* silencioso */ }
    finally { setLoading(false) }
  }, [fecha, branch?.id])

  useEffect(() => { load() }, [load])

  const loadDetail = async (id) => {
    try {
      const detail = await posService.getSaleById(id)
      setDetailErr('')
      setSelected(detail)
    } catch { setDetailErr('No se pudo abrir el ticket. Reintentá.') }
  }

  const doCancel = async () => {
    if (canceling) return
    setCanceling(true); setCancelErr('')
    try {
      const updated = await posService.cancelSale(selected.id)
      setSelected(updated); setCancelAsk(false)
      load()                                                   // refresca KPIs y listado
    } catch (e) {
      if (e.response?.data?.code === 'already_cancelled') { setCancelAsk(false); loadDetail(selected.id); load() }
      else setCancelErr(e.response?.status < 500 && e.response?.data?.message ? e.response.data.message : 'No se pudo anular la venta. Reintentá.')
    } finally { setCanceling(false) }
  }

  const kpis = data?.kpis        || {}
  const byPay = data?.byPayment  || []
  const topP  = data?.topProducts|| []

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-900">
      {/* Header */}
      <header className="bg-gray-900 text-white px-4 py-3 flex items-center gap-3">
        <Link to="/pos" className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors">
          <FiArrowLeft size={18}/>
        </Link>
        <span className="font-bold text-sm text-white">Reportes del día</span>
        {branch && <span className="text-xs text-gray-400 ml-1">— {branch.nombre}</span>}
        <div className="ml-auto flex items-center gap-3">
          <DarkMode />
          <input type="date" value={fecha} onChange={e => setFecha(e.target.value)}
            className="text-xs bg-gray-800 border border-gray-700 text-white rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary"/>
          <button onClick={load} disabled={loading} className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-50">
            <FiRefreshCw size={16} className={loading ? 'animate-spin' : ''}/>
          </button>
        </div>
      </header>

      <div className="p-4 max-w-5xl mx-auto flex flex-col gap-5">
        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard title="Ventas del día"    value={Number(kpis.total_ventas||0)}
            icon={<FiShoppingBag size={18}/>}  color="text-primary"    bg="bg-primary/10"/>
          <KpiCard title="Ingresos"          value={`$${fmt(kpis.ingresos)}`}
            icon={<FiDollarSign size={18}/>}   color="text-green-600"  bg="bg-green-100 dark:bg-green-900/30"/>
          <KpiCard title="Ticket promedio"   value={`$${fmt(kpis.ticket_promedio)}`}
            icon={<FiUsers size={18}/>}        color="text-blue-600"   bg="bg-blue-100 dark:bg-blue-900/30"/>
          <KpiCard title="Canceladas"        value={Number(kpis.canceladas||0)}
            icon={<FiTrendingUp size={18}/>}   color="text-orange-500" bg="bg-orange-100 dark:bg-orange-900/30"/>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Métodos de pago */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700">
              <h3 className="font-bold text-sm text-gray-800 dark:text-white">Métodos de pago</h3>
            </div>
            {byPay.length ? (
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-700/40">
                  <tr>
                    {['Método','Cantidad','Total'].map(h => (
                      <th key={h} className="text-left px-4 py-2.5 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-gray-700">
                  {byPay.map(p => (
                    <tr key={p.metodo_pago} className="hover:bg-gray-50 dark:hover:bg-gray-700/20">
                      <td className="px-4 py-2.5 font-semibold text-gray-800 dark:text-white">{p.metodo_pago}</td>
                      <td className="px-4 py-2.5 text-gray-500">{p.cantidad}</td>
                      <td className="px-4 py-2.5 font-bold text-green-600">${fmt(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-center py-8 text-sm text-gray-400">Sin ventas para esta fecha</p>
            )}
          </div>

          {/* Top productos */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700">
              <h3 className="font-bold text-sm text-gray-800 dark:text-white">Productos más vendidos</h3>
            </div>
            {topP.length ? (
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-700/40">
                  <tr>
                    {['Producto','Unidades','Ingresos'].map(h => (
                      <th key={h} className="text-left px-4 py-2.5 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-gray-700">
                  {topP.map((p,i) => (
                    <tr key={i} className="hover:bg-gray-50 dark:hover:bg-gray-700/20">
                      <td className="px-4 py-2.5 font-semibold text-gray-800 dark:text-white text-xs leading-tight">{p.titulo}</td>
                      <td className="px-4 py-2.5 font-bold text-primary">{p.unidades}</td>
                      <td className="px-4 py-2.5 text-green-600 font-semibold">${fmt(p.ingresos)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-center py-8 text-sm text-gray-400">Sin datos</p>
            )}
          </div>
        </div>

        {/* Listado de ventas */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700">
            <h3 className="font-bold text-sm text-gray-800 dark:text-white">Ventas del día ({sales.length})</h3>
            {detailErr && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{detailErr}</p>}
          </div>
          {sales.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-700/40">
                  <tr>
                    {['#','Hora','Cliente','Ítems','Pago','Estado','Total',''].map(h => (
                      <th key={h} className="text-left px-4 py-2.5 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-gray-700">
                  {sales.map(s => (
                    <tr key={s.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/20 transition-colors">
                      <td className="px-4 py-2.5 font-mono text-xs text-gray-500">#{s.id}</td>
                      <td className="px-4 py-2.5 text-gray-500 text-xs">{s.created_at ? new Date(s.created_at).toLocaleTimeString() : '—'}</td>
                      <td className="px-4 py-2.5 text-gray-700 dark:text-gray-300">{s.cliente_nombre || '—'}</td>
                      <td className="px-4 py-2.5 text-gray-500">{s.items_count}</td>
                      <td className="px-4 py-2.5 text-gray-500 text-xs">{s.metodo_pago}</td>
                      <td className="px-4 py-2.5">
                        <span className={`text-xs px-2 py-0.5 rounded-full font-semibold
                          ${s.estado==='Pagada'?'bg-green-100 text-green-700':s.estado==='Cancelada'?'bg-red-100 text-red-600':'bg-yellow-100 text-yellow-700'}`}>
                          {s.estado}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-bold text-gray-800 dark:text-white">${fmt(s.total)}</td>
                      <td className="px-4 py-2.5">
                        <button onClick={() => loadDetail(s.id)}
                          className="min-h-[36px] px-2 text-xs text-primary hover:underline font-semibold whitespace-nowrap">
                          Ver ticket
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-center py-10 text-sm text-gray-400">Sin ventas para esta fecha</p>
          )}
        </div>
      </div>

      {/* Ticket de la venta (solo lectura: reimprimir no crea ventas) */}
      {selected && (
        <POSReceipt
          sale={selected}
          mode="reprint"
          onClose={() => { setSelected(null); setCancelAsk(false) }}
          onCancel={selected.estado !== 'Cancelada' ? () => setCancelAsk(true) : undefined}
          canceling={canceling}
        />
      )}
      {selected && cancelAsk && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50">
          <div role="alertdialog" aria-modal="true" aria-labelledby="cancel-title" className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-900 p-5 shadow-2xl">
            <p id="cancel-title" className="font-bold text-gray-900 dark:text-white">¿Anular la venta #{selected.id}?</p>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">Se devolverá al stock lo vendido y la venta quedará como <b>Cancelada</b>. No se puede deshacer.</p>
            {cancelErr && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{cancelErr}</p>}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setCancelAsk(false)} disabled={canceling} className="min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-600 text-sm font-semibold text-gray-700 dark:text-gray-200">Volver</button>
              <button type="button" onClick={doCancel} disabled={canceling} className="min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-60">{canceling ? 'Anulando…' : 'Sí, anular'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

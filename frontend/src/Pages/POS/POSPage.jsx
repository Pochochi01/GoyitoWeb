import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  FiSearch, FiPlus, FiMinus, FiTrash2, FiUser, FiLogOut,
  FiBarChart2, FiShoppingCart, FiX, FiPercent, FiHome,
  FiChevronUp, FiAlertCircle, FiRefreshCw, FiMapPin,
} from 'react-icons/fi'
import { useAuth }  from '../../context/AuthContext.jsx'
import posService   from '../../api/services/posService'
import { toUrl }    from '../../api/services/productService'
import POSReceipt   from './POSReceipt.jsx'
import DarkMode     from '../../Components/NavBar/DarkMode.jsx'
import ProductImage from '../../Components/Shared/ProductImage.jsx'
import logo         from '../../assets/logo/logo.png'

const METODOS = ['Efectivo', 'Tarjeta Cred', 'Débito', 'Transferencia', 'MercadoPago']

// ─── Helpers ─────────────────────────────────────────────────
// (cálculos sin cambios respecto de la versión anterior)
const calcItemTotal = (i) => +(i.precio_unit * i.cantidad).toFixed(2)
const calcSubtotal  = (cart) => cart.reduce((s, i) => s + calcItemTotal(i), 0)
const finalPriceOf  = (p) => p.discount > 0
  ? +(p.price * (1 - p.discount / 100)).toFixed(2)
  : +p.price
const money = (n) => `${Number(n).toLocaleString()}`
// Clave única por operación de cobro: si se reintenta (doble clic, red caída,
// timeout) el servidor devuelve la MISMA venta en vez de registrar otra.
const newOpKey = () => (globalThis.crypto?.randomUUID?.() ||
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`)

// Táctil: sin destello gris, sin retardo de doble-tap, sin seleccionar texto
// al mantener presionado. El hover solo aplica con mouse (sin "hover pegado").
const TAP = 'touch-manipulation select-none [-webkit-tap-highlight-color:transparent]'
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900'
// 16px en móvil: iOS no hace zoom al enfocar
const INPUT = 'w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-base sm:text-sm text-gray-800 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-shadow'

// ─── Logo ─────────────────────────────────────────────────────
// Logo oficial (assets/logo/logo.png): globo azul sobre círculo blanco, se
// lee igual en fondo claro u oscuro. Proporción ~1:1 respetada.
function Brand({ size = 'h-9 w-9' }) {
  return (
    <img src={logo} alt="ZolImportados" width={1054} height={1006}
      className={`${size} shrink-0 rounded-full bg-white object-contain ring-1 ring-black/5 dark:ring-white/10`}/>
  )
}

// ─── Selector de sucursal ─────────────────────────────────────
function BranchSelector({ branches, onSelect }) {
  return (
    <div className="min-h-[100dvh] bg-gray-100 dark:bg-gray-950 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-xl ring-1 ring-black/5 dark:ring-white/10 p-6 sm:p-8 w-full max-w-sm">
        <div className="flex flex-col items-center text-center">
          <Brand size="h-16 w-16"/>
          <h1 className="mt-4 text-xl font-bold text-gray-900 dark:text-white">Seleccionar sucursal</h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Elegí tu punto de venta para comenzar</p>
        </div>
        <div className="mt-6 flex flex-col gap-2.5">
          {branches.length === 0 && (
            <div className="flex flex-col gap-2.5" aria-hidden="true">
              {[0, 1].map(i => <div key={i} className="h-16 rounded-2xl bg-gray-100 dark:bg-gray-800 animate-pulse"/>)}
            </div>
          )}
          {branches.map(b => (
            <button key={b.id} type="button" onClick={() => onSelect(b)}
              className={`${TAP} ${FOCUS} w-full min-h-[56px] py-3 px-4 rounded-2xl border border-gray-200 dark:border-gray-700 text-left flex items-start gap-3
                transition-colors [@media(hover:hover)]:hover:border-primary [@media(hover:hover)]:hover:bg-primary/5 active:bg-primary/10`}>
              <FiMapPin className="mt-0.5 shrink-0 text-primary" size={16}/>
              <span className="min-w-0">
                <span className="block font-semibold text-gray-900 dark:text-white">{b.nombre}</span>
                {b.direccion && <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">{b.direccion}</span>}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ─── Tarjeta de producto ─────────────────────────────────────
function ProductCard({ product, qtyInCart, onAdd, eager }) {
  const finalPrice = finalPriceOf(product)
  const lowStock = product.stock !== undefined && product.stock <= 5
  return (
    <button type="button" onClick={() => onAdd(product)}
      aria-label={`Agregar ${product.title}, ${money(finalPrice)}${qtyInCart ? `, ${qtyInCart} en el ticket` : ''}`}
      className={`${TAP} ${FOCUS} group relative flex flex-col text-left rounded-2xl overflow-hidden bg-white dark:bg-gray-800/80
        ring-1 ring-gray-200/80 dark:ring-white/10 shadow-sm transition-[box-shadow,transform] duration-150 ease-out
        [@media(hover:hover)]:hover:shadow-md [@media(hover:hover)]:hover:ring-primary/40 active:scale-[0.97]
        ${qtyInCart ? 'ring-2 !ring-primary' : ''}`}>
      <ProductImage src={toUrl(product.image)} alt="" variant="tile" ratio="aspect-[4/3]" eager={eager}>
        {product.discount > 0 && (
          <span className="absolute left-2 top-2 rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
            -{product.discount}%
          </span>
        )}
        {qtyInCart > 0 && (
          <span className="absolute right-2 top-2 grid min-w-[26px] h-[26px] place-items-center rounded-full bg-primary px-1.5 text-xs font-bold text-white shadow">
            {qtyInCart}
          </span>
        )}
      </ProductImage>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="text-[13px] font-semibold leading-snug text-gray-800 dark:text-gray-100 line-clamp-2 min-h-[2.6em] [overflow-wrap:anywhere]">
          {product.title}
        </p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-1">
          <div className="min-w-0">
            {product.discount > 0 && (
              <p className="text-[11px] leading-none text-gray-400 line-through">{money(product.price)}</p>
            )}
            <p className="text-base font-bold leading-tight text-gray-900 dark:text-white tabular-nums truncate">{money(finalPrice)}</p>
          </div>
          <span aria-hidden="true"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary transition-colors
              [@media(hover:hover)]:group-hover:bg-primary [@media(hover:hover)]:group-hover:text-white">
            <FiPlus size={18}/>
          </span>
        </div>
        {product.stock !== undefined && (
          <p className={`text-[11px] font-medium ${lowStock ? 'text-orange-600 dark:text-orange-400' : 'text-gray-400'}`}>
            {lowStock ? `Últimas ${product.stock} u.` : `Stock: ${product.stock}`}
          </p>
        )}
      </div>
    </button>
  )
}

function ProductSkeleton() {
  return (
    <div aria-hidden="true" className="rounded-2xl overflow-hidden bg-white dark:bg-gray-800/80 ring-1 ring-gray-200/80 dark:ring-white/10">
      <div className="aspect-[4/3] bg-gray-100 dark:bg-gray-700/60 animate-pulse"/>
      <div className="p-3 space-y-2">
        <div className="h-3 w-4/5 rounded bg-gray-100 dark:bg-gray-700/60 animate-pulse"/>
        <div className="h-3 w-1/2 rounded bg-gray-100 dark:bg-gray-700/60 animate-pulse"/>
        <div className="h-5 w-1/3 rounded bg-gray-100 dark:bg-gray-700/60 animate-pulse"/>
      </div>
    </div>
  )
}

// ─── Item del carrito ─────────────────────────────────────────
function CartItem({ item, onQty, onRemove }) {
  const qtyBtn = `${TAP} ${FOCUS} grid h-9 w-9 place-items-center rounded-lg bg-gray-100 dark:bg-gray-700/70 text-gray-700 dark:text-gray-200 transition-colors [@media(hover:hover)]:hover:bg-primary/10 [@media(hover:hover)]:hover:text-primary active:bg-primary/20`
  return (
    <li className="flex items-center gap-3 py-3 border-b border-gray-100 dark:border-gray-700/70 last:border-0">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold leading-snug text-gray-800 dark:text-white line-clamp-2 [overflow-wrap:anywhere]">
          {item.nombre_producto}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">{money(item.precio_unit)} c/u</p>
      </div>
      <div className="flex items-center gap-1 shrink-0" role="group" aria-label={`Cantidad de ${item.nombre_producto}`}>
        <button type="button" onClick={() => onQty(item.producto_id, item.cantidad - 1)} className={qtyBtn}
          aria-label={item.cantidad === 1 ? `Quitar ${item.nombre_producto}` : 'Restar uno'}>
          <FiMinus size={14}/>
        </button>
        <span className="w-8 text-center text-sm font-bold tabular-nums text-gray-900 dark:text-white" aria-live="polite">{item.cantidad}</span>
        <button type="button" onClick={() => onQty(item.producto_id, item.cantidad + 1)} className={qtyBtn} aria-label="Sumar uno">
          <FiPlus size={14}/>
        </button>
      </div>
      <div className="w-20 shrink-0 flex flex-col items-end gap-1">
        <span className="text-sm font-bold tabular-nums text-gray-900 dark:text-white">{money(calcItemTotal(item))}</span>
        <button type="button" onClick={() => onRemove(item.producto_id)} aria-label={`Eliminar ${item.nombre_producto}`}
          className={`${TAP} ${FOCUS} -mr-1.5 p-1.5 rounded-lg text-gray-400 transition-colors [@media(hover:hover)]:hover:text-red-500 active:text-red-600`}>
          <FiTrash2 size={14}/>
        </button>
      </div>
    </li>
  )
}

// ─── Buscador de clientes ─────────────────────────────────────
function CustomerSearch({ value, onSelect, onClear }) {
  const [query,   setQuery]   = useState('')
  const [results, setResults] = useState([])
  const [open,    setOpen]    = useState(false)
  const ref = useRef()

  const search = useCallback(async (q) => {
    if (!q.trim()) { setResults([]); return }
    try { setResults(await posService.searchCustomers(q)) } catch { setResults([]) }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => search(query), 300)
    return () => clearTimeout(t)
  }, [query, search])

  useEffect(() => {
    const handler = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  if (value) return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-blue-50 dark:bg-blue-500/10 px-3 min-h-[44px]">
      <div className="flex items-center gap-2 min-w-0">
        <FiUser size={15} className="shrink-0 text-blue-500"/>
        <span className="truncate text-sm font-semibold text-blue-700 dark:text-blue-300">{value.nombre}</span>
      </div>
      <button type="button" onClick={onClear} aria-label="Quitar cliente"
        className={`${TAP} ${FOCUS} -mr-1 p-2 rounded-lg text-blue-400 [@media(hover:hover)]:hover:text-blue-700`}>
        <FiX size={16}/>
      </button>
    </div>
  )

  return (
    <div ref={ref} className="relative">
      <label className="relative block">
        <span className="sr-only">Buscar cliente</span>
        <FiUser size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
        <input value={query} onChange={e => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          placeholder="Cliente (opcional)"
          data-pending-ignore
          className={`${INPUT} pl-9 pr-3 min-h-[44px]`}/>
      </label>
      {open && results.length > 0 && (
        <div className="absolute bottom-full mb-1 lg:bottom-auto lg:top-full lg:mt-1 lg:mb-0 w-full z-30 max-h-48 overflow-y-auto
          rounded-xl bg-white dark:bg-gray-800 shadow-xl ring-1 ring-black/5 dark:ring-white/10">
          {results.map(c => (
            <button key={c.id} type="button" onClick={() => { onSelect(c); setQuery(''); setOpen(false) }}
              className={`${TAP} w-full text-left px-3 py-2.5 transition-colors [@media(hover:hover)]:hover:bg-gray-50 dark:[@media(hover:hover)]:hover:bg-gray-700 active:bg-gray-100`}>
              <p className="text-sm font-semibold text-gray-800 dark:text-white truncate">{c.nombre}</p>
              {c.email && <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{c.email}</p>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Componente principal ─────────────────────────────────────
export default function POSPage() {
  const { user, logout } = useAuth()
  const navigate         = useNavigate()

  // Sucursal
  const [branch,    setBranch]    = useState(() => {
    try { return JSON.parse(localStorage.getItem('pos_branch')) } catch { return null }
  })
  const [branches,  setBranches]  = useState([])

  // Productos
  const [products,  setProducts]  = useState([])
  const [query,     setQuery]     = useState('')
  const [catFilter, setCatFilter] = useState('Todos')
  const [categories,setCategories]= useState(['Todos'])
  const [loadingP,  setLoadingP]  = useState(false)
  const [loadError, setLoadError] = useState(false)

  // Carrito
  const [cart,      setCart]      = useState([])
  const [customer,  setCustomer]  = useState(null)
  const [descuento, setDescuento] = useState(0)
  const [metodo,    setMetodo]    = useState('Efectivo')

  // Venta
  const [selling,   setSelling]   = useState(false)
  const sellingRef = useRef(false)              // guarda síncrona contra doble clic
  const opKeyRef   = useRef(newOpKey())         // se renueva solo al empezar otra venta
  const [recibido,  setRecibido]  = useState('') // efectivo entregado por el cliente
  const [receipt,   setReceipt]   = useState(null)
  const [error,     setError]     = useState('')

  // Ticket en móvil/tablet (hoja inferior)
  const [sheetOpen, setSheetOpen] = useState(false)
  const searchRef = useRef(null)

  // Clock
  const [clock, setClock] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  // Cargar sucursales si no tiene asignada
  useEffect(() => {
    if (!branch) posService.getBranches().then(setBranches).catch(() => {})
  }, [branch])

  const selectBranch = (b) => {
    setBranch(b)
    localStorage.setItem('pos_branch', JSON.stringify(b))
  }

  // Cargar productos (descarta respuestas de búsquedas anteriores)
  const reqId = useRef(0)
  const loadProducts = useCallback(async (q = '') => {
    const id = ++reqId.current
    setLoadingP(true)
    try {
      const data = await posService.searchProducts(q)
      if (id !== reqId.current) return
      setProducts(data)
      setLoadError(false)
      const cats = ['Todos', ...new Set(data.map(p => p.category).filter(Boolean))]
      setCategories(cats)
      return data
    } catch {
      if (id === reqId.current) setLoadError(true)
    } finally {
      if (id === reqId.current) setLoadingP(false)
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => loadProducts(query), query ? 300 : 0)
    return () => clearTimeout(t)
  }, [query, loadProducts])

  // Si la categoría elegida ya no existe en los resultados, volver a "Todos"
  useEffect(() => {
    if (!categories.includes(catFilter)) setCatFilter('Todos')
  }, [categories, catFilter])

  // Filtro por categoría
  const visibleProducts = catFilter === 'Todos'
    ? products
    : products.filter(p => p.category === catFilter)

  // ── Carrito actions ─────────────────────────────────────────
  const addToCart = (product) => {
    const finalPrice = finalPriceOf(product)

    setCart(prev => {
      const existing = prev.find(i => i.producto_id === product.id)
      if (existing) {
        return prev.map(i => i.producto_id === product.id
          ? { ...i, cantidad: i.cantidad + 1 } : i)
      }
      return [...prev, {
        producto_id:    product.id,
        nombre_producto:product.title,
        precio_unit:    finalPrice,
        cantidad:       1,
      }]
    })
    setError('')
  }

  const updateQty = (id, qty) => {
    if (qty < 1) return removeFromCart(id)
    setCart(prev => prev.map(i => i.producto_id === id ? { ...i, cantidad: qty } : i))
  }

  const removeFromCart = (id) => setCart(prev => prev.filter(i => i.producto_id !== id))
  const clearCart      = () => { setCart([]); setCustomer(null); setDescuento(0); setMetodo('Efectivo'); setRecibido(''); opKeyRef.current = newOpKey() }

  const qtyById = useMemo(() => Object.fromEntries(cart.map(i => [i.producto_id, i.cantidad])), [cart])
  const units   = cart.reduce((s, i) => s + i.cantidad, 0)

  // Lector de código de barras / Enter: si hay coincidencia exacta de código
  // (o un único resultado) se agrega directo y se limpia para el próximo.
  const onSearchEnter = async (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const q = query.trim()
    if (!q) return
    const data = (await loadProducts(q)) || []
    const exact = data.find(p => p.barcode && String(p.barcode) === q)
    const pick = exact || (data.length === 1 ? data[0] : null)
    if (pick) { addToCart(pick); setQuery('') }
  }

  // ── Totales ─────────────────────────────────────────────────
  const subtotal = calcSubtotal(cart)
  const descVal  = +(subtotal * descuento / 100).toFixed(2)
  const total    = +(subtotal - descVal).toFixed(2)
  const recibidoNum = recibido === '' ? null : Number(recibido)
  const vuelto      = metodo === 'Efectivo' && recibidoNum != null ? +(recibidoNum - total).toFixed(2) : null
  const cashShort   = metodo === 'Efectivo' && recibidoNum != null && recibidoNum < total

  // ── Cobrar ──────────────────────────────────────────────────
  const handleCobrar = async () => {
    if (sellingRef.current) return                                  // ya hay un cobro en curso
    if (!cart.length) { setError('El carrito está vacío'); return }
    if (cashShort) { setError('El importe recibido es menor al total'); return }
    sellingRef.current = true
    setSelling(true)
    setError('')
    try {
      const sale = await posService.createSale({
        items:           cart.map(({ producto_id, nombre_producto, precio_unit, cantidad }) => ({ producto_id, nombre_producto, precio_unit, cantidad })),
        metodo_pago:     metodo,
        cliente_id:      customer?.id || null,
        descuento,
        sucursal_id:     branch?.id || null,
        monto_recibido:  metodo === 'Efectivo' && recibidoNum != null ? recibidoNum : null,
        idempotency_key: opKeyRef.current,
      })
      setReceipt(sale)
      setSheetOpen(false)
      loadProducts(query)                                           // stock actualizado en pantalla
    } catch (e) {
      // El carrito se conserva; reintentar usa la misma clave → nunca duplica
      const status = e.response?.status
      setError(status >= 500 || !e.response
        ? 'No se pudo confirmar la venta. Revisá la conexión y volvé a intentar: no se duplicará.'
        : (e.response?.data?.message || 'No se pudo registrar la venta'))
      if (e.response?.data?.code === 'insufficient_stock') loadProducts(query)
    } finally {
      sellingRef.current = false
      setSelling(false)
    }
  }

  const handleLogout = () => { logout(); navigate('/login') }

  // Hoja del ticket: Escape cierra y se bloquea el scroll de fondo
  useEffect(() => {
    if (!sheetOpen) return
    const onKey = (e) => { if (e.key === 'Escape') setSheetOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheetOpen])

  // ── Branch selector ─────────────────────────────────────────
  if (!branch) return <BranchSelector branches={branches} onSelect={selectBranch}/>

  const iconBtn = `${TAP} ${FOCUS} grid h-10 w-10 place-items-center rounded-xl text-gray-300 transition-colors [@media(hover:hover)]:hover:text-white [@media(hover:hover)]:hover:bg-white/10 active:bg-white/15`

  // Panel del ticket (mismo contenido en el lateral de escritorio y en la hoja móvil)
  const ticket = (
    <>
      <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700/70 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold text-gray-900 dark:text-white">
          <FiShoppingCart size={18} className="text-primary"/>
          Ticket
          <span className="rounded-full bg-gray-100 dark:bg-gray-700 px-2 py-0.5 text-xs font-semibold text-gray-600 dark:text-gray-300 tabular-nums">
            {cart.length} ítem{cart.length !== 1 ? 's' : ''}
          </span>
        </h2>
        <div className="flex items-center gap-1">
          {cart.length > 0 && (
            <button type="button" onClick={clearCart}
              className={`${TAP} ${FOCUS} px-3 min-h-[36px] rounded-lg text-sm font-medium text-gray-500 transition-colors [@media(hover:hover)]:hover:text-red-500 [@media(hover:hover)]:hover:bg-red-50 dark:[@media(hover:hover)]:hover:bg-red-500/10`}>
              Vaciar
            </button>
          )}
          <button type="button" onClick={() => setSheetOpen(false)} aria-label="Cerrar ticket"
            className={`${TAP} ${FOCUS} lg:hidden grid h-9 w-9 place-items-center rounded-lg text-gray-400 [@media(hover:hover)]:hover:text-gray-700`}>
            <FiX size={18}/>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4">
        {cart.length === 0 ? (
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 text-center text-gray-400 dark:text-gray-500">
            <FiShoppingCart size={30} className="opacity-40"/>
            <p className="text-sm">Tocá un producto para agregarlo</p>
          </div>
        ) : (
          <ul>
            {cart.map(item => (
              <CartItem key={item.producto_id} item={item} onQty={updateQty} onRemove={removeFromCart}/>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-gray-100 dark:border-gray-700/70 p-4 flex flex-col gap-3 bg-white dark:bg-gray-900 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <CustomerSearch value={customer} onSelect={setCustomer} onClear={() => setCustomer(null)}/>

        <label className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400 shrink-0">
            <FiPercent size={14}/> Descuento
          </span>
          <input type="number" inputMode="decimal" min={0} max={100} value={descuento}
            onChange={e => setDescuento(Math.min(100, Math.max(0, +e.target.value)))}
            onFocus={e => e.target.select()}
            data-pending-ignore
            aria-label="Descuento en porcentaje"
            className={`${INPUT} px-3 min-h-[44px] text-right tabular-nums`}/>
        </label>

        <div className="rounded-xl bg-gray-50 dark:bg-gray-800 px-4 py-3 text-sm space-y-1.5">
          <div className="flex justify-between text-gray-500 dark:text-gray-400">
            <span>Subtotal</span><span className="tabular-nums">{money(subtotal)}</span>
          </div>
          {descuento > 0 && (
            <div className="flex justify-between text-orange-600 dark:text-orange-400">
              <span>Descuento {descuento}%</span><span className="tabular-nums">-{money(descVal)}</span>
            </div>
          )}
          <div className="flex items-baseline justify-between pt-1.5 border-t border-gray-200 dark:border-gray-700">
            <span className="font-semibold text-gray-700 dark:text-gray-200">Total</span>
            <span className="text-2xl font-bold tabular-nums text-gray-900 dark:text-white">{money(total)}</span>
          </div>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Método de pago</legend>
          <div className="grid grid-cols-3 gap-1.5">
            {METODOS.map(m => (
              <button key={m} type="button" onClick={() => setMetodo(m)} aria-pressed={metodo === m}
                className={`${TAP} ${FOCUS} min-h-[40px] px-1 rounded-lg text-xs font-semibold leading-tight transition-colors
                  ${metodo === m
                    ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 [@media(hover:hover)]:hover:bg-gray-200 dark:[@media(hover:hover)]:hover:bg-gray-700'}`}>
                {m}
              </button>
            ))}
          </div>
        </fieldset>

        {metodo === 'Efectivo' && cart.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Recibido</span>
              <input type="number" inputMode="decimal" min="0" step="0.01" value={recibido}
                onChange={e => setRecibido(e.target.value)} onFocus={e => e.target.select()}
                placeholder={String(total)} data-pending-ignore aria-label="Importe recibido en efectivo"
                aria-invalid={cashShort || undefined}
                className={`${INPUT} px-3 min-h-[44px] text-right tabular-nums ${cashShort ? '!border-red-400 !ring-red-400' : ''}`}/>
            </label>
            <div className="rounded-xl bg-gray-50 dark:bg-gray-800 px-3 py-1.5 flex flex-col justify-center" aria-live="polite">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{cashShort ? 'Falta' : 'Vuelto'}</span>
              <span className={`text-lg font-bold tabular-nums ${cashShort ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400'}`}>
                {vuelto == null ? money(0) : money(Math.abs(vuelto))}
              </span>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="flex items-start gap-2 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/10 rounded-xl px-3 py-2">
            <FiAlertCircle size={16} className="mt-0.5 shrink-0"/>{error}
          </p>
        )}

        <button type="button" onClick={handleCobrar} disabled={selling || cart.length === 0 || cashShort}
          className={`${TAP} ${FOCUS} w-full min-h-[56px] rounded-2xl bg-primary text-white text-lg font-bold flex items-center justify-center gap-2
            shadow-lg shadow-primary/25 transition-[background-color,transform] [@media(hover:hover)]:hover:bg-red-600 active:scale-[0.98]
            disabled:bg-gray-300 dark:disabled:bg-gray-700 disabled:shadow-none disabled:active:scale-100 disabled:cursor-not-allowed`}>
          {selling
            ? <><span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"/> Registrando…</>
            : <>Cobrar <span className="tabular-nums">{money(total)}</span></>}
        </button>
      </div>
    </>
  )

  return (
    <div className="flex flex-col h-[100dvh] bg-gray-100 dark:bg-gray-950 overflow-hidden">

      {/* ── Barra superior ── */}
      <header className="flex-shrink-0 bg-gray-900 text-white pl-3 pr-2 sm:px-4 h-14 flex items-center gap-3 pt-[env(safe-area-inset-top)] box-content">
        <Brand/>
        <div className="min-w-0 leading-tight">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400">Punto de venta</p>
          <p className="truncate text-sm font-semibold text-white">{branch.nombre}</p>
        </div>
        <div className="ml-auto hidden md:flex flex-col items-end leading-tight text-xs text-gray-400 tabular-nums">
          <span className="text-gray-200 font-semibold">{clock.toLocaleTimeString()}</span>
          <span>{clock.toLocaleDateString()}</span>
        </div>
        {user?.name && (
          <span className="hidden sm:flex items-center gap-1.5 max-w-[12rem] rounded-full bg-white/10 px-3 py-1 text-xs text-gray-200 ml-auto md:ml-2">
            <FiUser size={12}/><span className="truncate">{user.name}</span>
          </span>
        )}
        <nav className="flex items-center gap-0.5 ml-auto sm:ml-1" aria-label="Acciones">
          <span className="grid h-10 w-10 place-items-center"><DarkMode/></span>
          <Link to="/pos/reports" className={iconBtn} title="Reportes del día" aria-label="Reportes del día"><FiBarChart2 size={18}/></Link>
          <Link to="/" className={iconBtn} title="Ir al sitio" aria-label="Ir al sitio"><FiHome size={18}/></Link>
          <button type="button" onClick={handleLogout} title="Cerrar sesión" aria-label="Cerrar sesión"
            className={`${iconBtn} [@media(hover:hover)]:hover:!text-red-400 [@media(hover:hover)]:hover:!bg-red-500/10`}>
            <FiLogOut size={18}/>
          </button>
        </nav>
      </header>

      {/* ── Layout principal ── */}
      <div className="flex flex-1 min-h-0">

        {/* ── Productos ── */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="p-3 sm:p-4 bg-white/80 dark:bg-gray-900/80 backdrop-blur border-b border-gray-200 dark:border-gray-800 flex flex-col gap-3">
            <label className="relative block">
              <span className="sr-only">Buscar producto o escanear código</span>
              <FiSearch size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"/>
              <input ref={searchRef} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onSearchEnter}
                type="search" enterKeyHint="search" autoComplete="off" data-pending-ignore
                placeholder="Buscar producto o escanear código…"
                className={`${INPUT} pl-11 pr-11 min-h-[48px]`}/>
              {query && (
                <button type="button" onClick={() => { setQuery(''); searchRef.current?.focus() }} aria-label="Limpiar búsqueda"
                  className={`${TAP} ${FOCUS} absolute right-1.5 top-1/2 -translate-y-1/2 grid h-9 w-9 place-items-center rounded-lg text-gray-400 [@media(hover:hover)]:hover:text-gray-700 dark:[@media(hover:hover)]:hover:text-gray-200`}>
                  <FiX size={16}/>
                </button>
              )}
            </label>
            {categories.length > 1 && (
              <div className="-mx-3 sm:-mx-4 px-3 sm:px-4 flex gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Categorías">
                {categories.map(c => (
                  <button key={c} type="button" onClick={() => setCatFilter(c)} aria-pressed={catFilter === c}
                    className={`${TAP} ${FOCUS} shrink-0 min-h-[36px] px-4 rounded-full text-sm font-semibold transition-colors whitespace-nowrap
                      ${catFilter === c
                        ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 [@media(hover:hover)]:hover:bg-gray-200 dark:[@media(hover:hover)]:hover:bg-gray-700'}`}>
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Grilla: columnas automáticas según el ancho disponible (no por breakpoint) */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 pb-28 lg:pb-4" aria-busy={loadingP}>
            {loadError && !loadingP ? (
              <div role="alert" className="mx-auto mt-10 max-w-sm flex flex-col items-center gap-3 text-center">
                <FiAlertCircle size={32} className="text-red-400"/>
                <p className="font-semibold text-gray-800 dark:text-gray-100">No se pudieron cargar los productos</p>
                <p className="text-sm text-gray-500 dark:text-gray-400">Revisá la conexión e intentá de nuevo.</p>
                <button type="button" onClick={() => loadProducts(query)}
                  className={`${TAP} ${FOCUS} mt-1 inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-sm font-semibold`}>
                  <FiRefreshCw size={15}/> Reintentar
                </button>
              </div>
            ) : loadingP && products.length === 0 ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
                {Array.from({ length: 10 }).map((_, i) => <ProductSkeleton key={i}/>)}
              </div>
            ) : visibleProducts.length === 0 && products.length === 0 && !query ? (
              <div className="mx-auto mt-10 max-w-sm flex flex-col items-center gap-3 text-center text-gray-500 dark:text-gray-400">
                <FiSearch size={32} className="opacity-30"/>
                <p className="font-semibold text-gray-800 dark:text-gray-100">No hay productos habilitados</p>
                <p className="text-sm">
                  Los productos se habilitan automáticamente cuando tienen stock mayor a 0.
                  Verificá el stock desde el panel Admin → Productos → Listados.
                </p>
              </div>
            ) : visibleProducts.length > 0 ? (
              <div className={`grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3 transition-opacity ${loadingP ? 'opacity-60' : ''}`}>
                {visibleProducts.map((p, i) => (
                  <ProductCard key={p.id} product={p} qtyInCart={qtyById[p.id] || 0} onAdd={addToCart} eager={i < 8}/>
                ))}
              </div>
            ) : (
              <div className="mx-auto mt-10 flex flex-col items-center gap-2 text-center text-gray-500 dark:text-gray-400">
                <FiSearch size={32} className="opacity-30"/>
                <p className="text-sm">Sin productos{query ? ` para "${query}"` : ''}</p>
              </div>
            )}
          </div>
        </main>

        {/* ── Ticket lateral (escritorio) ── */}
        <aside aria-label="Ticket" className="hidden lg:flex w-[360px] xl:w-[400px] flex-shrink-0 flex-col min-h-0 bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-800">
          {ticket}
        </aside>
      </div>

      {/* ── Barra inferior del ticket (móvil y tablet) ── */}
      <div className="lg:hidden fixed inset-x-0 bottom-0 z-30 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-gray-100 via-gray-100/95 to-transparent dark:from-gray-950 dark:via-gray-950/95">
        <button type="button" onClick={() => setSheetOpen(true)} aria-haspopup="dialog" aria-expanded={sheetOpen}
          className={`${TAP} ${FOCUS} w-full min-h-[56px] rounded-2xl px-4 flex items-center gap-3 text-white shadow-xl transition-colors
            ${cart.length ? 'bg-primary shadow-primary/25 active:bg-red-600' : 'bg-gray-900 dark:bg-gray-800'}`}>
          <span className="relative">
            <FiShoppingCart size={20}/>
            {units > 0 && (
              <span className="absolute -right-2.5 -top-2.5 grid min-w-[20px] h-5 place-items-center rounded-full bg-white px-1 text-[11px] font-bold text-primary tabular-nums">{units}</span>
            )}
          </span>
          <span className="font-semibold">{cart.length ? 'Ver ticket y cobrar' : 'Ticket vacío'}</span>
          <span className="ml-auto flex items-center gap-1.5 text-lg font-bold tabular-nums">
            {money(total)} <FiChevronUp size={18}/>
          </span>
        </button>
      </div>

      {/* ── Hoja del ticket (móvil y tablet) ── */}
      {sheetOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex items-end justify-center bg-black/50 animate-[fadeIn_200ms_ease-out]"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setSheetOpen(false) }}>
          <div role="dialog" aria-modal="true" aria-label="Ticket"
            className="flex w-full sm:max-w-lg max-h-[92dvh] flex-col overflow-hidden rounded-t-3xl bg-white dark:bg-gray-900 shadow-2xl animate-[sheetUp_280ms_cubic-bezier(0.32,0.72,0,1)]">
            <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-gray-300 dark:bg-gray-700" aria-hidden="true"/>
            {ticket}
          </div>
        </div>
      )}

      {/* Comprobante modal */}
      {receipt && (
        <POSReceipt
          sale={receipt}
          onClose={() => { setReceipt(null); clearCart() }}
          onNewSale={() => { setReceipt(null); clearCart(); searchRef.current?.focus() }}
        />
      )}
    </div>
  )
}

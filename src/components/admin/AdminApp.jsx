import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bell, CalendarBlank, ChartBar, Clock, ForkKnife, Megaphone, Receipt, Ticket, Users, BookOpen, BookOpenText, SignOut, Database, Trash } from '@phosphor-icons/react'
import { useAuth } from '../../context/AuthContext'
import { useMenu } from '../../context/MenuContext'
import { seedDemoOrders, clearDemoOrders } from '../../lib/demoData'
import { supabaseConfigurado } from '../../lib/supabase'
import { listOrders, isOpen, changesSince, mergeOrders, RECENT_DAYS } from '../../lib/admin'
import Gate, { DEMO_SESSION } from './Gate'
import Dashboard from './Dashboard'
import Orders from './Orders'
import Customers from './Customers'
import MenuAdmin from './MenuAdmin'
import WeekAdmin from './WeekAdmin'
import BuildAdmin from './BuildAdmin'
import PromosAdmin from './PromosAdmin'
import CuponesAdmin from './CuponesAdmin'
import CuposAdmin from './CuposAdmin'
import ReclamosAdmin from './ReclamosAdmin'
import AdminPush from './AdminPush'
import { TodaySwitch } from './Closures'
import { onAdminPush } from '../../lib/push'
import { pendingComplaints } from '../../lib/complaints'

// Título de la web (index.html), para devolverlo al salir del panel
const SITE_TITLE = document.title

const POLL_MS = 15000

const SECTIONS = [
  { id: 'resumen', label: 'Resumen', icon: ChartBar },
  { id: 'pedidos', label: 'Pedidos', icon: Receipt },
  { id: 'clientes', label: 'Clientes', icon: Users },
  { id: 'cupos', label: 'Horarios y stock', icon: Clock },
  { id: 'semana', label: 'Menú semanal', icon: CalendarBlank },
  { id: 'arma', label: 'Arma tu plato', icon: ForkKnife },
  { id: 'carta', label: 'Carta', icon: BookOpen },
  { id: 'promos', label: 'Promociones', icon: Megaphone },
  { id: 'cupones', label: 'Cupones', icon: Ticket },
  { id: 'reclamos', label: 'Reclamaciones', icon: BookOpenText },
]

// Tres campanadas: una sola muy corta pasaba desapercibida en la cocina
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    ;[0, 0.45, 0.9].forEach((at) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = 880
      g.gain.setValueAtTime(0.5, ctx.currentTime + at)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.4)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + at)
      o.stop(ctx.currentTime + at + 0.4)
    })
    setTimeout(() => ctx.close(), 1600)
  } catch {}
}

// Pedido pedido por la notificación: "#/admin?pedido=ZAB-1A2B3"
const orderInHash = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('pedido')

// Pedidos compartidos por todas las secciones + aviso de pedidos nuevos
function useOrders(enabled) {
  const [orders, setOrders] = useState(null)
  const [error, setError] = useState('')
  const [fresh, setFresh] = useState(0)
  const known = useRef(null)
  const current = useRef(null) // la última lista, para pedir solo lo que cambió
  const [history, setHistory] = useState('recent') // 'recent' | 'loading' | 'all'

  const refresh = useCallback(async () => {
    try {
      const changedSince = changesSince(current.current)
      const rows = await listOrders({ changedSince })
      const list = changedSince ? mergeOrders(current.current, rows) : rows
      current.current = list
      if (known.current) {
        // Un pedido antiguo que cambió de estado también llega por primera vez, pero no es nuevo
        const n = list.filter((o) => !known.current.has(o.code) && Date.now() - new Date(o.createdAt) < 864e5).length
        if (n > 0) { setFresh((x) => x + n); beep() }
      }
      known.current = new Set(list.map((o) => o.code))
      setOrders(list)
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    refresh()
    const t = setInterval(refresh, POLL_MS)
    const stop = onAdminPush(refresh) // si llega el aviso con el panel abierto, el pedido aparece al momento
    return () => { clearInterval(t); stop() }
  }, [enabled, refresh])

  // Recarga sin tratar los pedidos como nuevos (al cargar o borrar datos de ejemplo)
  const reload = useCallback(async () => { known.current = null; current.current = null; setFresh(0); setHistory('recent'); await refresh() }, [refresh])

  // Todo el historial solo cuando se pide: descargarlo cada vez que se abre el panel gastaría mucho tráfico
  const loadHistory = useCallback(async () => {
    setHistory('loading')
    try {
      const list = mergeOrders(current.current || [], await listOrders({ all: true }))
      current.current = list
      known.current = new Set(list.map((o) => o.code))
      setOrders(list)
      setHistory('all')
    } catch (e) {
      setError(e.message)
      setHistory('recent')
    }
  }, [])

  return { orders, error, refresh, reload, fresh, clearFresh: () => setFresh(0), history, loadHistory }
}

export default function AdminApp() {
  const [ok, setOk] = useState(() => {
    try { return !supabaseConfigurado && sessionStorage.getItem(DEMO_SESSION) === '1' } catch { return false }
  })
  const [section, setSection] = useState(() => (orderInHash() ? 'pedidos' : 'resumen'))
  const [focusCode, setFocusCode] = useState(orderInHash) // abrir un pedido desde otra sección o desde el aviso
  const { signOut } = useAuth()
  const grant = useCallback(() => setOk(true), [])
  const data = useOrders(ok)
  const { items: menu } = useMenu()
  const [claims, setClaims] = useState(0) // hojas del Libro de Reclamaciones sin responder
  const refreshClaims = useCallback(() => { pendingComplaints().then(setClaims).catch(() => {}) }, [])
  useEffect(() => { if (ok) refreshClaims() }, [ok, refreshClaims])

  // Tocar otro aviso con el panel ya abierto
  useEffect(() => {
    const open = () => { const code = orderInHash(); if (code) { setFocusCode(code); setSection('pedidos') } }
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [])

  // "Agregar a inicio" desde el panel crea un ícono que abre el panel (en iPhone los avisos lo necesitan)
  useEffect(() => {
    const link = document.querySelector('link[rel="manifest"]')
    const title = document.querySelector('meta[name="apple-mobile-web-app-title"]')
    if (!link || !title) return undefined
    const before = [link.getAttribute('href'), title.content]
    link.setAttribute('href', '/panel.webmanifest')
    title.content = 'Panel Zabori'
    return () => { link.setAttribute('href', before[0]); title.content = before[1] }
  }, [])

  // En celular la barra de secciones se desliza: la sección abierta siempre queda a la vista
  useEffect(() => {
    document.querySelector('.side nav button.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [section])

  useEffect(() => {
    document.title = data.fresh ? `(${data.fresh}) Nuevo pedido | Zabori` : 'Panel | Zabori'
    return () => { document.title = SITE_TITLE }
  }, [data.fresh])

  const exit = async () => {
    try { sessionStorage.removeItem(DEMO_SESSION) } catch {}
    if (supabaseConfigurado) await signOut()
    setOk(false)
  }

  const loadDemo = async () => {
    if ((data.orders || []).length && !window.confirm('Esto reemplaza los pedidos guardados en este navegador por pedidos de ejemplo. ¿Continuar?')) return
    seedDemoOrders(menu)
    await data.reload()
  }
  const clearDemo = async () => {
    if (!window.confirm('¿Borrar todos los pedidos guardados en este navegador?')) return
    clearDemoOrders()
    await data.reload()
  }

  const openOrder = (code) => { setFocusCode(code); setSection('pedidos') }
  const active = (data.orders || []).filter(isOpen).length

  if (!ok) {
    return (
      <div className="admin">
        <header className="admin-bar">
          <a href="#top" className="back"><ArrowLeft size={18} /> Volver a la web</a>
          <span className="brand">Panel Zabori</span>
        </header>
        <div className="wrap admin-body"><Gate onOk={grant} /></div>
      </div>
    )
  }

  return (
    <div className="admin admin-shell">
      <aside className="side">
        <div className="side-brand"><img src="/logo-zabori-amarillo.png" alt="Zabori" width="110" height="32" /><span>Panel</span></div>
        <nav aria-label="Secciones del panel">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button key={id} className={section === id ? 'on' : ''} onClick={() => setSection(id)} aria-current={section === id ? 'page' : undefined}>
              <Icon size={20} weight={section === id ? 'fill' : 'regular'} />
              <span>{label}</span>
              {id === 'pedidos' && active > 0 && <b className="count">{active}</b>}
              {id === 'reclamos' && claims > 0 && <b className="count">{claims}</b>}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <a href="#top"><ArrowLeft size={16} /> Ver la web</a>
          <button onClick={exit} aria-label="Salir"><SignOut size={16} /> <span>Salir</span></button>
        </div>
      </aside>

      <main className="admin-main">
        {data.fresh > 0 && (
          <button className="alert-bar" onClick={() => { data.clearFresh(); setSection('pedidos') }}>
            <Bell size={18} weight="fill" /> {data.fresh} pedido{data.fresh > 1 ? 's' : ''} nuevo{data.fresh > 1 ? 's' : ''} · ver pedidos
          </button>
        )}
        {data.error && <p className="form-err" role="alert">No se pudieron cargar los pedidos: {data.error}</p>}
        {!supabaseConfigurado && (
          <div className="demo-banner">
            <span>Modo demo: los datos son solo de este navegador.</span>
            <span className="demo-actions">
              <button onClick={loadDemo}><Database size={15} /> Cargar pedidos de ejemplo</button>
              {(data.orders || []).length > 0 && <button onClick={clearDemo}><Trash size={15} /> Borrar</button>}
            </span>
          </div>
        )}

        {['resumen', 'pedidos'].includes(section) && <TodaySwitch orders={data.orders} />}
        {['resumen', 'pedidos'].includes(section) && <AdminPush key={section} quiet={section === 'pedidos'} />}
        {section === 'resumen' && <Dashboard orders={data.orders} onOpen={openOrder} />}
        {section === 'pedidos' && (
          <Orders orders={data.orders} refresh={data.refresh} focusCode={focusCode} onFocusDone={() => setFocusCode(null)} />
        )}
        {section === 'clientes' && <Customers orders={data.orders} onOpen={openOrder} />}
        {section === 'cupos' && <CuposAdmin orders={data.orders} />}
        {section === 'semana' && <WeekAdmin orders={data.orders} />}
        {section === 'arma' && <BuildAdmin orders={data.orders} />}
        {section === 'carta' && <MenuAdmin orders={data.orders} />}
        {section === 'promos' && <PromosAdmin />}
        {section === 'cupones' && <CuponesAdmin onOpen={openOrder} />}
        {section === 'reclamos' && <ReclamosAdmin onChange={refreshClaims} />}
        {supabaseConfigurado && data.history !== 'all' && ['resumen', 'pedidos', 'clientes'].includes(section) && (
          <div className="history-bar">
            <span>Se muestran los pedidos de los últimos {RECENT_DAYS} días. Para ver "Todo", buscar pedidos antiguos o exportarlos, carga el historial.</span>
            <button className="btn ghost small" disabled={data.history === 'loading'} onClick={data.loadHistory}>
              {data.history === 'loading' ? 'Cargando…' : 'Cargar todo el historial'}
            </button>
          </div>
        )}
        <p className="muted small-note">Se actualiza solo cada {POLL_MS / 1000} s.</p>
      </main>
    </div>
  )
}

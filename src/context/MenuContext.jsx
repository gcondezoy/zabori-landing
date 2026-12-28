import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabaseConfigurado } from '../lib/supabase'
import { loadMenu } from '../lib/menu'
import { loadBuild } from '../lib/build'
import { loadAvailability } from '../lib/availability'
import { DEFAULT_DRINK, forDay, loadDrinks, loadWeek, menuDay } from '../lib/week'
import { items as seed, drinkSeed, weekSeed } from '../data/menu'
import { buildSeed } from '../data/build'

const MenuContext = createContext(null)
const AVAIL_MS = 60000
const RETRY_MS = [2000, 5000, 15000, 30000]
const DEMO = !supabaseConfigurado // los platos de ejemplo solo existen en el modo demo
const EMPTY_BUILD = { ...buildSeed, groups: [], options: [], available: false }

export function MenuProvider({ children }) {
  const [all, setAll] = useState(DEMO ? seed : [])
  const [week, setWeek] = useState(DEMO ? weekSeed : {})
  const [drinks, setDrinks] = useState(DEMO ? drinkSeed : {})
  const [day, setDay] = useState(() => menuDay())
  const [build, setBuild] = useState(DEMO ? { ...buildSeed, available: true } : EMPTY_BUILD)
  const [status, setStatus] = useState(DEMO ? 'ready' : 'loading') // 'loading' | 'ready' | 'failed'
  const [fails, setFails] = useState(0)
  const lastReload = useRef(0)
  const [avail, setAvail] = useState({ slots: [], stock: {}, closures: [], ready: false, failed: false })

  // Cupos y stock del día: cambian con cada pedido, se consultan seguido pero solo con la pestaña a la vista
  const refreshAvail = useCallback(async () => {
    try {
      const a = await loadAvailability()
      setAvail({ slots: a.slots || [], stock: a.stock || {}, closures: a.closures || [], ready: true, failed: false })
    } catch {
      setAvail((x) => ({ ...x, ready: true, failed: true }))
    }
  }, [])

  useEffect(() => {
    refreshAvail()
    const t = setInterval(() => { if (!document.hidden) refreshAvail() }, AVAIL_MS)
    const onVisible = () => { if (!document.hidden) refreshAvail() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible) }
  }, [refreshAvail])

  const reload = useCallback(async () => {
    const mine = ++lastReload.current // si hay varias cargas a la vez, solo cuenta la última
    try {
      const [m, w, d, b] = await Promise.all([loadMenu(), loadWeek(), loadDrinks(), loadBuild()])
      if (mine !== lastReload.current) return
      setAll(m)
      setWeek(w)
      setDrinks(d)
      setBuild(b)
      setStatus('ready')
      setFails(0)
      refreshAvail()
    } catch {
      if (mine !== lastReload.current) return
      setStatus((s) => (s === 'ready' ? s : 'failed')) // si ya había carta, se queda esa
      setFails((n) => n + 1)
    }
  }, [refreshAvail])

  useEffect(() => { reload() }, [reload])

  // Sin carta en pantalla se reintenta solo, cada vez más espaciado
  useEffect(() => {
    if (status !== 'failed') return undefined
    const t = setTimeout(reload, RETRY_MS[Math.min(fails, RETRY_MS.length) - 1])
    return () => clearTimeout(t)
  }, [status, fails, reload])

  // El menú cambia al volver a la pestaña o si el negocio cierra un día,
  // no solo por la hora mientras alguien está pidiendo (se le vaciaría el carrito)
  const closed = JSON.stringify(avail.closures)
  useEffect(() => {
    const check = () => {
      if (document.hidden) return
      const next = menuDay(JSON.parse(closed))
      setDay((d) => (d.date.toDateString() === next.date.toDateString() ? d : next))
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [closed])

  // items = carta del día: el carrito, el carrusel y "Volver a pedir" solo ven lo que hoy se puede pedir
  const items = useMemo(() => forDay(all, week, day.day), [all, week, day.day])
  const entradas = useMemo(() => items.filter((i) => i.cat === 'entrada'), [items])
  const drink = drinks[day.day] || DEFAULT_DRINK
  const value = useMemo(() => ({ items, entradas, drink, day, build, status, reload, avail, refreshAvail, stock: avail.stock }), [items, entradas, drink, day, build, status, reload, avail, refreshAvail])
  return <MenuContext.Provider value={value}>{children}</MenuContext.Provider>
}

export const useMenu = () => useContext(MenuContext)

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabaseConfigurado } from '../lib/supabase'
import { loadMenu } from '../lib/menu'
import { loadBuild } from '../lib/build'
import { loadAvailability } from '../lib/availability'
import { DEFAULT_DRINK, dowOf, forDay, loadDrinks, loadWeek, weekDates } from '../lib/week'
import { todayLima } from '../lib/promos'
import { items as seed, drinkSeed, weekSeed } from '../data/menu'
import { buildSeed } from '../data/build'

const MenuContext = createContext(null)
const AVAIL_MS = 60000
const RETRY_MS = [2000, 5000, 15000, 30000]
const DEMO = !supabaseConfigurado // los platos de ejemplo solo existen en el modo demo

// Día que se abre primero: el más próximo con horarios libres
const firstDate = (dates) => (dates.find((d) => !d.closed && !d.full) || dates.find((d) => !d.closed) || dates[0])?.date || todayLima()
const EMPTY_BUILD = { ...buildSeed, groups: [], options: [], available: false }

export function MenuProvider({ children }) {
  const [all, setAll] = useState(DEMO ? seed : [])
  const [week, setWeek] = useState(DEMO ? weekSeed : {})
  const [drinks, setDrinks] = useState(DEMO ? drinkSeed : {})
  const [date, setDate] = useState(() => firstDate(weekDates()))
  const picked = useRef(false) // el cliente eligió el día: no se cambia solo
  const [build, setBuild] = useState(DEMO ? { ...buildSeed, available: true } : EMPTY_BUILD)
  const [status, setStatus] = useState(DEMO ? 'ready' : 'loading') // 'loading' | 'ready' | 'failed'
  const [fails, setFails] = useState(0)
  const lastReload = useRef(0)
  const [avail, setAvail] = useState({ days: {}, closures: [], ready: false, failed: false })

  // Cupos y stock de cada día: cambian con cada pedido, se consultan seguido pero solo con la pestaña a la vista
  const refreshAvail = useCallback(async () => {
    try {
      const a = await loadAvailability()
      const list = a.days || [{ date: todayLima(), slots: a.slots || [], stock: a.stock || {} }]
      setAvail({ days: Object.fromEntries(list.map((d) => [d.date, d])), closures: a.closures || [], ready: true, failed: false })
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

  // Días que se pueden pedir: [{ date, closed, reason, full }]. full = sin horarios libres
  const dates = useMemo(() => weekDates(avail.closures).map((d) => {
    const slots = avail.days[d.date]?.slots
    return { ...d, full: Boolean(slots?.length) && !slots.some((s) => s.status === 'open') }
  }), [avail])

  // El día mostrado cambia solo al cargar, al volver a la pestaña o si el negocio lo cierra;
  // no por la hora mientras alguien está mirando la carta
  const latest = useRef(dates)
  latest.current = dates
  const closed = JSON.stringify(avail.closures)
  useEffect(() => {
    const check = () => {
      if (document.hidden) return
      setDate((cur) => {
        const d = latest.current.find((x) => x.date === cur)
        return picked.current && d && !d.closed ? cur : firstDate(latest.current)
      })
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [closed, avail.ready])

  const pickDate = useCallback((d) => { picked.current = true; setDate(d) }, [])

  // Carta de un día: { items, entradas, drink, stock, slots }
  const catalogFor = useCallback((d) => {
    const items = forDay(all, week, dowOf(d))
    return { items, entradas: items.filter((i) => i.cat === 'entrada'), drink: drinks[dowOf(d)] || DEFAULT_DRINK, stock: avail.days[d]?.stock || {}, slots: avail.days[d]?.slots || [] }
  }, [all, week, drinks, avail])

  // items, entradas, drink y stock son los del día que se está viendo
  const value = useMemo(() => ({ ...catalogFor(date), date, pickDate, dates, catalogFor, build, status, reload, avail, refreshAvail }), [catalogFor, date, pickDate, dates, build, status, reload, avail, refreshAvail])
  return <MenuContext.Provider value={value}>{children}</MenuContext.Provider>
}

export const useMenu = () => useContext(MenuContext)

// Menú semanal: qué menús salen cada día y en qué orden (el primero es el destacado en la web).
// El plan se repite cada semana hasta que se cambie. Con Supabase vive en la tabla weekly_menu;
// sin Supabase queda en este navegador (modo demo).
import { supabase, supabaseConfigurado } from './supabase'
import { site } from '../config/site'
import { drinkSeed, weekSeed } from '../data/menu'
import { todayLima } from './promos'

const KEY = 'zabori-week-v2' // v2: cada día lleva segundos y entradas
const DRINKS_KEY = 'zabori-drinks-v1'
export const DEFAULT_DRINK = 'Refresco del día'

export const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

// Días de atención empezando por el lunes
export const weekDays = () => [...site.openDays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))

/* ---------- Días para pedir ---------- */
// Las fechas se manejan como texto 'YYYY-MM-DD' (hora de Lima).
export const ORDER_DAYS = 7 // hoy y los 6 siguientes: el mismo límite que create_order en el servidor

const asDate = (iso) => new Date(`${iso}T12:00:00`)
export const addDays = (iso, n) => {
  const d = asDate(iso)
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('en-CA')
}
export const dowOf = (iso) => asDate(iso).getDay()
const nowHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))

// ¿Se atiende ese día? closures = días cerrados desde el panel: [{ day: '2027-01-01' }]
export const isOpenDate = (iso, closures = []) => site.openDays.includes(dowOf(iso)) && !closures.some((c) => c.day === iso)

// Próximos días de atención. Hoy deja de aparecer al terminar el horario.
// Los cerrados desde el panel vienen con closed: se muestran, pero no se pueden elegir.
export function weekDates(closures = []) {
  const today = todayLima()
  return Array.from({ length: ORDER_DAYS }, (_, i) => addDays(today, i))
    .filter((d) => site.openDays.includes(dowOf(d)) && !(d === today && nowHour() >= site.closeHour))
    .map((date) => {
      const c = closures.find((x) => x.day === date)
      return { date, closed: Boolean(c), reason: c?.reason || '' }
    })
}

// 'hoy' | 'mañana' | 'el martes 29'
export function whenText(iso) {
  const today = todayLima()
  if (iso === today) return 'hoy'
  if (iso === addDays(today, 1)) return 'mañana'
  return `el ${DAY_NAMES[dowOf(iso)]} ${asDate(iso).getDate()}`
}
// 'martes 29'
export const dayLabel = (iso) => `${DAY_NAMES[dowOf(iso)]} ${asDate(iso).getDate()}`
// 'Hoy, lunes 28' | 'Mañana, martes 29' | 'Miércoles 30'
export function dayTitle(iso) {
  const w = whenText(iso)
  const t = w.startsWith('el ') ? dayLabel(iso) : `${w}, ${dayLabel(iso)}`
  return t[0].toUpperCase() + t.slice(1)
}
export const monthOf = (iso) => asDate(iso).toLocaleDateString('es-PE', { month: 'long' })

// Carta pública de un día: sus segundos y entradas en orden + lo demás (shots, Arma tu plato).
// week = null (no se pudo leer el plan): se muestra todo.
export function forDay(items, week, day) {
  if (!week) return items
  const planned = (week[day] || []).map((id) => items.find((i) => i.id === id)).filter(Boolean)
  const of = (cat) => planned.filter((i) => i.cat === cat)
  return [...of('menu'), ...of('entrada'), ...items.filter((i) => i.cat !== 'menu' && i.cat !== 'entrada')]
}

const readLocal = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null }
}

// Devuelve { 1: ['m1', 'm2'], 2: [...] } (día -> ids en orden)
export async function loadWeek() {
  if (supabaseConfigurado) {
    const { data, error } = await supabase.from('weekly_menu').select('day, item_id').order('sort')
    if (error) throw new Error('No pudimos cargar el menú de la semana. Revisa tu conexión.')
    return data.reduce((w, r) => ({ ...w, [r.day]: [...(w[r.day] || []), r.item_id] }), {})
  }
  return readLocal() || weekSeed
}

// Devuelve { 1: 'Chicha morada', ... } (día -> bebida incluida)
export async function loadDrinks() {
  if (supabaseConfigurado) {
    const { data, error } = await supabase.from('weekly_drink').select('day, name')
    if (error) throw new Error('No pudimos cargar las bebidas. Revisa tu conexión.')
    return Object.fromEntries(data.map((r) => [r.day, r.name]))
  }
  try { return JSON.parse(localStorage.getItem(DRINKS_KEY)) || drinkSeed } catch { return drinkSeed }
}

export async function saveDrink(day, name) {
  const n = name.trim()
  if (supabaseConfigurado) {
    const { error } = await supabase.from('weekly_drink').upsert({ day, name: n })
    if (error) throw new Error(error.message)
    return
  }
  try {
    localStorage.setItem(DRINKS_KEY, JSON.stringify({ ...(await loadDrinks()), [day]: n }))
  } catch {
    throw new Error('No se pudo guardar en este navegador.')
  }
}

// Guarda los segundos y entradas de un día en el orden indicado
export async function saveWeekDay(day, ids) {
  if (supabaseConfigurado) {
    if (ids.length) {
      const { error } = await supabase.from('weekly_menu')
        .upsert(ids.map((item_id, sort) => ({ day, item_id, sort })))
      if (error) throw new Error(error.message)
    }
    let del = supabase.from('weekly_menu').delete().eq('day', day)
    if (ids.length) del = del.not('item_id', 'in', `(${ids.join(',')})`)
    const { error } = await del
    if (error) throw new Error(error.message)
    return
  }
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...(readLocal() || weekSeed), [day]: ids }))
  } catch {
    throw new Error('No se pudo guardar en este navegador.')
  }
}

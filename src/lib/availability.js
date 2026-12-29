// Horarios de entrega y stock del día. El servidor es quien decide al crear el pedido (create_order);
// esto solo le muestra al cliente qué puede pedir. Sin Supabase se calcula en este navegador (modo demo).
import { supabase, supabaseConfigurado } from './supabase'
import { loadMenu } from './menu'
import { todayLima } from './promos'
import { ORDER_DAYS, addDays, dowOf, loadWeek, whenText } from './week'

const SLOTS_KEY = 'zabori-slots-v1'
const ORDERS_KEY = 'zabori-orders'
const CLOSED_KEY = 'zabori-closures-v1'
const OPEN_DAYS = [1, 2, 3, 4, 5, 6]
export const SLOT_IDS = ['12:00-12:30', '12:30-13:00', '13:00-13:30', '13:30-14:00', '14:00-14:30', '14:30-15:00']

const hhmm = (t) => {
  const [h, m] = t.split(':').map(Number)
  return `${h > 12 ? h - 12 : h}:${String(m).padStart(2, '0')}`
}
// '12:30-13:00' -> '12:30 – 1:00 p. m.'
export function slotLabel(id) {
  if (!id) return ''
  const [from, to] = id.split('-')
  return `${hhmm(from)} – ${hhmm(to)} ${Number(to.split(':')[0]) >= 12 ? 'p. m.' : 'a. m.'}`
}

const parse = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
}
const localSlots = () => {
  const saved = parse(SLOTS_KEY, {})
  return SLOT_IDS.map((id) => ({ id, end: saved[id]?.end ?? id.slice(6), capacity: saved[id]?.capacity ?? 20, days: saved[id]?.days ?? OPEN_DAYS }))
}

export const nowLima = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit' }).format(new Date())

async function localAvailability() {
  const today = todayLima()
  const time = nowLima()
  const all = parse(ORDERS_KEY, []).filter((o) => o.status !== 'cancelado')
  const menu = await loadMenu({ includeInactive: true })
  const closures = parse(CLOSED_KEY, []).filter((c) => c.day >= today)
  const days = Array.from({ length: ORDER_DAYS }, (_, i) => {
    const date = addDays(today, i)
    const taken = {}
    const sold = {}
    all.filter((o) => o.deliveryDate === date).forEach((o) => {
      taken[o.deliverySlot] = (taken[o.deliverySlot] || 0) + 1
      o.items.forEach((x) => {
        if (x.itemId) sold[x.itemId] = (sold[x.itemId] || 0) + x.qty
        if (x.entradaId) sold[x.entradaId] = (sold[x.entradaId] || 0) + x.qty
      })
    })
    const stock = {}
    menu.forEach((m) => { if (m.dailyStock != null) stock[m.id] = Math.max(m.dailyStock - (sold[m.id] || 0), 0) })
    const closed = closures.some((c) => c.day === date)
    const slots = localSlots().map((s) => ({
      id: s.id,
      status: closed || !s.days.includes(dowOf(date)) ? 'closed' : date === today && s.end <= time ? 'past' : (taken[s.id] || 0) >= s.capacity ? 'full' : 'open',
    }))
    return { date, slots, stock, taken, sold }
  })
  return { slots: days[0].slots, stock: days[0].stock, closures, days, admin: { taken: days[0].taken, sold: days[0].sold } }
}

// { slots: [{ id, status: 'open' | 'full' | 'past' | 'closed' }], stock: { idDelPlato: unidadesQueQuedan },
//   closures: [{ day: '2027-01-01', reason }] (días cerrados desde hoy),
//   days: [{ date, slots, stock }] (hoy y los 6 días que siguen), admin? }. slots y stock sueltos son los de hoy.
export async function loadAvailability() {
  if (supabaseConfigurado) {
    const { data, error } = await supabase.rpc('availability')
    if (error) throw new Error('No pudimos consultar los horarios.')
    return data
  }
  return localAvailability()
}

// Cupo de cada rango, para el panel
export async function loadSlotCapacities() {
  if (supabaseConfigurado) {
    const { data, error } = await supabase.from('delivery_slots').select('id, capacity').order('start_at')
    if (error) throw new Error('No se pudieron cargar los horarios. Revisa que el SQL de la etapa 11 esté ejecutado.')
    return data
  }
  return localSlots().map(({ id, capacity }) => ({ id, capacity }))
}

export async function saveSlotCapacity(id, capacity) {
  const n = Math.max(0, Math.round(Number(capacity) || 0))
  if (supabaseConfigurado) {
    const { error } = await supabase.from('delivery_slots').update({ capacity: n }).eq('id', id)
    if (error) throw new Error(error.message)
    return
  }
  const saved = parse(SLOTS_KEY, {})
  localStorage.setItem(SLOTS_KEY, JSON.stringify({ ...saved, [id]: { ...saved[id], capacity: n } }))
}

/* ---------- Días cerrados (feriados o cocina llena) ---------- */

// Cierre de hoy, o undefined si hoy se atiende
export const closedToday = (closures) => (closures || []).find((c) => c.day === todayLima())

export async function closeDay(day, reason = '') {
  const row = { day, reason: reason.trim().replace(/\.+$/, '').slice(0, 80) }
  if (supabaseConfigurado) {
    const { error } = await supabase.from('closures').upsert(row)
    if (error) throw new Error('No se pudo cerrar el día. Revisa tu conexión y que el SQL de la etapa 14 esté ejecutado.')
    return
  }
  localStorage.setItem(CLOSED_KEY, JSON.stringify([...parse(CLOSED_KEY, []).filter((c) => c.day !== day), row].sort((a, b) => a.day.localeCompare(b.day))))
}

export async function reopenDay(day) {
  if (supabaseConfigurado) {
    const { error } = await supabase.from('closures').delete().eq('day', day)
    if (error) throw new Error('No se pudo reabrir el día. Revisa tu conexión.')
    return
  }
  localStorage.setItem(CLOSED_KEY, JSON.stringify(parse(CLOSED_KEY, []).filter((c) => c.day !== day)))
}

// Modo demo: las mismas reglas que create_order en el servidor
export async function assertAvailable(date, slotId, lines) {
  const { days, closures } = await localAvailability()
  const when = whenText(date)
  if (closures.some((c) => c.day === date)) throw new Error(`No recibimos pedidos para ${when}.`)
  const day = days.find((d) => d.date === date)
  if (!day) throw new Error('Solo puedes pedir para los próximos 7 días. Elige otro día.')
  const { slots, stock } = day
  const plan = (await loadWeek())[dowOf(date)] || []
  const slot = slots.find((s) => s.id === slotId)
  if (!slot) throw new Error('Elige tu horario de entrega')
  if (slot.status === 'full') throw new Error(`El horario que elegiste para ${when} ya se llenó. Elige otro.`)
  if (slot.status !== 'open') throw new Error('Ese horario ya no está disponible. Elige otro.')
  lines.forEach(({ item }) => {
    if (item.cat === 'menu' && !plan.includes(item.baseId)) throw new Error(`${item.name} ya no sale ${when}. Elige otro plato.`)
  })
  const need = {}
  const names = {}
  lines.forEach(({ item, n }) => {
    if (item.isCustom) return
    const id = item.baseId
    need[id] = (need[id] || 0) + n
    names[id] = item.name
    if (item.entrada) {
      need[item.entrada] = (need[item.entrada] || 0) + n
      names[item.entrada] = (item.detail || '').match(/Entrada: ([^·]+)/)?.[1]?.trim() || 'la entrada'
    }
  })
  Object.entries(need).forEach(([id, n]) => {
    const left = stock[id]
    if (left === undefined) return
    if (left <= 0) throw new Error(`Se agotó para ${when}: ${names[id]}`)
    if (n > left) throw new Error(`Para ${when} solo quedan ${left} de ${names[id]}`)
  })
}

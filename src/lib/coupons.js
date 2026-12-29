// Cupones de menú gratis: un código por persona, de un solo uso. Cada promoción (por ejemplo "Encuesta") tiene sus reglas.
// Con Supabase el servidor decide si el cupón vale (etapa 16); sin Supabase quedan en este navegador (modo demo).
import { supabase, supabaseConfigurado } from './supabase'
import { site } from '../config/site'
import { allPages } from './pages'
import { todayLima } from './promos'
import { dayLabel, monthOf, whenText } from './week'

const KEY = 'zabori-coupons-v1'
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const readLocal = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || { batches: [], coupons: [] } } catch { return { batches: [], coupons: [] } }
}
const writeLocal = (data) => {
  try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { throw new Error('No hay espacio en este navegador.') }
}

// Acepta el código con o sin "ZABORI-", en minúsculas o con espacios (igual que coupon_code en la base)
export function normalizeCode(text) {
  const c = (text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^ZABORI/, '')
  return c && `ZABORI-${c}`
}

/* ---------- Al pagar ---------- */
const menuLines = (day) => day.lines.filter((l) => l.item.cat === 'menu')
// Días del carrito que tienen un menú: el cupón solo cubre un menú del día
export const menuDates = (days) => days.filter((d) => menuLines(d).length).map((d) => d.date)
export const menuValue = (day) => Math.max(0, ...menuLines(day).map((l) => l.item.price))

// Devuelve { code, name, date } o lanza el motivo por el que no vale
export async function checkCoupon(text, days, userId) {
  const code = normalizeCode(text)
  if (!code) throw new Error('Escribe el código de tu cupón.')
  const dates = menuDates(days)
  if (supabaseConfigurado) {
    const { data, error } = await supabase.rpc('coupon_pick', { p_code: code, p_dates: dates })
    if (error) throw new Error('No pudimos revisar tu cupón. Inténtalo de nuevo.')
    if (data.error) throw new Error(data.error)
    return data
  }
  const { batches, coupons } = readLocal()
  const c = coupons.find((x) => x.code === code)
  const b = c && batches.find((x) => x.id === c.batchId)
  if (!userId) throw new Error('Inicia sesión o crea tu cuenta para usar tu cupón.')
  if (!b?.active) throw new Error('Ese cupón no existe o ya no está activo. Revisa el código.')
  if (c.usedAt) throw new Error('Este cupón ya se usó.')
  if (coupons.some((x) => x.batchId === b.id && x.usedBy === userId)) throw new Error('Ya usaste un cupón de esta promoción. Es uno por persona.')
  if (b.endsOn < todayLima()) throw new Error('Este cupón ya venció.')
  if (!dates.length) throw new Error('Tu cupón es para un menú del día. Agrega uno a tu pedido.')
  const valid = dates.filter((d) => d <= b.endsOn)
  if (!valid.length) throw new Error(`Tu cupón vale para pedidos hasta ${whenText(b.endsOn)}.`)
  const date = valid.find((d) => !b.dailyLimit || coupons.filter((x) => x.batchId === b.id && x.orderDate === d).length < b.dailyLimit)
  if (!date) throw new Error(`Ya se acabaron los menús gratis para ${whenText(valid[0])}. Prueba con otro día.`)
  return { code, name: b.name, date }
}

// Solo modo demo: el servidor hace lo mismo al crear o cancelar el pedido
export function spendLocalCoupon(code, { userId, order, date }) {
  const data = readLocal()
  writeLocal({ ...data, coupons: data.coupons.map((c) => (c.code === code ? { ...c, usedAt: new Date().toISOString(), usedBy: userId, order, orderDate: date } : c)) })
}
export function freeLocalCoupon(order) {
  const data = readLocal()
  writeLocal({ ...data, coupons: data.coupons.map((c) => (c.order === order ? { ...c, usedAt: null, usedBy: null, order: null, orderDate: null } : c)) })
}

/* ---------- Panel ---------- */
export const couponState = (c) => (c.usedAt ? 'used' : c.sentAt ? 'sent' : 'new')

// { batches: [{ id, name, intro, endsOn, dailyLimit, active }], coupons: [{ code, batchId, name, phone, sentAt, usedAt, order, orderDate }] }
export async function loadCoupons() {
  if (!supabaseConfigurado) return readLocal()
  const fail = () => { throw new Error('No se pudieron cargar los cupones. Revisa que el SQL de la etapa 16 esté ejecutado.') }
  const { data, error } = await supabase.from('coupon_batches').select('*').order('created_at', { ascending: false })
  if (error) fail()
  const rows = await allPages(async (from, to) => {
    const res = await supabase.from('coupons').select('code, batch_id, name, phone, sent_at, used_at, orders(code, delivery_date)')
      .order('created_at').order('code').range(from, to)
    if (res.error) fail()
    return res.data
  })
  return {
    batches: data.map((b) => ({ id: b.id, name: b.name, intro: b.intro, endsOn: b.ends_on, dailyLimit: b.daily_limit, active: b.active })),
    coupons: rows.map((c) => ({
      code: c.code, batchId: c.batch_id, name: c.name, phone: c.phone, sentAt: c.sent_at, usedAt: c.used_at,
      order: c.orders?.code || null, orderDate: c.orders?.delivery_date || null,
    })),
  }
}

export async function saveBatch(b) {
  const name = (b.name || '').trim()
  if (!name) throw new Error('Escribe el nombre de la promoción.')
  if (!b.endsOn) throw new Error('Elige hasta qué día vale.')
  const dailyLimit = b.dailyLimit ? Number(b.dailyLimit) : null
  if (supabaseConfigurado) {
    const row = { name, intro: (b.intro || '').trim(), ends_on: b.endsOn, daily_limit: dailyLimit, active: b.active }
    const { error } = b.id ? await supabase.from('coupon_batches').update(row).eq('id', b.id) : await supabase.from('coupon_batches').insert(row)
    if (error) throw new Error(error.message)
    return
  }
  const data = readLocal()
  const next = { ...b, name, intro: (b.intro || '').trim(), dailyLimit }
  writeLocal({ ...data, batches: b.id ? data.batches.map((x) => (x.id === b.id ? next : x)) : [{ ...next, id: 'b' + Date.now().toString(36) }, ...data.batches] })
}

// Una persona por línea: "Ana Torres, 999 888 777". También sirve pegar las columnas de Excel.
// Devuelve { people: [{ name, phone }], bad: [líneas sin un celular válido] }
export function parsePeople(text) {
  const people = []
  const bad = []
  const seen = new Set()
  text.split('\n').map((l) => l.trim()).filter(Boolean).forEach((line) => {
    const found = line.match(/(?:\+?51[\s-]?)?9(?:[\s-]?\d){8}(?!\d)/)
    const phone = found ? found[0].replace(/\D/g, '').slice(-9) : ''
    if (!phone) { bad.push(line); return }
    if (seen.has(phone)) return
    seen.add(phone)
    people.push({ name: line.replace(found[0], ' ').replace(/[\t,;|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80), phone })
  })
  return { people, bad }
}

// people = [{ name, phone }] (vacíos para cupones sin asignar). Devuelve cuántos se crearon.
export async function createCoupons(batchId, people) {
  if (supabaseConfigurado) {
    let made = 0
    for (let i = 0; i < people.length; i += 500) {
      const { data, error } = await supabase.rpc('create_coupons', { p_batch: batchId, p_people: people.slice(i, i + 500) })
      if (error) throw new Error(error.message)
      made += data
    }
    return made
  }
  const data = readLocal()
  const has = new Set(data.coupons.filter((c) => c.batchId === batchId && c.phone).map((c) => c.phone))
  const fresh = people.filter((p) => !p.phone || !has.has(p.phone)).map((p) => ({
    code: 'ZABORI-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => ABC[n % 32]).join(''),
    batchId, name: p.name || '', phone: p.phone || '', sentAt: null, usedAt: null, usedBy: null, order: null, orderDate: null,
  }))
  writeLocal({ ...data, coupons: [...data.coupons, ...fresh] })
  return fresh.length
}

export async function markSent(code, sent = true) {
  const at = sent ? new Date().toISOString() : null
  if (supabaseConfigurado) {
    const { error } = await supabase.from('coupons').update({ sent_at: at }).eq('code', code)
    if (error) throw new Error(error.message)
    return
  }
  const data = readLocal()
  writeLocal({ ...data, coupons: data.coupons.map((c) => (c.code === code ? { ...c, sentAt: at } : c)) })
}

// Solo los que no se usaron: los usados quedan como constancia
export async function deleteCoupon(code) {
  if (supabaseConfigurado) {
    const { error } = await supabase.from('coupons').delete().eq('code', code).is('used_at', null)
    if (error) throw new Error(error.message)
    return
  }
  const data = readLocal()
  writeLocal({ ...data, coupons: data.coupons.filter((c) => c.code !== code || c.usedAt) })
}

export const DEFAULT_INTRO = 'Gracias por responder nuestra encuesta.'

export function couponMessage(c, b) {
  const first = (c.name || '').split(' ')[0]
  return [
    `Hola${first ? ` ${first}` : ''}, te escribimos de ${site.name}. ${b.intro}`.trim(),
    'Tienes un menú del día gratis: entrada, segundo y bebida.',
    `Tu cupón: *${c.code}*`,
    `1. Entra a zabori-dk.com y elige tu menú.\n2. Crea tu cuenta y escribe el cupón al pagar.`,
    `Vale una sola vez, para pedidos hasta el ${dayLabel(b.endsOn)} de ${monthOf(b.endsOn).toLowerCase()}. Recógelo gratis o pide delivery en Los Olivos por S/ ${site.deliveryFee}.`,
  ].join('\n\n')
}
export const couponWhatsapp = (c, b) => `https://wa.me/51${c.phone}?text=${encodeURIComponent(couponMessage(c, b))}`

export function couponsCSV(coupons) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString('es-PE') : '')
  return '\ufeff' + [['Nombre', 'Celular', 'Cupón', 'Enviado', 'Usado', 'Pedido'],
    ...coupons.map((c) => [c.name, c.phone, c.code, day(c.sentAt), day(c.usedAt), c.order])].map((r) => r.map(esc).join(';')).join('\r\n')
}

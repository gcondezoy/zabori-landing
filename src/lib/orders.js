import { supabase, supabaseConfigurado } from './supabase'
import { site } from '../config/site'
import { assertAvailable } from './availability'
import { checkCoupon, menuValue, spendLocalCoupon } from './coupons'

const LOCAL_KEY = 'zabori-orders'

const readLocal = () => {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || [] } catch { return [] }
}
const writeLocal = (list) => {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(list)) } catch {}
}

// Costo de envío de un día: cada día es una entrega aparte. El envío gratis cuenta lo que se paga, sin lo que cubre un cupón.
export const feeFor = (mode, subtotal, discount = 0) => (mode === 'delivery' && subtotal > 0 && subtotal - discount < site.freeDeliveryFrom ? site.deliveryFee : 0)

// Crea un pedido por cada día (todos o ninguno) y devuelve [{ code, date, slot, total }].
// Con Supabase los precios y totales los calcula el servidor.
// form = { name, phone, email, mode, address, notes, coupon, slots: { fecha: horario } }; days = [{ date, lines: [{ item, n }], subtotal }]
export async function createOrders({ slots, ...form }, days, userId) {
  if (supabaseConfigurado) {
    const { data, error } = await supabase.rpc('create_orders', {
      p: {
        ...form,
        days: days.map((d) => ({
          delivery_date: d.date,
          delivery_slot: slots[d.date],
          items: d.lines.map(({ item, n }) => (item.isCustom
            ? { id: 'arma', qty: n, options: item.options } // el servidor recalcula el precio
            : { id: item.baseId, qty: n, ...(item.entrada && { entrada: item.entrada }) })),
        })),
      },
    })
    if (error) throw new Error(error.message)
    return data.map((o) => ({ ...o, total: Number(o.total) }))
  }

  for (const d of days) await assertAvailable(d.date, slots[d.date], d.lines)
  const { coupon: code, ...data } = form
  const coupon = code ? await checkCoupon(code, days, userId) : null
  const at = new Date().toISOString()
  const groupId = days.length > 1 ? crypto.randomUUID() : null
  const orders = days.map((d) => {
    const own = coupon?.date === d.date ? coupon : null
    const discount = own ? menuValue(d) : 0
    const fee = feeFor(form.mode, d.subtotal, discount)
    const total = d.subtotal - discount + fee
    const free = total === 0 // nada que cobrar: queda pagado
    return {
      code: 'ZAB-' + Math.random().toString(36).slice(2, 7).toUpperCase(),
      userId: userId || null, ...data, groupId, deliveryDate: d.date, deliverySlot: slots[d.date], terms_at: at, subtotal: d.subtotal, fee, total,
      discount, coupon: own?.name || '', couponCode: own?.code || '',
      status: 'pendiente', payment: free ? 'pagado' : 'pendiente', paymentMethod: free ? 'cupon' : form.payment_method || 'tarjeta', createdAt: at,
      history: [{ type: 'status', value: 'pendiente', at }, ...(free ? [{ type: 'payment', value: 'pagado', at }] : [])],
      items: d.lines.map(({ item, n }) => ({
        itemId: item.isCustom ? 'arma' : item.baseId, // para "Volver a pedir"
        entradaId: item.entrada || null,
        name: item.name, detail: item.detail || '', price: item.price, qty: n,
      })),
    }
  })
  writeLocal([...orders, ...readLocal()])
  orders.filter((o) => o.couponCode).forEach((o) => spendLocalCoupon(o.couponCode, { userId, order: o.code, date: o.deliveryDate }))
  return orders.map((o) => ({ code: o.code, date: o.deliveryDate, slot: o.deliverySlot, total: o.total }))
}

// Pedidos del cliente registrado, ya normalizados (para "Mi cuenta")
// { code, mode, total, status, payment, method, phone, createdAt, history, items: [{ itemId, name, detail, qty }] }
export async function listMyOrders(userId) {
  if (supabaseConfigurado) {
    const { data, error } = await supabase
      .from('orders')
      .select('code, mode, total, status, payment_status, payment_method, phone, history, created_at, delivery_date, delivery_slot, order_items(item_id, name, detail, qty)')
      .eq('user_id', userId) // un admin puede leer todos los pedidos; aquí solo los suyos
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw new Error(error.message)
    return data.map((o) => ({
      code: o.code, mode: o.mode, total: Number(o.total), status: o.status, payment: o.payment_status,
      method: o.payment_method, phone: o.phone, createdAt: o.created_at, history: o.history || [], deliverySlot: o.delivery_slot, deliveryDate: o.delivery_date,
      items: o.order_items.map((i) => ({ itemId: i.item_id, name: i.name, detail: i.detail || '', qty: i.qty })),
    }))
  }
  return readLocal().filter((o) => o.userId === userId).map((o) => ({
    code: o.code, mode: o.mode, total: o.total, status: o.status, payment: o.payment || 'pendiente',
    method: o.paymentMethod || 'tarjeta', phone: o.phone, createdAt: o.createdAt, history: o.history || [], deliverySlot: o.deliverySlot || null, deliveryDate: o.deliveryDate || null,
    items: o.items.map((i) => ({ itemId: i.itemId || null, name: i.name, detail: i.detail || '', qty: i.qty })),
  }))
}

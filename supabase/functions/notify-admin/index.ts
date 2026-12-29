// Edge Function: avisa al celular del negocio cuando entra un pedido nuevo.
// - { code }: la llama la base de datos al guardarse un pedido (disparador de la etapa 13). No lleva clave porque
//   solo avisa una vez por pedido, con pedidos recién creados, y no devuelve ningún dato.
// - { test: true, endpoint }: botón "Probar" del panel; solo para administradores.
//
// Despliegue:  supabase functions deploy notify-admin --no-verify-jwt
// Usa los mismos secretos VAPID que notify-order.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { sendWebPush } from '../notify-order/webpush.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const FRESH_MS = 15 * 60 * 1000
const PAY = { yape: 'Yape', plin: 'Plin', tarjeta: 'tarjeta' }

// '12:30-13:00' -> '12:30 a 1:00'
const hour = (t) => { const [h, m] = t.split(':'); return `${Number(h) > 12 ? Number(h) - 12 : Number(h)}:${m}` }
const slotText = (id) => (id ? id.split('-').map(hour).join(' a ') : '')

// Día de entrega cuando no es hoy: '2026-12-30' -> 'miércoles 30'
const dayText = (date) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())
  if (!date || date === today) return ''
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', timeZone: 'UTC' }).replace(',', '')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  const vapid = {
    publicKey: Deno.env.get('VAPID_PUBLIC_KEY'),
    privateKey: Deno.env.get('VAPID_PRIVATE_KEY'),
    subject: Deno.env.get('VAPID_SUBJECT'),
  }
  if (!vapid.publicKey || !vapid.privateKey || !vapid.subject) return json({ error: 'Los avisos no están configurados.' }, 500)

  const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))
  let input
  try { input = await req.json() } catch { return json({ error: 'Solicitud inválida.' }, 400) }

  const { data: admins } = await db.from('admins').select('user_id')
  const ids = (admins || []).map((a) => a.user_id)

  // Envía a cada dispositivo; los que ya no existen se borran
  const send = async (list, message) => {
    const text = JSON.stringify(message)
    const results = await Promise.all(list.map(async (d) => {
      try {
        let status = await sendWebPush(d, text, vapid)
        if (status === 429 || status >= 500) status = await sendWebPush(d, text, vapid)
        if (status === 404 || status === 410) await db.from('admin_devices').delete().eq('id', d.id)
        return status >= 200 && status < 300
      } catch {
        return false
      }
    }))
    return results.filter(Boolean).length
  }

  if (input.test) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
    const { data: auth } = await db.auth.getUser(token)
    if (!auth?.user) return json({ error: 'No autorizado' }, 401)
    if (!ids.includes(auth.user.id)) return json({ error: 'No autorizado' }, 403)
    const { data: mine } = await db.from('admin_devices').select('id, endpoint, p256dh, auth')
      .eq('user_id', auth.user.id).eq('endpoint', String(input.endpoint || ''))
    const sent = await send(mine || [], { kind: 'admin', title: 'Prueba de avisos', body: 'Así te avisaremos cuando entre un pedido.', code: 'prueba', url: '/#/admin' })
    return json({ sent })
  }

  // Se reserva el aviso: si llegan dos llamadas del mismo pedido, solo la primera avisa
  const { data: order } = await db.from('orders').update({ admin_notified_at: new Date().toISOString() })
    .eq('code', String(input.code || '').trim().toUpperCase())
    .is('admin_notified_at', null)
    .gt('created_at', new Date(Date.now() - FRESH_MS).toISOString())
    .select('code, mode, total, payment_method, delivery_date, delivery_slot, order_items(qty)').maybeSingle()
  if (!order || !ids.length) return json({ ok: true })

  const { data: devices } = await db.from('admin_devices').select('id, endpoint, p256dh, auth').in('user_id', ids)
  const free = order.payment_method === 'cupon' // el cupón cubre todo: no hay nada que cobrar
  const units = (order.order_items || []).reduce((n, i) => n + i.qty, 0)
  // Sin nombre, celular ni dirección: el aviso se ve con la pantalla bloqueada
  await send(devices || [], {
    kind: 'admin',
    title: free ? 'Nuevo pedido · Menú gratis' : `Nuevo pedido · S/ ${Number(order.total).toFixed(2)}`,
    body: [
      `${units} ${units === 1 ? 'producto' : 'productos'}`,
      order.mode === 'recojo' ? 'Recojo' : 'Delivery',
      [dayText(order.delivery_date), slotText(order.delivery_slot)].filter(Boolean).join(' '),
      free ? 'Con cupón, nada que cobrar' : `Falta confirmar ${PAY[order.payment_method] || 'el pago'}`,
    ].filter(Boolean).join(' · '),
    code: order.code,
    url: `/#/admin?pedido=${order.code}`,
  })
  return json({ ok: true })
})

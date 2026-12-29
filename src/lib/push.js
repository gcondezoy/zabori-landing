// Notificaciones del navegador para seguir un pedido, con o sin cuenta.
// Cada pedido guarda su propia suscripción; la función notify-order las usa al cambiar el estado.
import { supabase, supabaseConfigurado } from './supabase'

const PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY
const DONE_KEY = 'zabori-push-orders'
const PHONE_KEY = 'zabori-push-phones' // para abrir el seguimiento directo al tocar la notificación

export const pushConfigurado = Boolean(PUBLIC_KEY && supabaseConfigurado)

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

const doneList = () => {
  try { return JSON.parse(localStorage.getItem(DONE_KEY)) || [] } catch { return [] }
}

// 'off' | 'ios-install' | 'unsupported' | 'denied' | 'done' | 'ready'
export function pushState(code) {
  if (!pushConfigurado) return 'off'
  if (isIos() && !isInstalled()) return 'ios-install' // en iPhone solo funciona con la web instalada
  if (!supported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission === 'granted' && doneList().includes(code)) return 'done'
  return 'ready'
}

function keyBytes(base64url) {
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

// Pide permiso y suscribe este navegador. Devuelve la suscripción, o null si no dio permiso.
async function subscribeBrowser() {
  try {
    const registration = await navigator.serviceWorker.register('/sw.js')
    if (await Notification.requestPermission() !== 'granted') return null
    const ready = await navigator.serviceWorker.ready
    return await ready.pushManager.getSubscription()
      || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) })
  } catch {
    // El navegador responde en inglés y con detalles técnicos
    throw new Error('Este navegador no pudo activar los avisos. Prueba con Chrome o Safari actualizado.')
  }
}

// Debe llamarse al tocar un botón: los navegadores no piden permiso de otra forma
export async function enablePush(codes, phone) {
  const subscription = await subscribeBrowser()
  if (!subscription) return Notification.permission
  const last4 = (phone || '').replace(/\D/g, '').slice(-4)
  const results = await Promise.all(codes.map((code) => supabase.rpc('save_push_subscription', { p_code: code, p_phone: last4, p_sub: subscription.toJSON() })))
  if (results.some(({ data, error }) => error || data !== true)) throw new Error('No pudimos activar los avisos. Inténtalo de nuevo.')
  try {
    localStorage.setItem(DONE_KEY, JSON.stringify([...doneList().slice(-19), ...codes]))
    const phones = JSON.parse(localStorage.getItem(PHONE_KEY)) || {}
    localStorage.setItem(PHONE_KEY, JSON.stringify({ ...phones, ...Object.fromEntries(codes.map((c) => [c, last4])) }))
  } catch { /* solo evita repetir el botón */ }
  return 'granted'
}

export function pushPhone(code) {
  try { return (JSON.parse(localStorage.getItem(PHONE_KEY)) || {})[code] || '' } catch { return '' }
}

// Llama a fn(código) cuando llega una notificación con la web abierta. Devuelve cómo dejar de escuchar.
export function onOrderPush(fn) {
  if (!('serviceWorker' in navigator)) return () => {}
  const listener = (e) => { if (e.data?.type === 'order-update') fn(e.data.code) }
  navigator.serviceWorker.addEventListener('message', listener)
  return () => navigator.serviceWorker.removeEventListener('message', listener)
}

/* ---------- Panel ---------- */

// Cuántos dispositivos recibirán los avisos de este pedido (null si no se pudo saber)
export async function pushCount(orderId) {
  if (!pushConfigurado) return null
  const { count, error } = await supabase.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('order_id', orderId)
  return error ? null : count
}

// event: 'status' | 'payment'. Devuelve { sent, total }, o null si no se pudo avisar: nunca frena el cambio de estado.
export async function notifyOrder(code, event = 'status') {
  if (!pushConfigurado) return null
  try {
    const { data, error } = await supabase.functions.invoke('notify-order', { body: { code, event } })
    return error ? null : data
  } catch {
    return null
  }
}

/* ---------- Avisos de pedidos nuevos para el negocio ---------- */

const currentSubscription = async () => {
  const registration = await navigator.serviceWorker.getRegistration()
  return (await registration?.pushManager.getSubscription()) || null
}

// { state: 'off' | 'ios-install' | 'unsupported' | 'denied' | 'ready' | 'done' | 'error', devices }
export async function adminPushState() {
  if (!pushConfigurado) return { state: 'off', devices: 0 }
  const { data, error } = await supabase.from('admin_devices').select('endpoint')
  if (error) return { state: 'error', devices: 0 }
  const devices = data.length
  if (isIos() && !isInstalled()) return { state: 'ios-install', devices }
  if (!supported()) return { state: 'unsupported', devices }
  if (Notification.permission === 'denied') return { state: 'denied', devices }
  const sub = Notification.permission === 'granted' ? await currentSubscription() : null
  return { state: sub && data.some((d) => d.endpoint === sub.endpoint) ? 'done' : 'ready', devices }
}

// Debe llamarse al tocar un botón
export async function enableAdminPush() {
  const subscription = await subscribeBrowser()
  if (!subscription) return false // no dio permiso
  const { data, error } = await supabase.rpc('save_admin_device', { p_sub: subscription.toJSON() })
  if (error || data !== true) throw new Error('No pudimos activar los avisos. Inténtalo de nuevo.')
  return true
}

// Solo se borra del negocio: el navegador puede seguir recibiendo avisos de sus propios pedidos
export async function disableAdminPush() {
  const sub = await currentSubscription()
  if (!sub) return
  const { error } = await supabase.from('admin_devices').delete().eq('endpoint', sub.endpoint)
  if (error) throw new Error('No pudimos quitar los avisos. Inténtalo de nuevo.')
}

export async function testAdminPush() {
  const sub = await currentSubscription()
  const { data, error } = await supabase.functions.invoke('notify-admin', { body: { test: true, endpoint: sub?.endpoint } })
  if (error || !data?.sent) throw new Error('No salió el aviso de prueba. Quita los avisos y vuelve a activarlos.')
}

// Llama a fn() cuando llega el aviso de un pedido nuevo con el panel abierto
export function onAdminPush(fn) {
  if (!('serviceWorker' in navigator)) return () => {}
  const listener = (e) => { if (e.data?.type === 'admin-order') fn(e.data.code) }
  navigator.serviceWorker.addEventListener('message', listener)
  return () => navigator.serviceWorker.removeEventListener('message', listener)
}

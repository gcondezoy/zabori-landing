import { useEffect, useState } from 'react'
import { site } from '../config/site'
import { useMenu } from '../context/MenuContext'
import { ORDER_DAYS, addDays, dowOf, isOpenDate, whenText } from '../lib/week'
import { todayLima } from '../lib/promos'

const hh = (h) => `${String(h).padStart(2, '0')}:00`

// Fuera de horario también se puede pedir: para el próximo día de atención
function nextText(closures) {
  const today = todayLima()
  for (let i = 1; i <= 60; i++) {
    const d = addDays(today, i)
    if (!isOpenDate(d, closures)) continue
    if (i < ORDER_DAYS) return `ya puedes pedir para ${whenText(d)}`
    return `volvemos el ${new Date(`${d}T12:00:00`).toLocaleDateString('es-PE', { day: 'numeric', month: 'long' })}`
  }
  return 'volvemos pronto'
}

export function todayStatus(closures = [], now = new Date()) {
  const h = now.getHours() + now.getMinutes() / 60
  const today = todayLima()
  const next = nextText(closures)
  if (!site.openDays.includes(dowOf(today))) return { open: false, text: `Hoy descansamos · ${next}` }
  const closed = closures.find((c) => c.day === today)
  if (closed && h < site.closeHour) return { open: false, text: `Hoy no recibimos pedidos${closed.reason ? ` (${closed.reason})` : ''} · ${next}` }
  if (h < site.openHour) return { open: false, text: `Abrimos hoy a las ${hh(site.openHour)} · ya puedes pedir` }
  if (h < site.closeHour) return { open: true, text: `Abierto ahora · pedidos para hoy hasta las ${hh(site.closeHour)}` }
  return { open: false, text: `Cerrado por hoy · ${next}` }
}

// Estado de atención; se actualiza cada minuto
export function useTodayStatus() {
  const { avail } = useMenu()
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60000)
    return () => clearInterval(t)
  }, [])
  return todayStatus(avail.closures)
}

export default function TodayBadge() {
  const s = useTodayStatus()
  return (
    <div className="today">
      <span className={`today-status${s.open ? ' open' : ''}`}><i aria-hidden="true" />{s.text}</span>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { site } from '../config/site'
import { useMenu } from '../context/MenuContext'
import { DAY_NAMES as DAYS, isOpenDate } from '../lib/week'
import { closedToday } from '../lib/availability'

const hh = (h) => `${String(h).padStart(2, '0')}:00`

// Próximo día de atención a partir de mañana, saltando los días cerrados
export function nextOpenDay(closures = [], from = new Date()) {
  const d = new Date(from)
  for (let i = 1; i <= 60; i++) {
    d.setDate(d.getDate() + 1)
    if (!isOpenDate(d, closures)) continue
    if (i === 1) return 'mañana'
    return i < 7 ? `el ${DAYS[d.getDay()]}` : `el ${d.toLocaleDateString('es-PE', { day: 'numeric', month: 'long' })}`
  }
  return 'pronto'
}

export function todayStatus(closures = [], now = new Date()) {
  const h = now.getHours() + now.getMinutes() / 60
  const back = `volvemos ${nextOpenDay(closures, now)} desde las ${hh(site.openHour)}`
  if (!site.openDays.includes(now.getDay())) return { open: false, text: `Hoy descansamos · ${back}` }
  const closed = closedToday(closures)
  if (closed && h < site.closeHour) return { open: false, text: `Hoy no recibimos pedidos${closed.reason ? ` (${closed.reason})` : ''} · ${back}` }
  if (h < site.openHour) return { open: false, text: `Abrimos hoy a las ${hh(site.openHour)}` }
  if (h < site.closeHour) return { open: true, text: `Abierto ahora · pedidos hasta las ${hh(site.closeHour)}` }
  return { open: false, text: `Cerrado por hoy · ${back}` }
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

// Fecha del menú + estado de atención
export default function TodayBadge() {
  const { day } = useMenu()
  const date = `${DAYS[day.day]} ${day.date.getDate()} de ${day.date.toLocaleDateString('es-PE', { month: 'long' })}`
  const s = useTodayStatus()
  return (
    <div className="today">
      <span className="today-date">Menú del {date}</span>
      <span className={`today-status${s.open ? ' open' : ''}`}><i aria-hidden="true" />{s.text}</span>
    </div>
  )
}

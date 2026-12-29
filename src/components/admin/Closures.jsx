import { useState } from 'react'
import { CalendarX, Prohibit } from '@phosphor-icons/react'
import { useMenu } from '../../context/MenuContext'
import { closeDay, closedToday, reopenDay } from '../../lib/availability'
import { isOpenDate } from '../../lib/week'
import { isOpen } from '../../lib/admin'
import { todayLima } from '../../lib/promos'
import { site } from '../../config/site'

const asDate = (day) => new Date(`${day}T12:00:00`)
const dayText = (day) => asDate(day).toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' })

function useClosures(onSaved) {
  const { avail, refreshAvail } = useMenu()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = async (action) => {
    setBusy(true); setErr('')
    try { await action(); await refreshAvail(); await onSaved?.(); return true } catch (e) { setErr(e.message); return false } finally { setBusy(false) }
  }
  return { closures: avail.closures, ready: avail.ready, busy, err, run }
}

// Dejar de recibir pedidos por hoy (cocina llena, imprevisto) y volver a abrir. Solo aparece en horas de atención.
export function TodaySwitch({ orders }) {
  const { closures, ready, busy, err, run } = useClosures()
  const now = new Date()
  if (!ready || !site.openDays.includes(now.getDay()) || now.getHours() >= site.closeHour) return null
  const closed = closedToday(closures)
  const today = todayLima()
  const waiting = (orders || []).filter((o) => o.deliveryDate === today && isOpen(o)).length

  const pause = () => window.confirm('¿Dejar de recibir pedidos para hoy? La web lo avisará a los clientes y podrán pedir para otros días. Puedes volver a abrir cuando quieras.')
    && run(() => closeDay(today))

  return (
    <div className={`today-sw${closed ? ' off' : ''}`}>
      <span role="status">
        <i aria-hidden="true" />
        {closed ? <b>Hoy no recibes pedidos{closed.reason && ` (${closed.reason})`}</b> : <b>Recibiendo pedidos para hoy</b>}
        {closed && waiting > 0 && <small>{waiting === 1 ? 'Sigue en pie 1 pedido sin entregar.' : `Siguen en pie ${waiting} pedidos sin entregar.`}</small>}
      </span>
      {closed
        ? <button key="abrir" className="btn primary small" disabled={busy} onClick={() => run(() => reopenDay(today))}>{busy ? 'Abriendo…' : 'Volver a recibir'}</button>
        : <button key="pausar" className="btn ghost small" disabled={busy} onClick={pause}><Prohibit size={16} weight="bold" /> {busy ? 'Cerrando…' : 'Pausar hoy'}</button>}
      {err && <span className="form-err" role="alert">{err}</span>}
    </div>
  )
}

// Feriados y días sin atención, con anticipación
export function ClosuresCard({ orders, onSaved }) {
  const { closures, busy, err, run } = useClosures(onSaved)
  const today = todayLima()
  const [day, setDay] = useState('')
  const [reason, setReason] = useState('')
  const already = closures.some((c) => c.day === day)
  const waiting = (orders || []).filter((o) => o.deliveryDate === day && isOpen(o)).length
  const dayOff = day && !isOpenDate(day) // domingo: ya es día sin atención

  const add = async (e) => {
    e.preventDefault()
    if (await run(() => closeDay(day, reason))) { setDay(''); setReason('') }
  }

  return (
    <div className="panel-card cu-group">
      <h3 className="card-title">Días cerrados</h3>
      <p className="muted bo-help">Para feriados o días sin atención. La web no recibe pedidos ese día y muestra cuándo vuelves.</p>
      {closures.length > 0 && (
        <ul className="cl-list">
          {closures.map((c) => (
            <li key={c.day}>
              <CalendarX size={20} weight="bold" aria-hidden="true" />
              <span><b>{dayText(c.day)}{c.day === today && ' (hoy)'}</b>{c.reason && <small>{c.reason}</small>}</span>
              <button className="btn ghost small" disabled={busy} onClick={() => run(() => reopenDay(c.day))} aria-label={`Reabrir el ${dayText(c.day)}`}>Reabrir</button>
            </li>
          ))}
        </ul>
      )}
      <form className="cl-form" onSubmit={add}>
        <label>Día<input type="date" required min={today} value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <label>Motivo (lo ve el cliente)<input maxLength={80} value={reason} placeholder="Ej. Feriado por Año Nuevo" onChange={(e) => setReason(e.target.value)} /></label>
        <button className="btn primary small" disabled={busy || !day || !!dayOff}>{busy ? 'Guardando…' : already ? 'Actualizar motivo' : 'Cerrar ese día'}</button>
      </form>
      {dayOff && <p className="muted bo-help">Ese día no atiendes normalmente, no hace falta cerrarlo.</p>}
      {waiting > 0 && <p className="cl-warn" role="status">Ya tienes {waiting === 1 ? '1 pedido' : `${waiting} pedidos`} para ese día. Cerrar el día no {waiting === 1 ? 'lo' : 'los'} cancela: revísa{waiting === 1 ? 'lo' : 'los'} en Pedidos.</p>}
      {err && <p className="form-err" role="alert">{err}</p>}
    </div>
  )
}

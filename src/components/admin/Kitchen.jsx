import { useMemo, useState } from 'react'
import { Gift, Motorcycle, Note, Storefront, Warning } from '@phosphor-icons/react'
import { kitchen } from '../../lib/stats'
import { nowLima, slotLabel } from '../../lib/availability'
import { todayLima } from '../../lib/promos'
import { isOpen } from '../../lib/admin'
import { dayTitle, whenText } from '../../lib/week'

function Rows({ title, rows }) {
  if (!rows.length) return null
  return (
    <div className="k-block">
      <h4>{title}</h4>
      <ul>{rows.map((r) => <li key={r.name}><b>{r.qty}</b><span>{r.name}</span></li>)}</ul>
    </div>
  )
}

function Group({ g, title, late }) {
  const pickup = g.orders - g.delivery
  return (
    <article className={`k-card${late ? ' late' : ''}`}>
      <header>
        <h3>{title}</h3>
        {late && <span className="k-late">Ya pasó su hora</span>}
        <p>
          {g.orders} pedido{g.orders === 1 ? '' : 's'}
          {g.delivery > 0 && <span><Motorcycle size={16} /> {g.delivery} delivery</span>}
          {pickup > 0 && <span><Storefront size={16} /> {pickup} recojo</span>}
        </p>
      </header>
      <Rows title="Platos y shots" rows={g.dishes} />
      <Rows title="Entradas" rows={g.entradas} />
      <Rows title="Arma tu plato" rows={g.custom} />
      <Rows title="Táper de los menús" rows={g.tapers} />
      {g.gifts.length > 0 && (
        <div className="k-block k-gifts">
          <h4><Gift size={16} weight="fill" /> {g.gifts.length === 1 ? '1 menú gratis' : `${g.gifts.length} menús gratis`} (ya sumado arriba)</h4>
          {g.gifts.map((n) => <p key={n.code}><b>{n.name}</b> ({n.code})</p>)}
        </div>
      )}
      {g.notes.length > 0 && (
        <div className="k-block k-notes">
          <h4><Note size={16} weight="fill" /> Indicaciones</h4>
          {g.notes.map((n) => <p key={n.code}><b>{n.name}</b> ({n.code}): {n.text}</p>)}
        </div>
      )}
    </article>
  )
}

// Qué cocinar cada día, sumado por horario. Se actualiza con los pedidos del panel.
export default function Kitchen({ orders, onUnpaid }) {
  const today = todayLima()
  const [picked, setDay] = useState(today)
  // Hoy y los días que ya tienen pedidos
  const days = useMemo(() => [...new Set([today, ...orders.filter((o) => o.deliveryDate > today && isOpen(o)).map((o) => o.deliveryDate)])].sort(), [orders, today])
  const day = days.includes(picked) ? picked : today
  const when = whenText(day)
  const k = useMemo(() => kitchen(orders, day), [orders, day])
  const time = nowLima()

  return (
    <div className="kitchen">
      {days.length > 1 && (
        <div className="tabs k-days">
          {days.map((d) => <button key={d} className={d === day ? 'tab on' : 'tab'} aria-pressed={d === day} onClick={() => setDay(d)}>{dayTitle(d)}</button>)}
        </div>
      )}
      <p className="muted">Pedidos para {when} pagados y sin entregar. Al marcar un pedido como entregado, se descuenta de aquí.</p>
      {k.unpaid > 0 && (
        <button className="k-unpaid" onClick={onUnpaid}>
          <Warning size={18} weight="fill" /> {k.unpaid === 1 ? `1 pedido para ${when} no se cuenta: falta confirmar su pago.` : `${k.unpaid} pedidos para ${when} no se cuentan: falta confirmar su pago.`} <u>Revisar</u>
        </button>
      )}
      {k.groups.length === 0 ? <p className="muted empty-box">No hay nada por preparar para {when}.</p> : (
        <div className="k-grid">
          {k.groups.map((g) => <Group key={g.slot || 'sin'} g={g} title={g.slot ? slotLabel(g.slot) : 'Sin horario'} late={day === today && !!g.slot && g.slot.slice(6) <= time} />)}
          {k.groups.length > 1 && <Group g={{ ...k.total, notes: [], gifts: [] }} title={`Total para ${when}`} />}
        </div>
      )}
    </div>
  )
}

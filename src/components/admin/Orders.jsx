import { Fragment, useEffect, useMemo, useState } from 'react'
import { MagnifyingGlass, DownloadSimple, FunnelSimple, Motorcycle, Storefront, WhatsappLogo } from '@phosphor-icons/react'
import { STATUS, PAYMENT, byDelivery, dueDay, isOpen, isUnpaid, payQuestion, totalOf, unpaidTogether, updateOrder, whatsappLink } from '../../lib/admin'
import { dayTitle, whenText } from '../../lib/week'
import { notifyOrder } from '../../lib/push'
import { todayLima } from '../../lib/promos'
import { inRange, ordersCSV, download, timeAgo } from '../../lib/stats'
import { money } from '../../config/site'
import { slotLabel } from '../../lib/availability'
import { GiftPill, RangeTabs, StatusPill, PayPill } from './ui'
import OrderDetail from './OrderDetail'
import Kitchen from './Kitchen'

const VIEWS = [
  { id: 'activos', label: 'En curso', test: isOpen },
  { id: 'cobrar', label: 'Por cobrar', test: isUnpaid },
  { id: 'gratis', label: 'Con menú gratis', test: (o) => Boolean(o.coupon) },
  { id: 'entregados', label: 'Entregados', test: (o) => o.status === 'entregado' },
  { id: 'cancelados', label: 'Cancelados', test: (o) => o.status === 'cancelado' },
  { id: 'todos', label: 'Todos', test: () => true },
]

// Las vistas de trabajo se ordenan y agrupan por hora de entrega; las demás, por lo más reciente
const GROUPED = ['activos', 'cobrar']
const shortDay = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' })
const groupTitle = (o) => {
  const day = dueDay(o)
  const slot = o.deliverySlot ? slotLabel(o.deliverySlot) : 'Sin horario'
  const today = todayLima()
  if (day === today) return `Hoy · ${slot}`
  return `${day > today ? dayTitle(day) : shortDay(day)} · ${slot}`
}

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

export default function Orders({ orders, refresh, focusCode, onFocusDone }) {
  const [view, setView] = useState('activos')
  const [range, setRange] = useState('todo')
  const [q, setQ] = useState('')
  const [mode, setMode] = useState('todos')
  const [slot, setSlot] = useState('todos')
  const [openCode, setOpenCode] = useState(null)
  const [mainView, setMainView] = useState('lista') // 'lista' | 'cocina'
  const [filters, setFilters] = useState(false) // en celular los filtros están plegados
  const [busyCode, setBusyCode] = useState(null)
  const [notice, setNotice] = useState(null) // { ok, text, link } tras un cambio hecho desde la lista

  // Llegar desde Resumen o Clientes con un pedido concreto
  useEffect(() => {
    if (focusCode) { setOpenCode(focusCode); onFocusDone() }
  }, [focusCode, onFocusDone])

  const base = useMemo(() => (orders || []).filter((o) => inRange(o, range)
    && (mode === 'todos' || o.mode === mode)
    && (slot === 'todos' || o.deliverySlot === slot)
    && (!q || norm(`${o.code} ${o.name} ${o.phone} ${o.address}`).includes(norm(q)))), [orders, range, mode, slot, q])
  const slotList = useMemo(() => [...new Set((orders || []).map((o) => o.deliverySlot).filter(Boolean))].sort(), [orders])

  const grouped = GROUPED.includes(view)
  const list = base.filter(VIEWS.find((v) => v.id === view).test)
  const shown = grouped ? list.sort(byDelivery) : list
  const perGroup = {}
  if (grouped) shown.forEach((o) => { const t = groupTitle(o); perGroup[t] = (perGroup[t] || 0) + 1 })
  const filtering = q || mode !== 'todos' || slot !== 'todos' || range !== 'todo'
  const current = (orders || []).find((o) => o.code === openCode)

  // Confirmar el pago o marcar la entrega sin abrir la ficha
  const advance = async (o) => {
    const unpaid = isUnpaid(o)
    const wallet = { yape: 'Yape', plin: 'Plin' }[o.method]
    const together = unpaid ? unpaidTogether(orders, o) : [o]
    const early = !unpaid && dueDay(o) > todayLima() ? `Este pedido es para ${whenText(dueDay(o))}. ` : ''
    if (!window.confirm(unpaid ? payQuestion(together, wallet) : `${early}¿Entregaste el pedido ${o.code} de ${o.name}?`)) return
    setBusyCode(o.code); setNotice(null)
    try {
      for (const x of together) await updateOrder(x, unpaid ? { payment: 'pagado' } : { status: 'entregado' })
      const result = await notifyOrder(o.code, unpaid ? 'payment' : 'status')
      await refresh()
      setNotice({
        ok: true,
        text: `${unpaid ? 'Pago confirmado' : 'Entregado'}: ${together.map((x) => x.code).join(', ')} de ${o.name}.${result?.sent > 0 ? ' Le avisamos al cliente.' : ''}`,
        link: !unpaid && !(result?.sent > 0) ? whatsappLink({ ...o, status: 'entregado' }) : null,
      })
    } catch (e) {
      await refresh()
      setNotice({ ok: false, text: e.message })
    } finally {
      setBusyCode(null)
    }
  }

  const exportCSV = () => {
    const d = new Date().toISOString().slice(0, 10)
    download(`zabori-pedidos-${d}.csv`, ordersCSV(shown, STATUS, PAYMENT))
  }

  if (!orders) return <p className="muted">Cargando…</p>

  return (
    <section className={`orders-panel${filters ? ' filters-open' : ''}`}>
      <div className="section-head">
        <h2>Pedidos</h2>
        <div className="seg-tabs" role="group" aria-label="Vista">
          {[['lista', 'Lista'], ['cocina', 'Cocina']].map(([id, label]) => (
            <button key={id} className={mainView === id ? 'on' : ''} aria-pressed={mainView === id} onClick={() => setMainView(id)}>{label}</button>
          ))}
        </div>
      </div>

      {mainView === 'cocina' ? <Kitchen orders={orders} onUnpaid={() => { setMainView('lista'); setView('cobrar') }} /> : (
        <>
          <button className="o-filter-btn" aria-expanded={filters} onClick={() => setFilters((v) => !v)}>
            <FunnelSimple size={18} weight="bold" /> Buscar y filtrar{filtering ? ' (activo)' : ''}
          </button>
          <div className="toolbar">
            <label className="search">
              <MagnifyingGlass size={18} aria-hidden="true" />
              <input type="search" placeholder="Buscar por código, nombre, celular o dirección" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar pedidos" />
            </label>
            <RangeTabs value={range} onChange={setRange} />
            <select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Modalidad">
              <option value="todos">Delivery y recojo</option>
              <option value="delivery">Solo delivery</option>
              <option value="recojo">Solo recojo</option>
            </select>
            {slotList.length > 0 && (
              <select value={slot} onChange={(e) => setSlot(e.target.value)} aria-label="Horario de entrega">
                <option value="todos">Todos los horarios</option>
                {slotList.map((s) => <option key={s} value={s}>{slotLabel(s)}</option>)}
              </select>
            )}
            <button className="btn ghost small" onClick={exportCSV} disabled={!shown.length}>
              <DownloadSimple size={16} weight="bold" /> Exportar a Excel
            </button>
          </div>

          <div className="tabs">
            {VIEWS.filter((v) => v.id !== 'gratis' || view === 'gratis' || base.some(v.test)).map((v) => (
              <button key={v.id} className={view === v.id ? 'tab on' : 'tab'} onClick={() => setView(v.id)}>
                {v.label} ({base.filter(v.test).length})
              </button>
            ))}
          </div>

          {notice && (
            <p className={`o-notice${notice.ok ? '' : ' bad'}`} role={notice.ok ? 'status' : 'alert'}>
              {notice.text}
              {notice.link && <a href={notice.link} target="_blank" rel="noreferrer"><WhatsappLogo size={16} weight="fill" /> Avisar por WhatsApp</a>}
            </p>
          )}

          {shown.length === 0 ? <p className="muted empty-box">No hay pedidos con estos filtros.</p> : (
            <div className="table-wrap">
              <table className="otable">
                <thead>
                  <tr><th>Pedido</th><th>Cliente</th><th>Entrega</th><th>Detalle</th><th className="num">Total</th><th>Estado</th><th><span className="sr-only">Acción</span></th></tr>
                </thead>
                <tbody>
                  {shown.map((o, k) => {
                    const title = grouped ? groupTitle(o) : ''
                    const together = isUnpaid(o) ? unpaidTogether(orders, o) : []
                    const first = grouped && (k === 0 || groupTitle(shown[k - 1]) !== title)
                    return (
                      <Fragment key={o.code}>
                        {first && <tr className="o-group"><th colSpan={7} scope="rowgroup">{title} <span>{perGroup[title]} pedido{perGroup[title] === 1 ? '' : 's'}</span></th></tr>}
                        <tr onClick={() => setOpenCode(o.code)} tabIndex={0}
                          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpenCode(o.code))}
                          className={`o-row${o.status === 'cancelado' ? ' dim' : ''}`} aria-label={`Abrir pedido ${o.code}`}>
                          <td className="c-code"><b>{o.code}</b><span className="sub">{timeAgo(o.createdAt)}</span></td>
                          <td className="c-client">{o.name}<span className="sub">{o.phone}</span></td>
                          <td className="c-del">
                            <span className="mode">{o.mode === 'delivery' ? <><Motorcycle size={16} /> Delivery</> : <><Storefront size={16} /> Recojo</>}</span>
                            {!grouped && o.deliverySlot && <span className="sub">{shortDay(dueDay(o))} · {slotLabel(o.deliverySlot)}</span>}
                          </td>
                          <td className="c-items">
                            {o.items.map((i, n) => <span key={n} className="o-item">{i.qty}× {i.name}{i.detail && <small>{i.detail}</small>}</span>)}
                            {o.notes && <em>“{o.notes}”</em>}
                          </td>
                          <td className="c-total num"><b>{money(o.total)}</b>{together.length > 1 && <span className="sub">Un pago de {money(totalOf(together))} por {together.length} días</span>}</td>
                          <td className="c-state"><GiftPill order={o} />{o.method !== 'cupon' && <PayPill payment={o.payment} method={o.method} />}{!isOpen(o) && <StatusPill status={o.status} />}</td>
                          <td className="c-act" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                            {(isUnpaid(o) || isOpen(o)) && (
                              <button className={`btn small ${isUnpaid(o) ? 'primary' : 'ghost'}`} disabled={!!busyCode} onClick={() => advance(o)}
                                aria-label={`${isUnpaid(o) ? 'Confirmar pago' : 'Marcar entregado'}: ${o.code}`}>
                                {busyCode === o.code ? 'Guardando…' : isUnpaid(o) ? 'Confirmar pago' : 'Marcar entregado'}
                              </button>
                            )}
                          </td>
                        </tr>
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {current && <OrderDetail key={current.code} order={current} orders={orders} onOpen={setOpenCode} onClose={() => setOpenCode(null)} refresh={refresh} />}
    </section>
  )
}

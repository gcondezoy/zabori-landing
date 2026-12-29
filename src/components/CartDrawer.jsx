import { X, Plus, Minus, Trash } from '@phosphor-icons/react'
import { useCart } from '../context/CartContext'
import { useMenu } from '../context/MenuContext'
import { money } from '../config/site'
import { useExit } from '../lib/useExit'
import { dayTitle, whenText } from '../lib/week'
import { openWeek } from './BuildPromo'

export default function CartDrawer() {
  const { open, setOpen, days, subtotal, count, add, dec, remove, removeDay, setCheckout, room, lineIssue, canAddLine, hasIssues } = useCart()
  const { catalogFor, date } = useMenu()
  const { shown, leaving } = useExit(open)
  if (!shown) return null
  // Se sugiere para el día que se está viendo, o para el primero del pedido
  const extraDay = days.find((d) => d.date === date) || days[0]
  const extras = !extraDay || extraDay.issue ? [] : catalogFor(extraDay.date).items
    .filter((i) => i.cat === 'shots' && !extraDay.lines.some((l) => l.item.baseId === i.id) && room(i.id, extraDay.date) > 0) // lo que aún no está en el pedido
  const go = () => { setOpen(false); setCheckout(true) }
  return (
    <div className={`overlay${leaving ? ' leaving' : ''}`} onClick={() => setOpen(false)}>
      <aside className="drawer" role="dialog" aria-label="Carrito" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h3>Tu pedido</h3>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Cerrar"><X size={22} /></button>
        </div>
        {count === 0 ? (
          <p className="empty">Tu carrito está vacío. Agrega algo del menú.</p>
        ) : (
          <>
            <div className="drawer-scroll">
            {days.map((d) => (
              <section key={d.date} className="cart-day">
                <header>
                  <h4>{dayTitle(d.date)}</h4>
                  {days.length > 1 && <span>{money(d.subtotal)}</span>}
                </header>
                {d.issue && <p className="line-issue" role="alert">{d.issue} <button type="button" className="link" onClick={() => removeDay(d.date)}>Quitar este día</button></p>}
                <ul className="lines">
                  {d.lines.map((l) => {
                    const { item, n } = l
                    const issue = !d.issue && lineIssue(l)
                    return (
                      <li key={item.id}>
                        <div>
                          <strong>{item.name}</strong>
                          {item.detail && <small className="line-detail">{item.detail}</small>}
                          <span key={n} className="bump">{money(item.price * n)}</span>
                          {issue && <small className="line-issue" role="alert">{issue}</small>}
                        </div>
                        <div className="stepper">
                          <button onClick={() => dec(item.id)} aria-label="Quitar uno"><Minus weight="bold" /></button>
                          <span key={n} className="bump">{n}</span>
                          <button onClick={() => add(item.id)} disabled={!canAddLine(l)} aria-label="Agregar uno"><Plus weight="bold" /></button>
                        </div>
                        <button className="icon-btn" onClick={() => remove(item.id)} aria-label="Eliminar"><Trash size={18} /></button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
            {extras.length > 0 && (
              <section className="cart-extras" aria-label="Sugerencias">
                <h4>¿Le sumas un shot{days.length > 1 && ` para ${whenText(extraDay.date)}`}?</h4>
                <ul>
                  {extras.map((i) => (
                    <li key={i.id}>
                      <span><b>{i.name}</b><small>{money(i.price)}</small></span>
                      <button className="btn ghost small" onClick={() => add(`${extraDay.date}>${i.id}`)} aria-label={`Agregar ${i.name}`}><Plus size={14} weight="bold" /> Agregar</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            </div>
            <div className="drawer-foot">
              <div className="row"><span>Subtotal</span><strong key={subtotal} className="bump">{money(subtotal)}</strong></div>
              <button className="btn primary block" disabled={hasIssues} onClick={go}>Continuar</button>
              <div className="drawer-more">
                <button className="btn ghost" onClick={() => setOpen(false)}>Seguir pidiendo</button>
                <button className="btn ghost" onClick={() => { setOpen(false); openWeek() }}>Pedir otro día</button>
              </div>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}

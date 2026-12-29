import { ArrowRight, CalendarDots, ForkKnife, X } from '@phosphor-icons/react'
import { useMenu } from '../context/MenuContext'
import { useCart } from '../context/CartContext'
import { DAY_NAMES, dayLabel, dayTitle, dowOf, whenText } from '../lib/week'
import { menuPrice } from '../lib/menu'
import { money } from '../config/site'

const offText = (d) => (d.closed ? 'Cerrado' : d.full ? 'Lleno' : '')

// Días para pedir: el elegido es el que se ve en la carta y al que se agregan los platos
export function DayStrip({ week, onWeek }) {
  const { dates, date, pickDate } = useMenu()
  const { days } = useCart()
  return (
    <div className="ds">
      <div className="ds-days" role="group" aria-label="¿Para qué día quieres pedir?" style={{ '--n': dates.length }}>
        {dates.map((d) => {
          const off = offText(d)
          const n = days.find((x) => x.date === d.date)?.lines.reduce((s, l) => s + l.n, 0) || 0
          const when = whenText(d.date)
          return (
            <button key={d.date} type="button" className={`ds-day${!week && d.date === date ? ' on' : ''}`} disabled={Boolean(off)}
              aria-pressed={!week && d.date === date} onClick={() => { pickDate(d.date); onWeek(false) }}
              aria-label={`${dayTitle(d.date)}${off ? `, ${off.toLowerCase()}` : ''}${n ? `, ${n} en tu pedido` : ''}`}>
              <small>{when === 'hoy' ? 'Hoy' : DAY_NAMES[dowOf(d.date)].slice(0, 3)}</small>
              <b>{Number(d.date.slice(8))}</b>
              {off && <i>{off}</i>}
              {n > 0 && <span className="ds-n" key={n}>{n}</span>}
            </button>
          )
        })}
      </div>
      <button type="button" className="ds-week" aria-expanded={week} onClick={() => onWeek(!week)}>
        {week ? <><X size={17} weight="bold" /> Cerrar la semana</> : <><CalendarDots size={19} weight="bold" /> Ver toda la semana</>}
      </button>
    </div>
  )
}

// Toda la semana de un vistazo: qué sale cada día, con un botón para pedir ese día
export function WeekOverview({ onPick }) {
  const { dates, catalogFor } = useMenu()
  return (
    <div className="wo">
      {dates.map((d) => {
        const { items, entradas, drink } = catalogFor(d.date)
        const mains = items.filter((i) => i.cat === 'menu')
        const off = offText(d)
        return (
          <article key={d.date} className={`wo-day${off ? ' off' : ''}`}>
            <header>
              <h3>{dayTitle(d.date)}</h3>
              {off ? <span className="wo-off">{off}</span> : mains.length > 0 && <strong>{money(menuPrice(items))}</strong>}
            </header>
            {d.closed ? <p className="wo-note">{d.reason || 'Ese día no atendemos.'}</p>
              : mains.length === 0 ? <p className="wo-note">Aún no publicamos el menú de este día.</p> : (
                <>
                  <ul>
                    {mains.map((m) => (
                      <li key={m.id}>
                        {m.img ? <img src={m.img} alt="" width="64" height="48" loading="lazy" />
                          : <span className="wo-ph" style={{ background: m.tone }}><ForkKnife size={18} weight="duotone" /></span>}
                        {m.name}
                      </li>
                    ))}
                  </ul>
                  <p className="wo-extra">
                    {entradas.length > 0 && <span><b>{entradas.length === 1 ? 'Entrada:' : 'Entradas:'}</b> {entradas.map((e) => e.name).join(', ')}</span>}
                    <span><b>Bebida:</b> {drink}</span>
                  </p>
                </>
              )}
            {!off && mains.length > 0 && (
              <button type="button" className="btn primary small" onClick={() => onPick(d.date)} aria-label={`Pedir para el ${dayLabel(d.date)}`}>
                Pedir para {whenText(d.date)} <ArrowRight size={16} weight="bold" />
              </button>
            )}
          </article>
        )
      })}
    </div>
  )
}

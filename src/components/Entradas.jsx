import { BowlFood, Check } from '@phosphor-icons/react'
import { useMenu } from '../context/MenuContext'
import { useCart } from '../context/CartContext'
import { whenText } from '../lib/week'

const LOW_STOCK = 5 // igual que en los segundos: desde aquí se avisa cuántas quedan

// Entradas del día en la carta. Marcar una es opcional: al agregar el segundo ya sale elegida.
export default function Entradas() {
  const { entradas, stock, date } = useMenu()
  const { entradaPref, setEntradaPref, room } = useCart()
  const withPhotos = entradas.some((e) => e.img)
  const only = entradas.length === 1

  const inside = (e, on, left) => (
    <>
      {withPhotos && (
        <span className="en-photo" style={e.img ? undefined : { background: e.tone }}>
          {e.img ? <img src={e.img} alt="" width="480" height="360" loading="lazy" /> : <BowlFood size={32} weight="duotone" />}
        </span>
      )}
      <span className="en-text">
        <b>{e.name}</b>
        {left <= 0 ? <small className="en-gone">{stock[e.id] === 0 ? whenText(date) === 'hoy' ? 'Agotada por hoy' : 'Agotada' : 'Ya tienes las que quedan'}</small>
          : left <= LOW_STOCK ? <small className="en-low">Quedan {left}</small>
            : e.desc && <small>{e.desc}</small>}
      </span>
      {!only && left > 0 && <span className="en-check" aria-hidden="true">{on && <Check size={15} weight="bold" />}</span>}
    </>
  )

  return (
    <div className="en-block">
      <h3 className="menu-step" id="entradas-title">{only ? 'Tu entrada' : 'Elige tu entrada'}</h3>
      <div className={`en-list n${Math.min(entradas.length, 3)}${withPhotos ? '' : ' no-photos'}`} role="group" aria-labelledby="entradas-title">
        {entradas.map((e) => {
          const left = room(e.id)
          const on = entradaPref === e.id && left > 0
          return only
            ? <div key={e.id} className={`en-card${left <= 0 ? ' gone' : ''}`}>{inside(e, false, left)}</div>
            : (
              <button key={e.id} type="button" className={`en-card${on ? ' on' : ''}${left <= 0 ? ' gone' : ''}`}
                aria-pressed={on} disabled={left <= 0} onClick={() => setEntradaPref(on ? null : e.id)}>
                {inside(e, on, left)}
              </button>
            )
        })}
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { X, Check, Plus, Minus, Drop, BowlFood } from '@phosphor-icons/react'
import { useCart } from '../context/CartContext'
import { useMenu } from '../context/MenuContext'
import { menuKey } from '../lib/build'
import { dayTitle } from '../lib/week'
import { money } from '../config/site'
import { useExit } from '../lib/useExit'

// Al agregar un menú del día: el cliente elige su entrada; la bebida ya viene incluida
export default function MenuPicker() {
  const { pickFor, setPickFor, add, setOpen, room, entradaPref, setEntradaPref } = useCart()
  const { shown: item, leaving } = useExit(pickFor)
  const { entradas, drink, date } = useMenu()
  const [entrada, setEntrada] = useState(null)
  const [qty, setQty] = useState(1)

  // Si ya marcó su entrada en la carta, llega elegida
  useEffect(() => { setEntrada(entradaPref); setQty(1) }, [item]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!item) return
    const onKey = (e) => e.key === 'Escape' && setPickFor(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item, setPickFor])

  if (!item) return null
  const withPhotos = entradas.some((e) => e.img)
  // Con una sola entrada no hay nada que elegir
  const pickedEntrada = [entradas.length === 1 ? entradas[0] : entradas.find((e) => e.id === entrada)].find((e) => e && room(e.id) > 0)
  const missing = entradas.length && !pickedEntrada ? 'Elige tu entrada' : ''
  // No se puede pedir más de lo que queda del segundo ni de la entrada elegida
  const maxQty = Math.min(20, room(item.id), pickedEntrada ? room(pickedEntrada.id) : Infinity)
  const units = Math.max(1, Math.min(qty, maxQty))
  const close = () => setPickFor(null)

  const confirm = () => {
    if (missing) return
    add(menuKey(item.id, pickedEntrada?.id), units)
    setEntradaPref(null) // el próximo menú empieza de cero
    close()
    setOpen(true) // con el plato principal elegido, el siguiente paso suele ser pagar
  }

  return (
    <div className={`overlay center${leaving ? ' leaving' : ''}`} onClick={close}>
      <div className="modal taper-modal" role="dialog" aria-label={`Arma tu menú con ${item.name}`} onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn close" onClick={close} aria-label="Cerrar"><X size={22} /></button>
        <div className="tp-head">
          {item.img && <img src={item.img} alt="" width="72" height="54" />}
          <div>
            <small>{dayTitle(date)}</small>
            <h3>{item.name}</h3>
            <span className="muted">{money(item.price)} con entrada y bebida</span>
          </div>
        </div>

        {entradas.length > 0 && (
          <div className="tp-step">
            <h4>{entradas.length === 1 ? 'Tu entrada' : 'Elige tu entrada'}</h4>
            <div className={`b-options tp-entradas${withPhotos ? ' with-img' : ''}`} role="radiogroup" aria-label="Entrada">
              {entradas.map((e) => {
                const on = pickedEntrada?.id === e.id
                const gone = room(e.id) <= 0
                return (
                  <button key={e.id} type="button" role="radio" aria-checked={on} disabled={gone}
                    className={`b-opt single${withPhotos ? ' has-img' : ''}${on ? ' on' : ''}`} onClick={() => setEntrada(e.id)}>
                    {withPhotos && (e.img
                      ? <img className="b-thumb" src={e.img} alt="" width="240" height="180" />
                      : <span className="b-thumb no-photo" style={{ background: e.tone }}><BowlFood size={30} weight="duotone" /></span>)}
                    <span className="b-check" aria-hidden="true">{on && <Check size={12} weight="bold" />}</span>
                    <span className="b-name">{e.name}{gone ? <small>Agotada</small> : e.desc && <small>{e.desc}</small>}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <p className="tp-drink"><Drop size={18} weight="fill" aria-hidden="true" /> <span>Bebida incluida: <b>{drink}</b></span></p>

        <div className="tp-foot">
          <div className="stepper" aria-label="Cantidad">
            <button type="button" onClick={() => setQty(Math.max(1, units - 1))} aria-label="Uno menos"><Minus weight="bold" /></button>
            <span key={units} className="bump">{units}</span>
            <button type="button" disabled={units >= maxQty} onClick={() => setQty(units + 1)} aria-label="Uno más"><Plus weight="bold" /></button>
          </div>
          <button type="button" className="btn primary tp-add" disabled={Boolean(missing)} onClick={confirm}>
            {missing || `Agregar · ${money(item.price * units)}`}
          </button>
        </div>
      </div>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { X, CreditCard, WhatsappLogo, Copy, Check, MapTrifold, Storefront, Ticket } from '@phosphor-icons/react'
import { useCart } from '../context/CartContext'
import { useAuth } from '../context/AuthContext'
import { createOrders, feeFor } from '../lib/orders'
import { checkCoupon, menuDates, menuValue } from '../lib/coupons'
import { culqiConfigurado, pedirToken, cobrar } from '../lib/culqi'
import { zaboriWhatsapp, rememberOrder } from '../lib/whatsapp'
import { money, site } from '../config/site'
import { LEGAL_VERSION } from '../data/legal'
import { useExit } from '../lib/useExit'
import { slotLabel } from '../lib/availability'
import { dayLabel, dayTitle, whenText } from '../lib/week'
import { useMenu } from '../context/MenuContext'
import AddressPicker from './AddressPicker'
import PushOptIn from './PushOptIn'

const empty = { name: '', phone: '', email: '', mode: 'delivery', address: '', lat: null, lng: null, notes: '', terms: false, slots: {} } // slots = { fecha: horario }
const SLOT_NOTE = { full: 'Lleno', past: 'Ya pasó', closed: 'Cerrado' }
const AVAIL_MS = 30000

// La tarjeta solo se ofrece con las llaves de Culqi: sin ellas no se puede cobrar
const PAY_OPTIONS = [
  { id: 'yape', label: 'Yape', logo: site.wallets.yape.logo },
  { id: 'plin', label: 'Plin', logo: site.wallets.plin.logo },
  ...(culqiConfigurado ? [{ id: 'tarjeta', label: 'Tarjeta', icon: CreditCard }] : []),
]

// Rangos de entrega de un día: los llenos y los que ya pasaron se ven pero no se pueden elegir
function SlotPicker({ mode, day, slots, value, onChange, avail, onRetry }) {
  const when = whenText(day.date)
  return (
    <fieldset className="slots">
      <legend>{mode === 'recojo' ? '¿A qué hora lo recoges ' : '¿A qué hora te lo llevamos '}<b>{when}</b>?</legend>
      {day.issue ? <p className="slot-none" role="alert">{day.issue}</p>
        : avail.failed && !slots.length ? (
          <p className="form-err" role="alert">No pudimos cargar los horarios. <button type="button" className="link" onClick={onRetry}>Reintentar</button></p>
        ) : !avail.ready ? <p className="muted">Cargando horarios…</p> : (
          <div className="slot-options">
            {slots.map((s) => {
              const on = value === s.id
              const off = s.status !== 'open'
              return (
                <label key={s.id} className={`slot${on ? ' on' : ''}${off ? ' off' : ''}`}>
                  <input type="radio" name={`slot-${day.date}`} required value={s.id} checked={on} disabled={off} onChange={() => onChange(s.id)} />
                  <b>{slotLabel(s.id)}</b>
                  {off && <small>{SLOT_NOTE[s.status]}</small>}
                </label>
              )
            })}
          </div>
        )}
    </fieldset>
  )
}

// Cupón de menú gratis: se revisa al aplicarlo y otra vez en el servidor al confirmar
function CouponField({ user, coupon, value, onChange, onApply, onRemove, onAuth, busy, err }) {
  const [open, setOpen] = useState(Boolean(value))
  if (coupon) {
    return (
      <div className="coupon on" role="status">
        <Ticket size={24} weight="fill" />
        <span><b>Menú gratis para {whenText(coupon.date)}</b><small>{coupon.code}</small></span>
        <button type="button" className="link" onClick={onRemove}>Quitar</button>
      </div>
    )
  }
  if (!open) return <button type="button" className="link coupon-open" onClick={() => setOpen(true)}><Ticket size={18} /> Tengo un cupón</button>
  return (
    <div className="coupon">
      <label htmlFor="co-coupon">Cupón</label>
      <div className="coupon-row">
        <input id="co-coupon" value={value} onChange={(e) => onChange(e.target.value)} placeholder="ZABORI-" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (user && value.trim()) onApply() } }} />
        {user && <button type="button" className="btn ghost small" disabled={busy || !value.trim()} onClick={onApply}>{busy ? 'Revisando…' : 'Aplicar'}</button>}
      </div>
      {!user && (
        <p className="coupon-auth">
          Para usar tu cupón necesitas una cuenta.{' '}
          <button type="button" className="link" onClick={() => onAuth('registro')}>Crear cuenta</button>{' · '}
          <button type="button" className="link" onClick={() => onAuth('login')}>Iniciar sesión</button>
        </p>
      )}
      {err && <p className="form-err" role="alert">{err}</p>}
    </div>
  )
}

// En el mensaje va siempre la fecha: 'hoy' o 'mañana' cambian al día siguiente
const whenOf = (date) => `el ${dayLabel(date)}`

// Datos para pagar con Yape o Plin + botón para enviar la captura
function WalletPay({ done }) {
  const w = site.wallets[done.method]
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(w.number.replace(/\s/g, '')); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch {}
  }
  return (
    <div className="wallet">
      <img className="wallet-logo" src={w.logo} alt="" width="56" height="56" />
      <p className="wallet-step">Paga <strong>{money(done.total)}</strong> con {w.label}</p>
      {w.qr
        ? <img className="wallet-qr" src={w.qr} alt={`QR de ${w.label} de ${site.name}`} width="220" height="220" />
        : <div className="wallet-qr empty">QR de {w.label}<br /><small>(se agrega con los datos reales)</small></div>}
      {w.number
        ? (
          <div className="wallet-number">
            <span><small>Número {w.label}</small><b>{w.number}</b><small>{w.holder}</small></span>
            <button type="button" className="icon-btn" onClick={copy} aria-label="Copiar número">
              {copied ? <Check size={18} weight="bold" /> : <Copy size={18} />}
            </button>
          </div>
        )
        : (
          <>
            {w.holder && <p className="wallet-holder">A nombre de <strong>{w.holder}</strong></p>}
            <a className="btn ghost block" href={w.qr} download={`QR-${w.label}-${site.name}.png`}>Guardar QR en mi celular</a>
            <p className="demo-note">¿Pagas desde este mismo celular? Guarda el QR y súbelo desde tu galería en {w.label}.</p>
          </>
        )}
      <a className="btn wa block" target="_blank" rel="noreferrer"
        href={zaboriWhatsapp(`Hola, hice ${done.orders.length > 1 ? 'los pedidos' : 'el pedido'} ${done.orders.map((o) => `${o.code} para ${whenOf(o.date)}`).join(', ')} por ${money(done.total)}${done.orders.length > 1 ? ' en total' : ''}. Te envío la captura de mi pago con ${w.label}.`)}>
        <WhatsappLogo size={20} weight="fill" /> Enviar captura por WhatsApp
      </a>
      <p className="demo-note">{done.orders.length > 1 ? 'Es un solo pago por todos los días. Separamos tus pedidos' : 'Preparamos tu pedido'} apenas confirmemos el pago.</p>
    </div>
  )
}

export default function Checkout() {
  const { checkout, setCheckout, lines, days, subtotal, hasIssues, clear } = useCart()
  const { user, setModal, saveProfile } = useAuth()
  const { avail, catalogFor, refreshAvail } = useMenu()
  const [f, setF] = useState(empty)
  const [method, setMethod] = useState('yape')
  const [paying, setPaying] = useState(false)
  const [done, setDone] = useState(null)
  const [err, setErr] = useState('')
  const [pending, setPending] = useState(null) // pedido ya creado, esperando el cobro con tarjeta

  const [code, setCode] = useState('') // lo que se escribe en el cupón
  const [coupon, setCoupon] = useState(null) // cupón aceptado: { code, name, date }
  const [couponErr, setCouponErr] = useState('')
  const [checking, setChecking] = useState(false)
  const resume = useRef(false) // salió a iniciar sesión: al volver se abre de nuevo su pedido

  useEffect(() => {
    if (user && resume.current) { resume.current = false; setCheckout(true) }
    if (!user) setCoupon(null) // el cupón es de la cuenta
  }, [user, setCheckout])

  const applyCoupon = useCallback(async (text) => {
    setChecking(true); setCouponErr('')
    try { setCoupon(await checkCoupon(text, days, user?.id)) } catch (e) { setCoupon(null); setCouponErr(e.message) } finally { setChecking(false) }
  }, [days, user])

  // Si cambian los días con menú, el cupón puede pasar a otro día o dejar de valer
  const withMenu = menuDates(days).join()
  const checkedFor = useRef('')
  useEffect(() => {
    if (coupon && checkedFor.current !== withMenu) applyCoupon(coupon.code)
    checkedFor.current = withMenu
  }, [withMenu, coupon, applyCoupon])

  // Al abrir el checkout con sesión iniciada, se completan los datos guardados
  useEffect(() => {
    if (!checkout || !user) return
    setF((cur) => ({
      ...cur,
      name: cur.name || user.name || '',
      phone: cur.phone || user.phone || '',
      email: cur.email || user.email || '',
      address: cur.address || user.address || '',
      lat: cur.address ? cur.lat : user.lat ?? null,
      lng: cur.address ? cur.lng : user.lng ?? null,
    }))
  }, [checkout, user])

  const { shown, leaving } = useExit(checkout)
  const box = useRef(null)

  // Se limpia cuando ya salió: no debe verse el formulario mientras se cierra el pedido terminado
  useEffect(() => {
    if (!shown) { setDone(null); setErr(''); setPending(null) }
  }, [shown])

  // Con el pago abierto los horarios se revisan más seguido: se van llenando y van pasando
  const choosing = checkout && !done
  useEffect(() => {
    if (!choosing) return undefined
    refreshAvail()
    const t = setInterval(() => { if (!document.hidden) refreshAvail() }, AVAIL_MS)
    return () => clearInterval(t)
  }, [choosing, refreshAvail])

  // Si un rango elegido se bloqueó mientras tanto (o se quitó ese día), hay que elegir otro
  const openSlot = useCallback((date, id) => catalogFor(date).slots.some((s) => s.id === id && s.status === 'open'), [catalogFor])
  useEffect(() => {
    if (!avail.ready || avail.failed) return
    const valid = Object.entries(f.slots).filter(([date, id]) => days.some((d) => d.date === date) && openSlot(date, id))
    if (valid.length !== Object.keys(f.slots).length) setF((cur) => ({ ...cur, slots: Object.fromEntries(valid) }))
  }, [avail, days, f.slots, openSlot])

  // La misma hora se propone para los demás días que aún no tienen una
  const chooseSlot = (date, id) => setF((cur) => {
    const slots = { ...cur.slots, [date]: id }
    days.forEach((d) => { if (!slots[d.date] && openSlot(d.date, id)) slots[d.date] = id })
    return { ...cur, slots }
  })

  // El botón de confirmar queda abajo: se sube para ver la confirmación
  useEffect(() => { if (done) box.current?.scrollTo(0, 0) }, [done])

  if (!shown) return null

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const offOf = (d) => (coupon?.date === d.date ? menuValue(d) : 0)
  const discount = days.reduce((s, d) => s + offOf(d), 0)
  const fee = days.reduce((s, d) => s + feeFor(f.mode, d.subtotal, offOf(d)), 0)
  const total = subtotal - discount + fee
  const free = total === 0 && subtotal > 0 // el cupón cubre todo
  const many = days.length > 1
  // La tarjeta se cobra pedido por pedido: con varios días se paga con Yape o Plin
  const payOptions = PAY_OPTIONS.filter((o) => !many || o.id !== 'tarjeta')
  const payMethod = payOptions.some((o) => o.id === method) ? method : payOptions[0].id
  const card = !free && payMethod === 'tarjeta'

  const close = () => setCheckout(false)
  const openAuth = (m) => { resume.current = true; setCheckout(false); setModal(m) }
  const goTrack = () => { close(); window.location.hash = '#/seguir' }

  const finish = (order) => {
    const [first] = order.orders
    rememberOrder(first.code, order.phone, first.date)
    setDone(order)
    setPending(null)
    clear()
    setF(empty)
    setCoupon(null); setCode('')
  }

  // Abre Culqi, tokeniza la tarjeta y pide al servidor que cobre el pedido.
  const charge = async (order) => {
    setErr('')
    try {
      // Mientras el cliente llena la tarjeta el botón sigue activo: si cierra la ventana puede reintentar.
      const token = await pedirToken({ amount: order.total, title: `Zabori ${order.orders[0].code}` })
      setPaying(true)
      await cobrar({ code: order.orders[0].code, token, email: order.email })
      finish(order)
    } catch (error) {
      setErr(error.message || 'No pudimos procesar el pago.')
    } finally {
      setPaying(false)
    }
  }

  const pay = async (e) => {
    e.preventDefault()
    setErr('')
    setPaying(true)
    try {
      const deliver = f.mode === 'delivery'
      const form = { ...f, address: deliver ? f.address : '', lat: deliver ? f.lat : null, lng: deliver ? f.lng : null, email: card ? f.email : '', terms_version: LEGAL_VERSION, payment_method: payMethod, coupon: coupon?.code || '' }
      const orders = await createOrders(form, days, user?.id)
      if (user && f.mode === 'delivery' && f.address && f.address !== user.address) {
        saveProfile({ address: f.address, lat: f.lat, lng: f.lng }).catch(() => {})
      }
      const order = { orders, total: orders.reduce((s, o) => s + o.total, 0), mode: f.mode, email: f.email, phone: f.phone, method: orders.every((o) => o.total === 0) ? 'cupon' : payMethod }
      refreshAvail()
      if (!card) {
        // Yape/Plin: se paga fuera y se confirma en el panel
        finish(order)
      } else {
        setPending(order)
        setPaying(false)
        await charge(order)
      }
    } catch (error) {
      setErr(error.message || 'No pudimos registrar tu pedido. Inténtalo de nuevo.')
      if (coupon) applyCoupon(coupon.code) // si el cupón ya no vale, se quita y se dice por qué
      refreshAvail() // pudo llenarse el horario o agotarse un plato
    } finally {
      setPaying(false)
    }
  }

  const wallet = done && ['yape', 'plin'].includes(done.method)
  const gift = done?.method === 'cupon'

  return (
    <div className={`overlay center${leaving ? ' leaving' : ''}`} onClick={close}>
      <div ref={box} className="modal" role="dialog" aria-label="Finalizar pedido" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn close" onClick={close} aria-label="Cerrar"><X size={22} /></button>
        {done ? (
          <div className="done">
            <svg className="done-check" viewBox="0 0 56 56" width="64" height="64" aria-hidden="true">
              <circle cx="28" cy="28" r="26" />
              <path d="M16 29l8 8 16-17" pathLength="1" />
            </svg>
            <h3>{done.orders.length > 1 ? `¡${done.orders.length} días registrados!` : gift ? '¡Tu menú gratis está confirmado!' : wallet ? '¡Pedido registrado!' : '¡Pedido recibido!'}</h3>
            <ul className="done-orders">
              {done.orders.map((o) => (
                <li key={o.code}>
                  <span><b>{dayTitle(o.date)}</b><small>{slotLabel(o.slot)}</small></span>
                  <span><b>{o.code}</b><small>{o.total === 0 ? 'Gratis' : money(o.total)}</small></span>
                </li>
              ))}
            </ul>

            {done.mode === 'recojo' && (
              <p className="pickup-note"><Storefront size={20} /> <span>Recoges en <b>{site.address}</b><br />{site.schedule} · <a href={site.mapsUrl} target="_blank" rel="noreferrer">Cómo llegar</a></span></p>
            )}

            {wallet ? <WalletPay done={done} /> : (
              <>
                <p>Te avisaremos cuando tu pedido esté entregado.</p>
                <p className="demo-note">{gift ? 'No tienes que pagar nada: tu cupón cubre todo.' : 'Pago con tarjeta confirmado. Gracias por tu compra.'}</p>
                <a className="btn wa block" target="_blank" rel="noreferrer"
                  href={zaboriWhatsapp(`Hola, acabo de hacer el pedido ${done.orders[0].code}. Les escribo por si necesitan algún dato.`)}>
                  <WhatsappLogo size={20} weight="fill" /> Seguir mi pedido por WhatsApp
                </a>
              </>
            )}

            <PushOptIn codes={done.orders.map((o) => o.code)} phone={done.phone} />
            <button type="button" className="btn ghost block" onClick={goTrack}><MapTrifold size={18} /> Ver el estado de mi pedido</button>
            <button type="button" className="link" onClick={close}>Volver a la carta</button>
          </div>
        ) : pending ? (
          <div className="done">
            <h3>Pedido {pending.orders[0].code}</h3>
            <p>Total a pagar: <strong>{money(pending.total)}</strong></p>
            {err && <p className="form-err" role="alert">{err}</p>}
            <button className="btn primary block" disabled={paying} onClick={() => charge(pending)}>
              {paying ? 'Procesando…' : 'Pagar con tarjeta'}
            </button>
            <p className="demo-note">Si cierras esta ventana sin pagar, tu pedido no se prepara.</p>
          </div>
        ) : lines.length === 0 ? (
          <p className="empty">Tu carrito está vacío.</p>
        ) : (
          <form onSubmit={pay}>
            <div className="co-col">
            <h3>Finalizar pedido</h3>
            {user ? (
              <p className="guest">Pides como <strong>{user.name || user.email}</strong>.</p>
            ) : (
              <p className="guest">
                Pides como <strong>invitado</strong>, sin crear cuenta.{' '}
                <button type="button" className="link" onClick={() => openAuth('login')}>Iniciar sesión</button>
                {' · '}
                <button type="button" className="link" onClick={() => openAuth('registro')}>Crear cuenta</button>
              </p>
            )}

            <div className="seg">
              {[['delivery', 'Delivery'], ['recojo', 'Recojo']].map(([v, l]) => (
                <label key={v} className={f.mode === v ? 'on' : ''}>
                  <input type="radio" name="mode" value={v} checked={f.mode === v} onChange={set('mode')} /> {l}
                </label>
              ))}
            </div>

            <label>Nombre<input required value={f.name} onChange={set('name')} autoComplete="name" /></label>
            <label>Celular<input required type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" /></label>
            {f.mode === 'delivery' && (
              <AddressPicker address={f.address} lat={f.lat} lng={f.lng}
                onChange={(a) => setF((cur) => ({ ...cur, ...a }))} />
            )}
            {f.mode === 'recojo' && (
              <p className="pickup-note"><Storefront size={20} /> <span>Recoges en <b>{site.address}</b><br />{site.schedule}</span></p>
            )}
            <label>{f.mode === 'delivery' ? 'Referencia (opcional)' : 'Indicaciones (opcional)'}
              <textarea rows={2} value={f.notes} onChange={set('notes')}
                placeholder={f.mode === 'delivery' ? 'Ej. portón negro, 2.º piso, tocar timbre' : ''} />
            </label>
            </div>

            <div className="co-col">
            {days.map((d) => (
              <SlotPicker key={d.date} mode={f.mode} day={d} slots={catalogFor(d.date).slots} value={f.slots[d.date] || ''} avail={avail} onRetry={refreshAvail}
                onChange={(id) => chooseSlot(d.date, id)} />
            ))}

            <CouponField user={user} coupon={coupon} value={code} busy={checking} err={couponErr} onAuth={openAuth}
              onChange={(v) => { setCode(v); setCouponErr('') }} onApply={() => applyCoupon(code)} onRemove={() => { setCoupon(null); setCode('') }} />

            {!free && <fieldset className="paymethod">
              <legend>¿Cómo pagas?</legend>
              <div className="pm-options">
                {payOptions.map(({ id, label, logo, icon: Icon }) => (
                  <label key={id} className={`pm-${id}${payMethod === id ? ' on' : ''}`}>
                    <input type="radio" name="method" value={id} checked={payMethod === id} onChange={() => setMethod(id)} />
                    {logo
                      ? <img className="pm-logo" src={logo} alt="" width="36" height="36" />
                      : <Icon size={36} weight={payMethod === id ? 'fill' : 'regular'} />}
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>}

            {card && (
              <label>Correo
                <input type="email" required value={f.email} onChange={set('email')} autoComplete="email" placeholder="Para el comprobante del pago" />
              </label>
            )}

            <div className="summary">
              {many ? days.map((d) => (
                <div className="row" key={d.date}><span>{dayTitle(d.date)} · {d.lines.reduce((s, l) => s + l.n, 0)} {d.lines.reduce((s, l) => s + l.n, 0) === 1 ? 'producto' : 'productos'}</span><span>{money(d.subtotal)}</span></div>
              )) : <div className="row"><span>Subtotal</span><span>{money(subtotal)}</span></div>}
              {discount > 0 && <div className="row off"><span>Menú gratis{many && ` para ${whenText(coupon.date)}`}</span><span>−{money(discount)}</span></div>}
              {f.mode === 'delivery' && (
                <div className="row"><span>Delivery{many && ` · ${days.length} entregas`}</span><span>{fee ? money(fee) : 'Gratis'}</span></div>
              )}
              <div className="row total"><span>Total</span><strong key={total} className="bump">{money(total)}</strong></div>
              {f.mode === 'delivery' && fee > 0 && (
                <p className="hint">Delivery gratis desde {money(site.freeDeliveryFrom)}{many && ' por día'}.</p>
              )}
            </div>

            <div className="card-demo">
              {free ? 'Tu cupón cubre todo el pedido: no tienes que pagar nada.' : !card
                ? `Al confirmar te mostramos el QR de ${site.wallets[payMethod].label} para pagar${many ? ' todo junto' : ''}.`
                : 'Pago seguro con tarjeta a través de Culqi. Tus datos de tarjeta no pasan por Zabori.'}
            </div>
            <label className="consent">
              <input type="checkbox" required checked={f.terms} onChange={(e) => setF({ ...f, terms: e.target.checked })} />
              <span>Acepto los <a href="#/terminos" target="_blank" rel="noreferrer">Términos y Condiciones</a> y la <a href="#/privacidad" target="_blank" rel="noreferrer">Política de Privacidad</a>.</span>
            </label>
            {err && <p className="form-err" role="alert">{err}</p>}
            <button className="btn primary block" disabled={paying || checking || hasIssues || days.some((d) => !catalogFor(d.date).slots.some((s) => s.status === 'open'))}>
              {paying ? 'Procesando…' : card ? `Pagar ${money(total)}` : free ? 'Confirmar pedido gratis' : `Confirmar pedido · ${money(total)}`}
            </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { X, CreditCard, WhatsappLogo, Copy, Check, MapTrifold, Storefront } from '@phosphor-icons/react'
import { useCart } from '../context/CartContext'
import { useAuth } from '../context/AuthContext'
import { createOrder } from '../lib/orders'
import { culqiConfigurado, pedirToken, cobrar } from '../lib/culqi'
import { zaboriWhatsapp, rememberOrder } from '../lib/whatsapp'
import { money, site } from '../config/site'
import { LEGAL_VERSION } from '../data/legal'
import { useExit } from '../lib/useExit'
import { closedToday, slotLabel } from '../lib/availability'
import { nextOpenDay } from './TodayBadge'
import { useMenu } from '../context/MenuContext'
import AddressPicker from './AddressPicker'
import PushOptIn from './PushOptIn'

const empty = { name: '', phone: '', email: '', mode: 'delivery', address: '', lat: null, lng: null, notes: '', terms: false, delivery_slot: '' }
const SLOT_NOTE = { full: 'Lleno', past: 'Ya pasó', closed: 'Cerrado' }
const AVAIL_MS = 30000

// La tarjeta solo se ofrece con las llaves de Culqi: sin ellas no se puede cobrar
const PAY_OPTIONS = [
  { id: 'yape', label: 'Yape', logo: site.wallets.yape.logo },
  { id: 'plin', label: 'Plin', logo: site.wallets.plin.logo },
  ...(culqiConfigurado ? [{ id: 'tarjeta', label: 'Tarjeta', icon: CreditCard }] : []),
]

// Rangos de entrega: los llenos y los que ya pasaron se ven pero no se pueden elegir
function SlotPicker({ mode, value, onChange, avail, onRetry }) {
  const anyOpen = avail.slots.some((s) => s.status === 'open')
  const closed = closedToday(avail.closures)
  return (
    <fieldset className="slots">
      <legend>{mode === 'recojo' ? '¿A qué hora lo recoges?' : '¿A qué hora te lo llevamos?'}</legend>
      {avail.failed && !avail.slots.length ? (
        <p className="form-err" role="alert">No pudimos cargar los horarios. <button type="button" className="link" onClick={onRetry}>Reintentar</button></p>
      ) : !avail.ready ? <p className="muted">Cargando horarios…</p> : closed ? (
        <p className="slot-none" role="status">Hoy no estamos recibiendo pedidos{closed.reason && ` (${closed.reason})`}. Volvemos {nextOpenDay(avail.closures)}.</p>
      ) : (
        <>
          <div className="slot-options">
            {avail.slots.map((s) => {
              const on = value === s.id
              const off = s.status !== 'open'
              return (
                <label key={s.id} className={`slot${on ? ' on' : ''}${off ? ' off' : ''}`}>
                  <input type="radio" name="delivery_slot" required value={s.id} checked={on} disabled={off} onChange={() => onChange(s.id)} />
                  <b>{slotLabel(s.id)}</b>
                  {off && <small>{SLOT_NOTE[s.status]}</small>}
                </label>
              )
            })}
          </div>
          {!anyOpen && <p className="slot-none" role="status">Por hoy ya no hay horarios disponibles. Revisa nuestro horario de atención.</p>}
        </>
      )}
    </fieldset>
  )
}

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
        href={zaboriWhatsapp(`Hola, hice el pedido ${done.code} por ${money(done.total)}. Te envío la captura de mi pago con ${w.label}.`)}>
        <WhatsappLogo size={20} weight="fill" /> Enviar captura por WhatsApp
      </a>
      <p className="demo-note">Preparamos tu pedido apenas confirmemos el pago.</p>
    </div>
  )
}

export default function Checkout() {
  const { checkout, setCheckout, lines, subtotal, deliveryFor, clear } = useCart()
  const { user, setModal, saveProfile } = useAuth()
  const { avail, refreshAvail } = useMenu()
  const [f, setF] = useState(empty)
  const [method, setMethod] = useState('yape')
  const [paying, setPaying] = useState(false)
  const [done, setDone] = useState(null)
  const [err, setErr] = useState('')
  const [pending, setPending] = useState(null) // pedido ya creado, esperando el cobro con tarjeta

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

  // Si el rango elegido se bloqueó mientras tanto, hay que elegir otro
  useEffect(() => {
    if (!f.delivery_slot || !avail.slots.length) return
    if (avail.slots.find((s) => s.id === f.delivery_slot)?.status !== 'open') setF((cur) => ({ ...cur, delivery_slot: '' }))
  }, [avail.slots, f.delivery_slot])

  // El botón de confirmar queda abajo: se sube para ver la confirmación
  useEffect(() => { if (done) box.current?.scrollTo(0, 0) }, [done])

  if (!shown) return null

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const fee = deliveryFor(f.mode)
  const total = subtotal + fee
  const card = method === 'tarjeta'

  const close = () => setCheckout(false)
  const openAuth = (m) => { setCheckout(false); setModal(m) }
  const goTrack = () => { close(); window.location.hash = '#/seguir' }

  const finish = (order) => {
    rememberOrder(order.code, order.phone)
    setDone(order)
    setPending(null)
    clear()
    setF(empty)
  }

  // Abre Culqi, tokeniza la tarjeta y pide al servidor que cobre el pedido.
  const charge = async (order) => {
    setErr('')
    try {
      // Mientras el cliente llena la tarjeta el botón sigue activo: si cierra la ventana puede reintentar.
      const token = await pedirToken({ amount: order.total, title: `Zabori ${order.code}` })
      setPaying(true)
      await cobrar({ code: order.code, token, email: order.email })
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
      const form = { ...f, address: deliver ? f.address : '', lat: deliver ? f.lat : null, lng: deliver ? f.lng : null, email: card ? f.email : '', terms_version: LEGAL_VERSION, payment_method: method }
      const res = await createOrder(form, lines, user?.id)
      if (user && f.mode === 'delivery' && f.address && f.address !== user.address) {
        saveProfile({ address: f.address, lat: f.lat, lng: f.lng }).catch(() => {})
      }
      const order = { code: res.code, total: res.total, mode: f.mode, email: f.email, phone: f.phone, method, slot: f.delivery_slot }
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
      refreshAvail() // pudo llenarse el horario o agotarse un plato
    } finally {
      setPaying(false)
    }
  }

  const wallet = done && done.method !== 'tarjeta'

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
            <h3>{wallet ? '¡Pedido registrado!' : '¡Pedido recibido!'}</h3>
            <p>Código <strong>{done.code}</strong> · {money(done.total)}</p>
            <p className="done-slot">{done.mode === 'recojo' ? 'Recoges' : 'Entrega'}: <strong>{slotLabel(done.slot)}</strong></p>

            {done.mode === 'recojo' && (
              <p className="pickup-note"><Storefront size={20} /> <span>Recoges en <b>{site.address}</b><br />{site.schedule} · <a href={site.mapsUrl} target="_blank" rel="noreferrer">Cómo llegar</a></span></p>
            )}

            {wallet ? <WalletPay done={done} /> : (
              <>
                <p>Te avisaremos cuando tu pedido esté entregado.</p>
                <p className="demo-note">Pago con tarjeta confirmado. Gracias por tu compra.</p>
                <a className="btn wa block" target="_blank" rel="noreferrer"
                  href={zaboriWhatsapp(`Hola, acabo de hacer el pedido ${done.code}. Les escribo por si necesitan algún dato.`)}>
                  <WhatsappLogo size={20} weight="fill" /> Seguir mi pedido por WhatsApp
                </a>
              </>
            )}

            <PushOptIn code={done.code} phone={done.phone} />
            <button type="button" className="btn ghost block" onClick={goTrack}><MapTrifold size={18} /> Ver el estado de mi pedido</button>
            <button type="button" className="link" onClick={close}>Volver a la carta</button>
          </div>
        ) : pending ? (
          <div className="done">
            <h3>Pedido {pending.code}</h3>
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
            <SlotPicker mode={f.mode} value={f.delivery_slot} avail={avail} onRetry={refreshAvail}
              onChange={(delivery_slot) => setF((cur) => ({ ...cur, delivery_slot }))} />

            <fieldset className="paymethod">
              <legend>¿Cómo pagas?</legend>
              <div className="pm-options">
                {PAY_OPTIONS.map(({ id, label, logo, icon: Icon }) => (
                  <label key={id} className={`pm-${id}${method === id ? ' on' : ''}`}>
                    <input type="radio" name="method" value={id} checked={method === id} onChange={() => setMethod(id)} />
                    {logo
                      ? <img className="pm-logo" src={logo} alt="" width="36" height="36" />
                      : <Icon size={36} weight={method === id ? 'fill' : 'regular'} />}
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            {card && (
              <label>Correo
                <input type="email" required value={f.email} onChange={set('email')} autoComplete="email" placeholder="Para el comprobante del pago" />
              </label>
            )}

            <div className="summary">
              <div className="row"><span>Subtotal</span><span>{money(subtotal)}</span></div>
              {f.mode === 'delivery' && (
                <div className="row"><span>Delivery</span><span>{fee ? money(fee) : 'Gratis'}</span></div>
              )}
              <div className="row total"><span>Total</span><strong key={total} className="bump">{money(total)}</strong></div>
              {f.mode === 'delivery' && fee > 0 && (
                <p className="hint">Delivery gratis desde {money(site.freeDeliveryFrom)}.</p>
              )}
            </div>

            <div className="card-demo">
              {!card
                ? `Al confirmar te mostramos el QR de ${site.wallets[method].label} para pagar.`
                : 'Pago seguro con tarjeta a través de Culqi. Tus datos de tarjeta no pasan por Zabori.'}
            </div>
            <label className="consent">
              <input type="checkbox" required checked={f.terms} onChange={(e) => setF({ ...f, terms: e.target.checked })} />
              <span>Acepto los <a href="#/terminos" target="_blank" rel="noreferrer">Términos y Condiciones</a> y la <a href="#/privacidad" target="_blank" rel="noreferrer">Política de Privacidad</a>.</span>
            </label>
            {err && <p className="form-err" role="alert">{err}</p>}
            <button className="btn primary block" disabled={paying || !avail.slots.some((s) => s.status === 'open')}>
              {paying ? 'Procesando…' : card ? `Pagar ${money(total)}` : `Confirmar pedido · ${money(total)}`}
            </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

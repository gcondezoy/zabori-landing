import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Plus, Minus, ForkKnife } from '@phosphor-icons/react'
import { categories } from '../data/menu'
import { useMenu } from '../context/MenuContext'
import { money } from '../config/site'
import { useCart } from '../context/CartContext'
import Reveal from './Reveal'
import TodayBadge from './TodayBadge'
import BuildPlate from './BuildPlate'
import SwipeRail from './SwipeRail'
import Entradas from './Entradas'
import { needsPick } from '../lib/build'
import { menuPrice } from '../lib/menu'
import { dayLabel, whenText } from '../lib/week'
import { DayStrip, WeekOverview } from './WeekPicker'
import { OPEN_BUILD_EVENT, OPEN_MENU_EVENT, OPEN_SHOTS_EVENT, OPEN_WEEK_EVENT } from './BuildPromo'

// Solo se oculta la foto que aún está cargando: visible por defecto, nunca queda en blanco si algo falla
const markLoading = (img) => { if (img && !img.complete) img.classList.add('loading') }
const markLoaded = (e) => e.currentTarget.classList.remove('loading')

const LOW_STOCK = 5 // desde aquí se avisa cuántas unidades quedan

function Card({ item, index }) {
  const { add, dec, requestAdd, countOf, room } = useCart()
  const { entradas, stock, date } = useMenu()
  const left = stock[item.id]
  const soldOut = left === 0
  const full = room(item.id) <= 0 // ya tiene en su pedido todo lo que queda
  const withPick = needsPick(item, entradas) // los menús del día piden la entrada al agregar
  const n = countOf(item.id)
  return (
    <Reveal as="article" className={`card${soldOut ? ' sold-out' : ''}`} delay={Math.min(index, 2) * 70}>
      <div className="card-img" style={item.img ? undefined : { background: item.tone }}>
        {item.img
          ? <img src={item.img} alt={item.name} loading="lazy" width="720" height="540" ref={markLoading} onLoad={markLoaded} onError={markLoaded} />
          : <ForkKnife size={34} weight="duotone" />}
        {soldOut ? <span className="tag sold">{whenText(date) === 'hoy' ? 'Agotado por hoy' : 'Agotado'}</span> : item.tag && <span className="tag">{item.tag}</span>}
      </div>
      <div className="card-body">
        <h3>{item.name}</h3>
        <p>{item.desc}</p>
        <div className="card-foot">
          {/* Los menús del día tienen un precio único (se muestra arriba de la grilla) */}
          {item.cat !== 'menu' && <strong>{money(item.price)}</strong>}
          {withPick ? (
            <span className="card-add">
              {n > 0 ? <span className="in-cart">{n} en tu pedido</span> : left > 0 && left <= LOW_STOCK && <span className="in-cart low">Quedan {left}</span>}
              <button className="btn small primary" disabled={full} onClick={() => requestAdd(item)}>{soldOut ? 'Agotado' : 'Agregar'}</button>
            </span>
          ) : n === 0 ? (
            <span className="card-add">
              {left > 0 && left <= LOW_STOCK && <span className="in-cart low">Quedan {left}</span>}
              <button className="btn small primary" disabled={full} onClick={() => add(item.id)}>{soldOut ? 'Agotado' : 'Agregar'}</button>
            </span>
          ) : (
            <div className="stepper">
              <button onClick={() => dec(item.id)} aria-label="Quitar uno"><Minus weight="bold" /></button>
              <span key={n} className="bump">{n}</span>
              <button onClick={() => add(item.id)} disabled={full} aria-label="Agregar uno"><Plus weight="bold" /></button>
            </div>
          )}
        </div>
      </div>
    </Reveal>
  )
}

export default function Menu() {
  const [cat, setCat] = useState('menu')
  const { items, entradas, drink, date, pickDate, status, reload } = useMenu()
  const [week, setWeek] = useState(false) // viendo toda la semana
  const hasMenus = items.some((i) => i.cat === 'menu')
  const tabs = useRef(null)
  const [ink, setInk] = useState(null)

  // La marca de la pestaña elegida se desliza hasta su lugar
  useLayoutEffect(() => {
    const measure = () => {
      const on = tabs.current?.querySelector('.tab.on')
      if (on) setInk({ x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight })
    }
    measure()
    let alive = true
    document.fonts?.ready.then(() => { if (alive) measure() })
    window.addEventListener('resize', measure)
    return () => { alive = false; window.removeEventListener('resize', measure) }
  }, [cat, week, status])

  useEffect(() => {
    const go = (c) => () => { setCat(c); setWeek(false) }
    const open = go('arma')
    const openMenu = go('menu')
    const openShotsTab = go('shots')
    const openWeekView = () => setWeek(true)
    window.addEventListener(OPEN_BUILD_EVENT, open)
    window.addEventListener(OPEN_MENU_EVENT, openMenu)
    window.addEventListener(OPEN_SHOTS_EVENT, openShotsTab)
    window.addEventListener(OPEN_WEEK_EVENT, openWeekView)
    return () => {
      window.removeEventListener(OPEN_BUILD_EVENT, open)
      window.removeEventListener(OPEN_MENU_EVENT, openMenu)
      window.removeEventListener(OPEN_SHOTS_EVENT, openShotsTab)
      window.removeEventListener(OPEN_WEEK_EVENT, openWeekView)
    }
  }, [])
  return (
    <section className="section" id="menu">
      <div className="wrap">
        <Reveal>
          <TodayBadge />
          <h2>{week ? 'El menú de la semana' : `La carta ${whenText(date) === 'hoy' ? 'de hoy' : `del ${dayLabel(date)}`}`}</h2>
          <p className="sub">Elige el día y arma tu pedido. Puedes pedir para varios días y pagar una sola vez.</p>
        </Reveal>
        <DayStrip week={week} onWeek={setWeek} />
        {!(week && status === 'ready') && <div ref={tabs} className="tabs tabs-ink" role="tablist">
          {ink && <span className="tab-ink" aria-hidden="true" style={{ width: ink.w, height: ink.h, transform: `translate(${ink.x}px, ${ink.y}px)` }} />}
          {categories.map((c) => (
            <button key={c.id} role="tab" aria-selected={cat === c.id}
              className={cat === c.id ? 'tab on' : 'tab'} onClick={() => setCat(c.id)}>
              {c.label}
            </button>
          ))}
        </div>}
        {status !== 'ready' ? (
          <div className="menu-empty" role="status">
            <p>{status === 'failed' ? 'No pudimos cargar la carta. Revisa tu conexión a internet.' : 'Cargando la carta…'}</p>
            {status === 'failed' && <button className="btn primary small" onClick={reload}>Reintentar</button>}
          </div>
        ) : week ? (
          <div className="tab-panel">
            <WeekOverview onPick={(d) => { pickDate(d); setCat('menu'); setWeek(false) }} />
          </div>
        ) : (
        <div key={cat + date} className="tab-panel">
        {cat === 'menu' && !hasMenus && (
          <div className="menu-empty">
            <p>Aún no publicamos los menús del {dayLabel(date)}.</p>
            <button className="btn primary small" onClick={() => setCat('arma')}>Arma tu plato</button>
          </div>
        )}
        {cat === 'menu' && hasMenus && (
          <div className="menu-price">
            <strong>S/ {Number.isInteger(menuPrice(items)) ? menuPrice(items) : menuPrice(items).toFixed(2)}</strong>
            <div>
              <b>Entrada + segundo + {drink}</b>
              {entradas.length > 1 && <small>Tú eliges la entrada y el segundo. La bebida ya viene incluida.</small>}
            </div>
          </div>
        )}
        {cat === 'menu' && hasMenus && entradas.length > 0 && <Entradas />}
        {cat === 'menu' && hasMenus && <h3 className="menu-step">Elige tu segundo</h3>}
        {cat === 'arma' ? <BuildPlate /> : cat === 'menu' ? (
          <Reveal>
            <SwipeRail className="grid menu-rail" wrapClass="menu-rail-wrap" label="Segundos del día">
              {items.filter((i) => i.cat === cat).map((i, k) => <Card key={cat + i.id} item={i} index={k} />)}
            </SwipeRail>
          </Reveal>
        ) : (
          <div className="grid">
            {items.filter((i) => i.cat === cat).map((i, k) => <Card key={cat + i.id} item={i} index={k} />)}
          </div>
        )}
        </div>
        )}
      </div>
    </section>
  )
}

import { useEffect, useRef, useState } from 'react'
import { taperArt as art } from '../data/taperArt'

// Vista del plato armado en su envase, desde arriba.
// La imagen del envase vacío va de fondo y cada ingrediente "cae" en su compartimento con una animación;
// al quitarlo se desvanece. Las posiciones de los compartimentos están en data/taperArt.js.

const LEAVE_MS = 320

// Mantiene un momento los elementos que se quitan, para animar su salida
function useLeaving(items) {
  const [list, setList] = useState(() => items.map((it) => ({ it, leaving: false })))
  const timers = useRef({})
  const latest = useRef(items)
  latest.current = items
  const key = items.map((i) => i.id).join(',') // solo reacciona cuando cambia lo elegido

  useEffect(() => {
    const items = latest.current
    setList((prev) => {
      const ids = new Set(items.map((i) => i.id))
      const next = items.map((it) => ({ it, leaving: false }))
      prev.forEach((p, idx) => {
        if (!ids.has(p.it.id)) {
          next.splice(Math.min(idx, next.length), 0, { it: p.it, leaving: true })
          clearTimeout(timers.current[p.it.id])
          timers.current[p.it.id] = setTimeout(() => {
            setList((cur) => cur.filter((c) => !(c.leaving && c.it.id === p.it.id)))
          }, LEAVE_MS)
        }
      })
      return next
    })
  }, [key])

  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), [])
  return list
}

function Food({ list, empty, small }) {
  const live = list.filter((x) => !x.leaving).length
  return (
    <>
      {list.length === 0 && !small && <span className="tv-empty">{empty}</span>}
      <div className="tv-food" data-n={Math.max(live, 1)}>
        {list.map(({ it, leaving }, i) => (
          <span key={it.id} className={`tv-bite${leaving ? ' out' : ''}`} style={{ animationDelay: leaving ? '0ms' : `${i * 60}ms` }}>
            {it.img ? <img src={it.img} alt={it.name} width="360" height="360" /> : <small>{it.name}</small>}
          </span>
        ))}
      </div>
    </>
  )
}

const pos = (s) => ({ left: `${s.l}%`, top: `${s.t}%`, width: `${s.w}%`, height: `${s.h}%`, borderRadius: s.r })

export default function TaperView({ picked, small = false, className = '' }) {
  const by = (...grps) => picked.filter((o) => grps.includes(o.grp))
  const protein = by('proteina')[0]
  const main = useLeaving(protein ? [protein] : [])
  const carb = useLeaving(by('carbo').slice(0, 1))
  const veg = useLeaving(by('acomp').slice(0, 4))
  const dips = useLeaving(by('crema'))

  return (
    <div className={`tv${small ? ' tv-sm' : ''} ${className}`} role="img"
      aria-label={picked.length ? `Tu plato: ${picked.map((o) => o.name).join(', ')}` : 'Plato vacío'}>
      <div className="tv-stage" style={{ aspectRatio: art.aspect }}>
        <img className="tv-bg" src={art.img} alt="" />
        <div className="tv-slot" style={pos(art.slots.main)}><Food list={main} empty="Proteína" small={small} /></div>
        <div className="tv-slot" style={pos(art.slots.carb)}><Food list={carb} empty="Carbohidrato" small={small} /></div>
        <div className="tv-slot" style={pos(art.slots.veg)}><Food list={veg} empty="Vegetales" small={small} /></div>
        {/* Gramos de la proteína: sobre su compartimento */}
        {protein?.g && !small && (
          <span className="tv-g" key={protein.id}
            style={{ left: `${art.slots.main.l + 2}%`, top: `${art.slots.main.t + 3}%` }}>
            {protein.g} g
          </span>
        )}
      </div>
      {dips.length > 0 && (
        <div className="tv-dips">
          {dips.map(({ it, leaving }) => (
            <span key={it.id} className={`tv-dip${leaving ? ' out' : ''}`} title={it.name}>
              {it.img ? <img src={it.img} alt={it.name} width="120" height="120" /> : <small>{it.name}</small>}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

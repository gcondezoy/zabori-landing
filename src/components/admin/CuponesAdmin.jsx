import { useCallback, useEffect, useState } from 'react'
import { DownloadSimple, MagnifyingGlass, Plus, Trash, WhatsappLogo } from '@phosphor-icons/react'
import { DEFAULT_INTRO, couponState, couponWhatsapp, couponsCSV, createCoupons, deleteCoupon, loadCoupons, markSent, parsePeople, saveBatch } from '../../lib/coupons'
import { todayLima } from '../../lib/promos'
import { addDays, dayLabel } from '../../lib/week'
import { download } from '../../lib/stats'
import { LoadState } from './ui'

const STATE = { new: 'Sin enviar', sent: 'Enviado', used: 'Usado' }
const VIEWS = [['all', 'Todos'], ['new', 'Sin enviar'], ['sent', 'Enviados sin usar'], ['used', 'Usados']]
const PAGE = 50
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

// Reglas de la promoción: valen para todos sus cupones, también los ya enviados
function BatchForm({ batch, onSaved, onCancel }) {
  const [f, setF] = useState(batch)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const isNew = !batch.id
  const dirty = JSON.stringify(f) !== JSON.stringify(batch)
  const set = (k) => (e) => { setErr(''); setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }) }
  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try { await saveBatch(f); await onSaved() } catch (error) { setErr(error.message) } finally { setBusy(false) }
  }
  return (
    <form className={`m-card promo-card${isNew ? ' new' : ''}`} onSubmit={save}>
      <div className="m-fields">
        <label className="promo-wide">Nombre (se ve en los pedidos)<input required maxLength={40} value={f.name} onChange={set('name')} placeholder="Ej. Encuesta" /></label>
        <label className="promo-wide">Primera frase del mensaje de WhatsApp<input maxLength={160} value={f.intro} onChange={set('intro')} /></label>
        <label>Vale hasta<input type="date" required value={f.endsOn} min={isNew ? todayLima() : undefined} onChange={set('endsOn')} /></label>
        <label>Máximo de menús gratis por día<input type="number" min={1} max={1000} value={f.dailyLimit ?? ''} onChange={set('dailyLimit')} placeholder="Sin límite" /></label>
      </div>
      <div className="m-side">
        <label className="chk"><input type="checkbox" checked={f.active} onChange={set('active')} /> Se puede usar</label>
        <button className="btn primary small" disabled={(!dirty && !isNew) || busy}>{busy ? 'Guardando…' : isNew ? 'Crear promoción' : 'Guardar'}</button>
        {onCancel && <button type="button" className="btn ghost small" onClick={onCancel}>Cancelar</button>}
        {err && <span className="form-err" role="alert">{err}</span>}
      </div>
    </form>
  )
}

function AddCoupons({ batch, onDone }) {
  const [mode, setMode] = useState('list') // 'list' = con celular | 'blank' = códigos sin asignar
  const [text, setText] = useState('')
  const [n, setN] = useState(10)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const { people, bad } = parsePeople(text)
  const list = mode === 'list' ? people : Array.from({ length: Math.min(500, Math.max(0, Number(n) || 0)) }, () => ({}))

  const create = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      const made = await createCoupons(batch.id, list)
      const skipped = list.length - made
      setText('')
      await onDone(`${plural(made, 'cupón creado', 'cupones creados')}.${skipped ? ` ${plural(skipped, 'celular ya tenía', 'celulares ya tenían')} uno.` : ''}`)
    } catch (error) { setErr(error.message); setBusy(false) }
  }

  return (
    <form className="panel-card cp-add" onSubmit={create}>
      <div className="seg-tabs" role="group" aria-label="Cómo crear los cupones">
        <button type="button" className={mode === 'list' ? 'on' : ''} aria-pressed={mode === 'list'} onClick={() => setMode('list')}>Con celular</button>
        <button type="button" className={mode === 'blank' ? 'on' : ''} aria-pressed={mode === 'blank'} onClick={() => setMode('blank')}>Sin celular</button>
      </div>
      {mode === 'list' ? (
        <label>Una persona por línea: nombre y celular
          <textarea rows={6} value={text} onChange={(e) => { setText(e.target.value); setErr('') }} placeholder={'Ana Torres, 999 888 777\nLuis Ramos, 988 777 666'} />
          <small className="muted">También puedes pegar las columnas de nombre y celular desde Excel.</small>
        </label>
      ) : (
        <label>¿Cuántos códigos?<input type="number" min={1} max={500} value={n} onChange={(e) => setN(e.target.value)} />
          <small className="muted">Para quienes no dejaron su número: copias el código y se lo das tú.</small>
        </label>
      )}
      {mode === 'list' && bad.length > 0 && <p className="form-err">{plural(bad.length, 'línea', 'líneas')} sin un celular válido (9 dígitos): {bad.slice(0, 3).join(' · ')}{bad.length > 3 ? '…' : ''}</p>}
      {err && <p className="form-err" role="alert">{err}</p>}
      <button className="btn primary small" disabled={busy || !list.length}>{busy ? 'Creando…' : `Crear ${plural(list.length, 'cupón', 'cupones')}`}</button>
    </form>
  )
}

function CouponRow({ c, batch, onOpen, refresh, onError }) {
  const state = couponState(c)
  const [copied, setCopied] = useState(false)
  const act = async (fn) => { try { await fn(); await refresh() } catch (e) { onError(e.message) } }
  const copy = async () => {
    try { await navigator.clipboard.writeText(c.code); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { onError('No se pudo copiar. Selecciona el código a mano.') }
  }
  return (
    <li className="cp-row">
      <span className="cp-who"><b>{c.name || (c.phone ? 'Sin nombre' : 'Sin asignar')}</b><small>{c.phone || 'Sin celular'}</small></span>
      <button type="button" className="cp-code" onClick={copy} aria-label={`Copiar ${c.code}`}>{copied ? 'Copiado ✓' : c.code}</button>
      <span className={`pill cp-${state}`}>{STATE[state]}</span>
      <span className="cp-act">
        {state === 'used'
          ? c.order && <button type="button" className="link" onClick={() => onOpen(c.order)}>Ver pedido {c.order}</button>
          : (
            <>
              {c.phone
                ? <a className={`btn small ${state === 'new' ? 'wa' : 'ghost'}`} href={couponWhatsapp(c, batch)} target="_blank" rel="noreferrer" onClick={() => state === 'new' && act(() => markSent(c.code))}><WhatsappLogo size={16} weight="fill" /> {state === 'new' ? 'Enviar' : 'Reenviar'}</a>
                : <button type="button" className="btn ghost small" onClick={() => act(() => markSent(c.code, state === 'new'))}>{state === 'new' ? 'Marcar enviado' : 'No enviado'}</button>}
              <button type="button" className="icon-btn" aria-label={`Eliminar ${c.code}`}
                onClick={() => window.confirm(`¿Eliminar el cupón ${c.code}${c.name ? ` de ${c.name}` : ''}? Dejará de funcionar.`) && act(() => deleteCoupon(c.code))}><Trash size={18} /></button>
            </>
          )}
      </span>
    </li>
  )
}

export default function CuponesAdmin({ onOpen }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [picked, setPicked] = useState(null)
  const [adding, setAdding] = useState(false) // nueva promoción
  const [making, setMaking] = useState(false) // nuevos cupones
  const [view, setView] = useState('all')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    try { setData(await loadCoupons()); setErr('') } catch (e) { setErr(e.message) }
  }, [])
  useEffect(() => { refresh() }, [refresh])

  if (!data) return <section><div className="section-head"><h2>Cupones</h2></div><LoadState err={err} onRetry={refresh} /></section>

  const batch = data.batches.find((b) => b.id === picked) || data.batches[0]
  const own = batch ? data.coupons.filter((c) => c.batchId === batch.id) : []
  const count = (v) => (v === 'all' ? own.length : own.filter((c) => couponState(c) === v).length)
  const list = own.filter((c) => (view === 'all' || couponState(c) === view) && (!q || norm(`${c.name} ${c.phone} ${c.code}`).includes(norm(q))))
  const expired = batch && batch.endsOn < todayLima()

  return (
    <section>
      <div className="section-head">
        <h2>Cupones</h2>
        <button className="btn ghost small" onClick={() => setAdding((v) => !v)}><Plus size={16} weight="bold" /> Nueva promoción</button>
      </div>
      <p className="muted">Cada persona recibe un código para un menú del día gratis. Se usa una sola vez y con cuenta. El pedido llega marcado como "Menú gratis" y no se suma a tus ventas.</p>
      {err && <p className="form-err" role="alert">{err}</p>}

      {(adding || !batch) && (
        <BatchForm batch={{ name: batch ? '' : 'Encuesta', intro: batch ? '' : DEFAULT_INTRO, endsOn: addDays(todayLima(), 15), dailyLimit: 10, active: true }}
          onCancel={batch ? () => setAdding(false) : null} onSaved={async () => { setAdding(false); setPicked(null); await refresh() }} />
      )}

      {batch && (
        <>
          {data.batches.length > 1 && (
            <div className="tabs">
              {data.batches.map((b) => <button key={b.id} className={b.id === batch.id ? 'tab on' : 'tab'} onClick={() => { setPicked(b.id); setLimit(PAGE); setNotice('') }}>{b.name}</button>)}
            </div>
          )}
          <BatchForm key={JSON.stringify(batch)} batch={batch} onSaved={refresh} />
          {(expired || !batch.active) && <p className="o-notice bad">{expired ? `Esta promoción venció el ${dayLabel(batch.endsOn)}: sus cupones ya no funcionan.` : 'Esta promoción está pausada: sus cupones no funcionan.'}</p>}

          <div className="cp-head">
            <button className="btn primary small" aria-expanded={making} onClick={() => { setMaking((v) => !v); setNotice('') }}><Plus size={16} weight="bold" /> Crear cupones</button>
            {own.length > 0 && <button className="btn ghost small" onClick={() => download(`zabori-cupones-${todayLima()}.csv`, couponsCSV(list))}><DownloadSimple size={16} weight="bold" /> Exportar a Excel</button>}
          </div>
          {notice && <p className="o-notice" role="status">{notice}</p>}
          {making && <AddCoupons batch={batch} onDone={async (text) => { setMaking(false); setNotice(text); await refresh() }} />}

          {own.length === 0 ? !making && <p className="muted empty-box">Aún no hay cupones en esta promoción.</p> : (
            <>
              <div className="toolbar cp-tools">
                <label className="search">
                  <MagnifyingGlass size={18} aria-hidden="true" />
                  <input type="search" placeholder="Buscar por nombre, celular o código" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cupones" />
                </label>
              </div>
              <div className="tabs">
                {VIEWS.map(([id, label]) => <button key={id} className={view === id ? 'tab on' : 'tab'} onClick={() => { setView(id); setLimit(PAGE) }}>{label} ({count(id)})</button>)}
              </div>
              {list.length === 0 ? <p className="muted empty-box">No hay cupones con estos filtros.</p> : (
                <ul className="cp-list">{list.slice(0, limit).map((c) => <CouponRow key={c.code} c={c} batch={batch} onOpen={onOpen} refresh={refresh} onError={setErr} />)}</ul>
              )}
              {list.length > limit && <button className="btn ghost small" onClick={() => setLimit((v) => v + PAGE)}>Ver más ({list.length - limit})</button>}
            </>
          )}
        </>
      )}
    </section>
  )
}

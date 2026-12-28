import { useCallback, useEffect, useState } from 'react'
import { BellRinging, CheckCircle } from '@phosphor-icons/react'
import { adminPushState, enableAdminPush, disableAdminPush, testAdminPush } from '../../lib/push'

// Activa en este celular o computadora el aviso de pedidos nuevos (llega con el panel cerrado)
// quiet: solo aparece si falta activarlo (en Pedidos no quita espacio a la lista)
export default function AdminPush({ quiet }) {
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null) // { ok, text }

  const check = useCallback(async () => {
    try { setInfo(await adminPushState()) } catch { setInfo({ state: 'error', devices: 0 }) }
  }, [])
  useEffect(() => { check() }, [check])

  const run = async (name, action, okText) => {
    setBusy(name); setMsg(null)
    try {
      const result = await action()
      await check()
      if (okText && result !== false) setMsg({ ok: true, text: okText })
    } catch (e) {
      setMsg({ ok: false, text: e.message })
    } finally {
      setBusy('')
    }
  }

  if (!info || info.state === 'off' || (quiet && info.state === 'done' && !msg)) return null
  const { state, devices } = info
  const others = devices - (state === 'done' ? 1 : 0)

  return (
    <div className={`ap${state === 'done' ? ' on' : ''}`}>
      {state === 'done' ? <CheckCircle size={24} weight="fill" aria-hidden="true" /> : <BellRinging size={24} weight="fill" aria-hidden="true" />}
      <div className="ap-text">
        <b>{state === 'done' ? 'Este dispositivo recibe los pedidos nuevos' : 'Recibe cada pedido nuevo en este dispositivo'}</b>
        {state === 'done' && <span>El aviso llega aunque el panel esté cerrado.</span>}
        {state === 'ready' && <span>Te avisamos aunque el panel esté cerrado o el celular bloqueado.</span>}
        {state === 'denied' && <span>Las notificaciones están bloqueadas. Actívalas para esta web en los ajustes del navegador y vuelve a abrir el panel.</span>}
        {state === 'unsupported' && <span>Este navegador no permite avisos. Abre el panel en Chrome desde tu celular.</span>}
        {state === 'error' && <span>No pudimos consultar los avisos. Recarga el panel; si sigue igual, falta activar la etapa 13 en Supabase.</span>}
        {state === 'ios-install' && (
          <ol>
            <li>En Safari toca <b>Compartir</b> y luego <b>Agregar a inicio</b>.</li>
            <li>Abre el panel desde ese ícono e inicia sesión.</li>
            <li>Toca <b>Activar avisos</b>.</li>
          </ol>
        )}
        {others > 0 && <small>{state === 'done' ? 'También' : 'Ya'} {others === 1 ? 'lo recibe otro dispositivo' : `lo reciben otros ${others} dispositivos`}.</small>}
        {msg && <small className={msg.ok ? 'ap-ok' : 'ap-err'} role="status">{msg.text}</small>}
      </div>
      {state === 'ready' && (
        <div className="ap-actions">
          <button className="btn primary small" disabled={!!busy} onClick={() => run('on', enableAdminPush)}>{busy ? 'Activando…' : 'Activar avisos'}</button>
        </div>
      )}
      {state === 'done' && (
        <div className="ap-actions">
          <button className="btn ghost small" disabled={!!busy} onClick={() => run('test', testAdminPush, 'Aviso de prueba enviado.')}>{busy === 'test' ? 'Enviando…' : 'Probar'}</button>
          <button className="link" disabled={!!busy} onClick={() => run('off', disableAdminPush)}>Quitar</button>
        </div>
      )}
    </div>
  )
}

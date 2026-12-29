import { createContext, useContext, useEffect, useMemo, useReducer, useState } from 'react'
import { useMenu } from './MenuContext'
import { CART_PREFIX, ENTRADA_SEP, idsFromKey, chosen, missingGroup, buildDetail, buildPrice, needsPick } from '../lib/build'
import { feeFor } from '../lib/orders'
import { todayLima } from '../lib/promos'
import { whenText } from '../lib/week'

const CartContext = createContext(null)
// Cada línea es "fecha>plato": "2026-12-29>m1~e1" (menú con su entrada), "2026-12-29>s1" (shot), "2026-12-29>arma|op1,op2"
const KEY = 'zabori-cart-v2'
const DATE_SEP = '>'

function reducer(state, action) {
  switch (action.type) {
    case 'add':
      return { ...state, [action.id]: (state[action.id] || 0) + 1 }
    case 'dec': {
      const next = { ...state }
      if ((next[action.id] || 0) <= 1) delete next[action.id]
      else next[action.id] -= 1
      return next
    }
    case 'remove': {
      const next = { ...state }
      delete next[action.id]
      return next
    }
    case 'clear':
      return {}
    default:
      return state
  }
}

function load() {
  try {
    localStorage.removeItem('zabori-cart') // el carrito anterior no guardaba el día
    const saved = JSON.parse(localStorage.getItem(KEY)) || {}
    const today = todayLima()
    return Object.fromEntries(Object.entries(saved).filter(([k]) => k.split(DATE_SEP)[0] >= today))
  } catch {
    return {}
  }
}

export function CartProvider({ children }) {
  const [qty, dispatch] = useReducer(reducer, undefined, load)
  const [open, setOpen] = useState(false)
  const [checkout, setCheckout] = useState(false)
  const [pickFor, setPickFor] = useState(null) // menú esperando que el cliente elija su entrada
  const [entradaPref, setEntradaPref] = useState(null) // entrada marcada en la carta: ya sale elegida al agregar un segundo
  const { date, dates, catalogFor, build } = useMenu()

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(qty))
    } catch {}
  }, [qty])

  useEffect(() => { setEntradaPref(null) }, [date]) // cada día tiene sus entradas

  const value = useMemo(() => {
    const withDate = (key) => (key.includes(DATE_SEP) ? key : `${date}${DATE_SEP}${key}`)

    // Un plato armado se guarda como "arma|op1,op2,..."; si alguna opción ya no existe, la línea se descarta
    const custom = (key) => {
      const ids = idsFromKey(key)
      if (!build.available || chosen(build, ids).length !== ids.length || missingGroup(build, ids)) return null
      return { isCustom: true, options: ids, name: 'Arma tu plato', detail: buildDetail(build, ids), price: buildPrice(build, ids), img: build.img }
    }
    // Lo demás se busca en la carta de su día. Si el plato o la entrada ya no salen ese día, la línea se descarta.
    const fromMenu = (key, { items, entradas }) => {
      const [baseId, entradaId] = key.split(ENTRADA_SEP)
      const base = items.find((i) => i.id === baseId)
      if (!base) return null
      if (!needsPick(base, entradas)) return { ...base, baseId, entrada: '', detail: '' }
      const entrada = entradas.find((e) => e.id === entradaId)
      return entrada ? { ...base, baseId, entrada: entrada.id, detail: `Entrada: ${entrada.name}` } : null
    }
    const today = todayLima()
    const lines = Object.entries(qty).map(([id, n]) => {
      const [day, key] = id.split(DATE_SEP)
      if (day < today) return null
      const item = key.startsWith(CART_PREFIX) ? custom(key) : fromMenu(key, catalogFor(day))
      return item && { date: day, n, item: { ...item, id } }
    }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date))

    // Unidades de un plato o entrada en el carrito para un día, sumando todas las líneas que lo usan
    const inCart = (id, day) => lines.reduce((sum, l) => (l.date === day && (l.item.baseId === id || l.item.entrada === id) ? sum + l.n : sum), 0)
    // Cuántas unidades más se pueden agregar ese día (Infinity = sin límite)
    const room = (id, day = date) => {
      const { stock } = catalogFor(day)
      return stock[id] === undefined ? Infinity : stock[id] - inCart(id, day)
    }
    const usedIds = (item) => (item.isCustom ? [] : [item.baseId, item.entrada].filter(Boolean))
    // Si el carrito ya pide más de lo que queda, se avisa antes de pagar
    const lineIssue = ({ item, date: day }) => {
      const { stock } = catalogFor(day)
      for (const id of usedIds(item)) {
        if (room(id, day) >= 0) continue
        const name = id === item.entrada ? item.detail.replace('Entrada: ', '') : item.name
        return stock[id] === 0 ? `Se agotó para ${whenText(day)}: ${name}. Quítalo para continuar.` : `Solo quedan ${stock[id]} de ${name}. Baja la cantidad.`
      }
      return ''
    }
    // Un día que se cerró o cuyo horario terminó con el carrito ya armado
    const dayIssue = (day) => {
      const d = dates.find((x) => x.date === day)
      if (d && !d.closed) return d.full ? `Ya no quedan horarios para ${whenText(day)}. Quita estos platos para continuar.` : ''
      return `Ya no recibimos pedidos para ${whenText(day)}${d?.reason ? ` (${d.reason})` : ''}. Quita estos platos para continuar.`
    }
    const canAddLine = (l) => usedIds(l.item).every((id) => room(id, l.date) > 0)
    // Cada día es una entrega aparte: [{ date, lines, subtotal, issue }]
    const days = [...new Set(lines.map((l) => l.date))].map((day) => {
      const own = lines.filter((l) => l.date === day)
      return { date: day, lines: own, subtotal: own.reduce((s, l) => s + l.item.price * l.n, 0), issue: dayIssue(day) }
    })
    const dispatchAdd = (key) => dispatch({ type: 'add', id: withDate(key) })
    return {
      lines, days, room, lineIssue, canAddLine,
      subtotal: days.reduce((s, d) => s + d.subtotal, 0),
      count: lines.reduce((s, l) => s + l.n, 0),
      deliveryFor: (mode) => days.reduce((s, d) => s + feeFor(mode, d.subtotal), 0),
      hasIssues: days.some((d) => d.issue) || lines.some(lineIssue),
      // Las claves sin fecha se refieren al día que se está viendo en la carta
      add: (key, times = 1) => { for (let i = 0; i < times; i++) dispatchAdd(key) },
      dec: (key) => dispatch({ type: 'dec', id: withDate(key) }),
      remove: (key) => dispatch({ type: 'remove', id: withDate(key) }),
      removeDay: (day) => lines.filter((l) => l.date === day).forEach((l) => dispatch({ type: 'remove', id: l.item.id })),
      clear: () => dispatch({ type: 'clear' }),
      // Agregar desde una tarjeta: si es un menú, primero se pregunta la entrada
      requestAdd: (item) => {
        if (needsPick(item, catalogFor(date).entradas)) { setPickFor(item); return }
        dispatchAdd(item.id)
        if (item.cat === 'menu') setOpen(true)
      },
      // Unidades de un plato en el pedido del día que se está viendo
      countOf: (id) => inCart(id, date),
      pickFor, setPickFor, entradaPref, setEntradaPref,
      open, setOpen, checkout, setCheckout,
    }
  }, [qty, open, checkout, catalogFor, build, pickFor, entradaPref, date, dates])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export const useCart = () => useContext(CartContext)

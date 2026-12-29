// "Volver a pedir": reconstruye las líneas del carrito de un pedido anterior con la carta del día elegido.
import { cartKey, menuKey, missingGroup, needsPick, sizeId, hasSizes } from './build'

const ENTRADA = 'Entrada: '
// Los pedidos antiguos traen el táper en el detalle; ya no se elige
const withoutTaper = (detail) => (detail || '').split(' · ').filter((p) => p && !/^(táper|bowl) /i.test(p))

// items = [{ itemId, name, detail, qty }] (de listMyOrders)
// Devuelve { lines: [{ key, qty }], missing: [nombres que ya no se pueden pedir] }
export function reorderLines(items, catalog, build) {
  const lines = []
  const missing = []
  // Nombre del detalle -> id de la opción (con porción: "Pechuga de pollo 150 g" -> "p-pollo@150")
  const idFor = (name) => {
    const plain = build.options.find((o) => o.name === name && !hasSizes(o))
    if (plain) return plain.id
    const m = /^(.*) (\d+) g$/.exec(name)
    const o = m && build.options.find((x) => x.name === m[1] && hasSizes(x) && x.sizes.some((s) => s.g === Number(m[2])))
    return o ? sizeId(o.id, Number(m[2])) : null
  }

  items.forEach((i) => {
    // Plato armado: las opciones se recuperan por su nombre en el detalle
    if (i.itemId === 'arma' || (!i.itemId && i.name === 'Arma tu plato')) {
      const ids = withoutTaper(i.detail).map(idFor)
      if (!ids.length || ids.some((x) => !x) || missingGroup(build, ids)) { missing.push(i.name); return }
      lines.push({ key: cartKey(ids), qty: i.qty })
      return
    }
    const item = catalog.find((c) => c.id === i.itemId) || catalog.find((c) => c.name === i.name)
    if (!item || item.active === false) { missing.push(i.name); return }
    const entradas = catalog.filter((c) => c.cat === 'entrada')
    if (needsPick(item, entradas)) {
      const eName = withoutTaper(i.detail).find((p) => p.startsWith(ENTRADA))?.slice(ENTRADA.length)
      // Si esa entrada no sale ese día no se cambia por otra: el cliente elige de nuevo
      const entrada = entradas.find((e) => e.name === eName)
      if (!entrada) { missing.push(eName ? `${i.name} con ${eName}` : i.name); return }
      lines.push({ key: menuKey(item.id, entrada.id), qty: i.qty })
      return
    }
    lines.push({ key: item.id, qty: i.qty })
  })
  return { lines, missing }
}

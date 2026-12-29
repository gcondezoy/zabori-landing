export const PAGE_SIZE = 1000 // Supabase devuelve como máximo 1000 filas por consulta

// Trae todas las páginas. Termina con una página vacía (no con una corta) por si el proyecto tiene un máximo menor.
export async function allPages(fetchPage) {
  const rows = []
  for (;;) {
    const page = await fetchPage(rows.length, rows.length + PAGE_SIZE - 1)
    if (!page.length) return rows
    rows.push(...page)
  }
}

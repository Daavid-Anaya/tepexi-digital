/**
 * Texto y nombres para los scripts de carga asistida: normalización, slugs y búsqueda de un documento por su título.
 * Es puro: no hace red ni lee archivos.
 */

/** Generador de claves (`_key`) de Sanity; los tests inyectan uno determinista. */
export type MakeKey = () => string

/** Normaliza texto para comparar nombres: sin acentos, minúsculas y espacios simples. */
export function normalizeName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export function slugify(title: string): string {
  return normalizeName(title)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
    .replace(/-+$/g, '')
}

export type TitleMatch<T> =
  | { status: 'found'; match: T }
  | { status: 'ambiguous'; candidates: T[] }
  | { status: 'missing' }

/**
 * Busca por nombre entre documentos con título (lugares, categorías…). Coincidencia exacta única = enlazar;
 * coincidencias parciales o repetidas = preguntar; nada = `missing`. Ignora acentos, mayúsculas y espacios repetidos.
 */
export function findByTitle<T extends { title: string }>(items: T[], name: string): TitleMatch<T> {
  const target = normalizeName(name)
  if (!target) return { status: 'missing' }
  // Un título que queda vacío al normalizarlo no es un nombre: ni coincide ni "contiene" cualquier cosa.
  const named = items.filter((item) => normalizeName(item.title))
  const exact = named.filter((item) => normalizeName(item.title) === target)
  if (exact.length === 1) return { status: 'found', match: exact[0] }
  if (exact.length > 1) return { status: 'ambiguous', candidates: exact }

  const partial = named.filter((item) => {
    const title = normalizeName(item.title)
    return title.includes(target) || target.includes(title)
  })
  return partial.length ? { status: 'ambiguous', candidates: partial } : { status: 'missing' }
}

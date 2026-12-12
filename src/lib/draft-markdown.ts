/**
 * Convierte el Markdown reducido de un campo de texto largo (p. ej. la `description` de un evento o la `introduction`
 * de un platillo) en bloques de Portable Text. Lo comparten los scripts de carga asistida de eventos (`evento-cli.ts`) y de platillos (`platillo-cli.ts`).
 * Es puro: no hace red ni lee archivos, y recibe `makeKey` para las claves.
 *
 * Sintaxis admitida (todo lo demás es texto):
 * - Bloques separados por una línea en blanco; dentro de un bloque los saltos simples se unen con un espacio.
 * - Prefijos al inicio de la línea: `## `/`### `/`#### ` (h2–h4), `> ` (cita), `!!! ` (aviso),
 *   `- ` (viñetas) y `N. ` (numerada). Cada línea con prefijo abre un bloque; cada línea de lista es un ítem.
 *   Una línea normal justo después de una cita, un aviso o un ítem continúa ese bloque; después de un título, abre un párrafo.
 * - En línea: `**x**` negrita, `*x*` cursiva, `==x==` resaltado, `[texto](url)` enlace (http:, https: o mailto:).
 *   `\*`, `\=`, `\[`, `\]`, `\``, `\!`, `\|` y `\\` producen el carácter literal.
 * - Se rechazan, con su línea: `# ` y `##### `, listas anidadas, títulos, citas y avisos con sangría, `![`,
 *   comillas invertidas, tablas, marcas sin cerrar y enlaces con otro esquema.
 *
 * Un texto que use alguno de esos caracteres como texto (un `*`, un `[`, una `|` al inicio de la línea…) debe escaparlos.
 */

import type { MakeKey } from './draft-text'

export interface PortableSpan {
  _type: 'span'
  _key: string
  text: string
  marks: string[]
}

export interface PortableLinkDef {
  _type: 'link'
  _key: string
  href: string
}

export interface PortableBlock {
  _type: 'block'
  _key: string
  style: 'normal' | 'h2' | 'h3' | 'h4' | 'notice' | 'blockquote'
  listItem?: 'bullet' | 'number'
  level?: 1
  markDefs: PortableLinkDef[]
  children: PortableSpan[]
}

export type MarkdownResult = { ok: true; blocks: PortableBlock[] } | { ok: false; errors: string[] }

type Decorator = 'strong' | 'em' | 'highlight'

const DECORATOR_TOKENS: Record<Decorator, string> = { strong: '**', em: '*', highlight: '==' }
const ESCAPABLE = new Set(['*', '=', '[', ']', '`', '!', '|', '\\'])
const HEADING_HINT = 'usá "## ", "### " o "#### "'
const LINK_SCHEME = /^(?:https?|mailto):/i

interface Problem {
  line: number
  message: string
}

interface RawBlock {
  style: PortableBlock['style']
  listItem?: 'bullet' | 'number'
  /** Se puede seguir con líneas normales sin prefijo (citas, avisos, ítems y párrafos). */
  continuable: boolean
  lines: { text: string; line: number }[]
}

function isValidHref(href: string): boolean {
  if (!LINK_SCHEME.test(href) || /\s/.test(href)) return false
  if (/^mailto:/i.test(href)) return href.length > 'mailto:'.length
  try {
    return !!new URL(href).hostname
  } catch {
    return false
  }
}

/** Primera pasada, línea por línea: agrupa en bloques y rechaza lo que no depende del texto en línea. */
function splitBlocks(text: string, problems: Problem[]): RawBlock[] {
  const blocks: RawBlock[] = []
  let current: RawBlock | null = null
  const fail = (line: number, message: string) => {
    problems.push({ line, message })
    current = null
  }

  text.replace(/\r\n?/g, '\n').split('\n').forEach((raw, index) => {
    const line = index + 1
    const trimmed = raw.trim()
    if (!trimmed) {
      current = null
      return
    }

    if (trimmed.startsWith('|') || (trimmed.includes('|') && /^[\s|:-]+$/.test(trimmed))) {
      return fail(line, 'las tablas ("|") no se admiten; usá una lista, o escribí "\\|" para el carácter literal.')
    }
    if (/^\s+(?:-|\d+\.) /.test(raw) || /^\s+(?:-|\d+\.)$/.test(raw)) {
      return fail(line, 'las listas anidadas (con sangría) no se admiten; escribí cada ítem sin sangría.')
    }
    if (/^\s+(?:#{2,4}|>|!!!) /.test(raw)) {
      return fail(line, 'los títulos, citas y avisos con sangría no se admiten; quitá la sangría del inicio de la línea.')
    }

    const heading = /^(#+) (.*)$/.exec(raw)
    if (heading) {
      const level = heading[1].length
      if (level === 1) return fail(line, `el título de nivel 1 ("# ") no se admite; ${HEADING_HINT}.`)
      if (level >= 5) return fail(line, `los títulos de nivel 5 o más no se admiten; ${HEADING_HINT}.`)
      if (!heading[2].trim()) return fail(line, `falta el texto después de "${heading[1]} ".`)
      blocks.push({ style: `h${level}` as 'h2' | 'h3' | 'h4', continuable: false, lines: [{ text: heading[2].trim(), line }] })
      current = null
      return
    }

    const prefixed = matchPrefix(raw)
    if (prefixed) {
      if (!prefixed.content.trim()) return fail(line, `falta el texto después de "${prefixed.prefix}".`)
      current = { ...prefixed.block, continuable: true, lines: [{ text: prefixed.content.trim(), line }] }
      blocks.push(current)
      return
    }

    if (current?.continuable) {
      current.lines.push({ text: trimmed, line })
      return
    }
    current = { style: 'normal', continuable: true, lines: [{ text: trimmed, line }] }
    blocks.push(current)
  })

  return blocks
}

interface PrefixKind {
  /** El grupo con nombre `content` es el texto que sigue al prefijo. */
  pattern: RegExp
  block: Pick<RawBlock, 'style' | 'listItem'>
  /** El prefijo tal como se escribe, para el mensaje de "falta el texto". */
  prefix: (groups: Record<string, string>) => string
}

const PREFIX_KINDS: PrefixKind[] = [
  { pattern: /^> (?<content>.*)$/, block: { style: 'blockquote' }, prefix: () => '> ' },
  { pattern: /^!!! (?<content>.*)$/, block: { style: 'notice' }, prefix: () => '!!! ' },
  { pattern: /^- (?<content>.*)$/, block: { style: 'normal', listItem: 'bullet' }, prefix: () => '- ' },
  {
    pattern: /^(?<number>\d+)\. (?<content>.*)$/,
    block: { style: 'normal', listItem: 'number' },
    prefix: (groups) => `${groups.number}. `,
  },
]

/** Si la línea abre un bloque con prefijo (cita, aviso, viñeta o número), devuelve su tipo, su texto y su prefijo. */
function matchPrefix(raw: string): { block: PrefixKind['block']; content: string; prefix: string } | null {
  for (const kind of PREFIX_KINDS) {
    const groups = kind.pattern.exec(raw)?.groups
    if (groups) return { block: kind.block, content: groups.content, prefix: kind.prefix(groups) }
  }
  return null
}

interface InlineContext {
  text: string
  lineOf: number[]
  makeKey: MakeKey
  markDefs: PortableLinkDef[]
  problems: Problem[]
}

/** Recorre `text[from, to)`. `outer` son las marcas ya abiertas fuera de un enlace; `linkKey`, la anotación del enlace. */
function parseInline(ctx: InlineContext, from: number, to: number, outer: Decorator[], linkKey?: string): PortableSpan[] {
  const { text, lineOf, makeKey, problems } = ctx
  const spans: PortableSpan[] = []
  const active: { decorator: Decorator; line: number }[] = []
  let buffer = ''
  const fail = (index: number, message: string) => problems.push({ line: lineOf[index] ?? lineOf.at(-1) ?? 1, message })

  const flush = () => {
    if (!buffer) return
    const marks: string[] = [...new Set([...outer, ...active.map((entry) => entry.decorator)])]
    if (linkKey) marks.push(linkKey)
    spans.push({ _type: 'span', _key: makeKey(), text: buffer, marks })
    buffer = ''
  }

  const toggle = (decorator: Decorator, index: number) => {
    flush()
    const open = active.findIndex((entry) => entry.decorator === decorator)
    if (open >= 0) active.splice(open, 1)
    else active.push({ decorator, line: lineOf[index] })
  }

  let i = from
  while (i < to) {
    const char = text[i]

    if (char === '\\' && i + 1 < to && ESCAPABLE.has(text[i + 1])) {
      buffer += text[i + 1]
      i += 2
    } else if (char === '`') {
      fail(i, 'el código con comillas invertidas ("`") no se admite; escribí "\\`" para el carácter literal.')
      i += 1
    } else if (char === '!' && text[i + 1] === '[') {
      fail(i, 'las imágenes ("![") no se admiten en la descripción; la imagen va en "image"; escribí "\\!\\[" para el texto literal.')
      // Salta toda la imagen `![alt](url)` para no sumar errores por sus corchetes.
      const closing = text.indexOf('](', i + 2)
      const end = closing >= 0 && closing < to ? text.indexOf(')', closing + 2) : -1
      i = end >= 0 && end < to ? end + 1 : i + 2
    } else if (char === ']') {
      fail(i, '"]" sin "[" correspondiente; escribí "\\]" para el carácter literal.')
      i += 1
    } else if (char === '[') {
      i = parseLink(ctx, i, to, [...outer, ...active.map((entry) => entry.decorator)], flush, spans)
    } else if (text.startsWith('**', i)) {
      toggle('strong', i)
      i += 2
    } else if (text.startsWith('==', i)) {
      toggle('highlight', i)
      i += 2
    } else if (char === '*') {
      toggle('em', i)
      i += 1
    } else {
      buffer += char
      i += 1
    }
  }

  flush()
  for (const entry of active) {
    problems.push({ line: entry.line, message: `la marca "${DECORATOR_TOKENS[entry.decorator]}" no se cierra.` })
  }
  return spans
}

/** Procesa `[texto](url)` desde `start`; agrega sus spans y devuelve el índice por donde seguir. */
function parseLink(ctx: InlineContext, start: number, to: number, outer: Decorator[], flush: () => void, spans: PortableSpan[]): number {
  const { text, lineOf, makeKey, markDefs, problems } = ctx
  const malformed = 'sin enlace completo; usá [texto](https://…) o escribí "\\[" para el carácter literal.'
  const fail = (message: string) => problems.push({ line: lineOf[start], message })

  let close = -1
  for (let j = start + 1; j < to; j += 1) {
    if (text[j] === '\\' && ESCAPABLE.has(text[j + 1])) {
      j += 1
    } else if (text[j] === '[') {
      fail(`"[" ${malformed}`)
      return j
    } else if (text[j] === ']') {
      close = j
      break
    }
  }
  if (close < 0) {
    fail(`"[" ${malformed}`)
    return to
  }
  if (text[close + 1] !== '(') {
    fail(`"[" ${malformed}`)
    return close + 1
  }
  const end = text.indexOf(')', close + 2)
  if (end < 0 || end >= to) {
    fail(`"[" ${malformed}`)
    return to
  }

  const href = text.slice(close + 2, end).trim()
  if (!isValidHref(href)) {
    fail(`el enlace "${href}" no es válido; solo se admiten http:, https: o mailto:.`)
    return end + 1
  }
  if (!text.slice(start + 1, close).trim()) {
    fail('el enlace no tiene texto.')
    return end + 1
  }

  flush()
  const key = makeKey()
  markDefs.push({ _type: 'link', _key: key, href })
  spans.push(...parseInline(ctx, start + 1, close, outer, key))
  return end + 1
}

/** Convierte el Markdown reducido en bloques de Portable Text, o devuelve los errores con su número de línea. */
export function markdownToPortableText(text: string, makeKey: MakeKey): MarkdownResult {
  const problems: Problem[] = []
  const blocks: PortableBlock[] = []

  for (const raw of splitBlocks(text, problems)) {
    const key = makeKey()
    let joined = ''
    const lineOf: number[] = []
    raw.lines.forEach((entry, index) => {
      if (index > 0) {
        joined += ' '
        lineOf.push(entry.line)
      }
      joined += entry.text
      for (let n = 0; n < entry.text.length; n += 1) lineOf.push(entry.line)
    })

    const markDefs: PortableLinkDef[] = []
    const problemsBefore = problems.length
    const children = parseInline({ text: joined, lineOf, makeKey, markDefs, problems }, 0, joined.length, [])
    if (!children.length) {
      // Si el bloque ya tiene un error propio (un enlace inválido, una imagen), no se suma "vacío".
      if (problems.length === problemsBefore) problems.push({ line: raw.lines[0].line, message: 'el texto está vacío.' })
      continue
    }

    blocks.push({
      _type: 'block',
      _key: key,
      style: raw.style,
      ...(raw.listItem ? { listItem: raw.listItem, level: 1 as const } : {}),
      markDefs,
      children,
    })
  }

  if (problems.length) {
    const lines = problems
      .map((problem, order) => ({ ...problem, order }))
      .sort((a, b) => a.line - b.line || a.order - b.order)
      .map((problem) => `Línea ${problem.line}: ${problem.message}`)
    return { ok: false, errors: [...new Set(lines)] }
  }
  return { ok: true, blocks }
}

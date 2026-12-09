/**
 * Lógica pura para crear eventos como borrador en Sanity a partir de un JSON.
 * La usa `scripts/create-evento.ts`; no hace red ni lee archivos para poder probarse aislada.
 */
import { DEFAULT_EVENT_TIMEZONE, validateEventSchedule } from './event-schedule'

export type MakeKey = () => string

export interface WeeklySlotInput {
  _type: 'weeklySlot'
  _key: string
  weekday: number
  startTime: string
  endTime: string
  endsNextDay: boolean
}

export type EventoScheduleDraft =
  | { scheduleType: 'single'; timezone: string; closed: false; date: string; endDate?: string }
  | { scheduleType: 'weekly'; timezone: string; closed: false; weekly: { seriesStart: string; seriesEnd?: string; slots: WeeklySlotInput[] } }

export interface EventoDraft {
  title: string
  slug: string
  description?: string
  image?: { path: string; alt: string }
  schedule: EventoScheduleDraft
  location?: { lugar: string } | { text: string }
  isFeatured: boolean
  seo?: { metaTitle?: string; metaDescription?: string }
}

export type ParseResult =
  | { ok: true; evento: EventoDraft; warnings: string[] }
  | { ok: false; errors: string[] }

interface ParseOptions {
  makeKey: MakeKey
}

const TOP_LEVEL_KEYS = ['title', 'slug', 'description', 'image', 'scheduleType', 'timezone', 'date', 'endDate', 'weekly', 'location', 'isFeatured', 'seo']
const WEEKLY_KEYS = ['seriesStart', 'seriesEnd', 'slots']
const SLOT_KEYS = ['weekday', 'startTime', 'endTime', 'endsNextDay']
const SEO_KEYS = ['metaTitle', 'metaDescription']
const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp)$/i
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SEO_LIMITS = { metaTitle: 60, metaDescription: 160 } as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function present(record: Record<string, unknown>, key: string): boolean {
  return record[key] !== undefined && record[key] !== null
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function unknownKeys(record: Record<string, unknown>, allowed: string[], prefix = ''): string[] {
  return Object.keys(record)
    .filter((key) => record[key] !== undefined && !allowed.includes(key))
    .map((key) => `Campo desconocido: "${prefix}${key}".`)
}

/** Normaliza texto para comparar nombres: sin acentos, minúsculas y espacios simples. */
function normalizeName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export function slugify(title: string): string {
  return normalizeName(title)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
    .replace(/-+$/g, '')
}

function offsetMs(epoch: number, timezone: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'longOffset' })
    .formatToParts(epoch)
    .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
  const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name)
  if (!match) return 0
  const minutes = Number(match[2]) * 60 + Number(match[3])
  return (match[1] === '-' ? -minutes : minutes) * 60_000
}

function isRealDate(date: string): boolean {
  const parsed = Date.parse(`${date}T00:00:00Z`)
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === date
}

/**
 * Convierte "2026-12-20T18:00" (hora local de `timezone`) o una fecha con offset explícito
 * a un instante ISO en UTC. Devuelve null si el valor no es una fecha y hora válidas.
 */
export function localToInstant(value: string, timezone: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim())
  if (!match || !isRealDate(match[1])) return null

  if (match[5]) {
    const epoch = Date.parse(value.trim())
    return Number.isFinite(epoch) ? new Date(epoch).toISOString() : null
  }

  const nominal = Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4] ?? '00'}Z`)
  const guess = nominal - offsetMs(nominal, timezone)
  return new Date(nominal - offsetMs(guess, timezone)).toISOString()
}

export interface PortableTextBlockDraft {
  _type: 'block'
  _key: string
  style: 'normal'
  markDefs: []
  children: { _type: 'span'; _key: string; text: string; marks: [] }[]
}

/** Cada párrafo separado por una línea en blanco se vuelve un bloque; los saltos simples se unen. */
export function toPortableText(text: string, makeKey: MakeKey): PortableTextBlockDraft[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
    .map((paragraph) => ({
      _type: 'block',
      _key: makeKey(),
      style: 'normal',
      markDefs: [],
      children: [{ _type: 'span', _key: makeKey(), text: paragraph, marks: [] }],
    }))
}

function parseSchedule(input: Record<string, unknown>, timezone: string, makeKey: MakeKey, errors: string[]): EventoScheduleDraft | null {
  const scheduleType = input.scheduleType ?? 'single'

  if (scheduleType === 'single') {
    if (present(input, 'weekly')) errors.push('"weekly" solo se usa con "scheduleType": "weekly".')
    const date = typeof input.date === 'string' ? localToInstant(input.date, timezone) : null
    if (!date) errors.push('"date" debe ser una fecha y hora como 2026-12-20T18:00.')
    let endDate: string | undefined
    if (present(input, 'endDate')) {
      endDate = (typeof input.endDate === 'string' ? localToInstant(input.endDate, timezone) : null) ?? undefined
      if (!endDate) errors.push('"endDate" debe ser una fecha y hora como 2026-12-20T21:00.')
    }
    if (!date) return null
    return { scheduleType, timezone, closed: false, date, ...(endDate ? { endDate } : {}) }
  }

  if (scheduleType !== 'weekly') {
    errors.push('"scheduleType" debe ser "single" o "weekly".')
    return null
  }

  if (present(input, 'date') || present(input, 'endDate')) {
    errors.push('Una actividad semanal usa "weekly", no "date" ni "endDate".')
  }
  if (!isRecord(input.weekly)) {
    errors.push('Falta "weekly" con "seriesStart" y "slots".')
    return null
  }

  const weekly = input.weekly
  const unknown = unknownKeys(weekly, WEEKLY_KEYS, 'weekly.')
  errors.push(...unknown.map((message) => message.includes('"weekly.exceptions"')
    ? `${message} Las excepciones se cargan desde el Studio.`
    : message))
  if (!Array.isArray(weekly.slots)) {
    errors.push('"weekly.slots" debe ser una lista de sesiones.')
    return null
  }

  const slots = weekly.slots.map((slot, index): WeeklySlotInput | null => {
    if (!isRecord(slot)) {
      errors.push(`"weekly.slots[${index}]" debe ser un objeto.`)
      return null
    }
    errors.push(...unknownKeys(slot, SLOT_KEYS, `weekly.slots[${index}].`))
    return {
      _type: 'weeklySlot',
      _key: makeKey(),
      weekday: slot.weekday as number,
      startTime: slot.startTime as string,
      endTime: slot.endTime as string,
      endsNextDay: slot.endsNextDay === undefined ? false : slot.endsNextDay as boolean,
    }
  })
  if (slots.some((slot) => slot === null)) return null

  return {
    scheduleType,
    timezone,
    closed: false,
    weekly: {
      seriesStart: weekly.seriesStart as string,
      ...(present(weekly, 'seriesEnd') ? { seriesEnd: weekly.seriesEnd as string } : {}),
      slots: slots as WeeklySlotInput[],
    },
  }
}

function parseLocation(value: unknown, errors: string[]): EventoDraft['location'] {
  if (value === undefined || value === null) return undefined
  const lugar = isRecord(value) ? nonEmptyString(value.lugar) : null
  const text = isRecord(value) ? nonEmptyString(value.text) : null
  const keys = isRecord(value) ? Object.keys(value).filter((key) => value[key] !== undefined) : []
  if (keys.length === 1 && lugar) return { lugar }
  if (keys.length === 1 && text) return { text }
  errors.push('"location" debe ser { "lugar": "..." } o { "text": "..." }.')
  return undefined
}

function parseSeo(value: unknown, errors: string[], warnings: string[]): EventoDraft['seo'] {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value)) {
    errors.push('"seo" debe ser un objeto.')
    return undefined
  }
  errors.push(...unknownKeys(value, SEO_KEYS, 'seo.'))
  const seo: NonNullable<EventoDraft['seo']> = {}
  for (const key of SEO_KEYS as (keyof typeof SEO_LIMITS)[]) {
    if (!present(value, key)) continue
    const text = nonEmptyString(value[key])
    if (!text) {
      errors.push(`"seo.${key}" debe ser texto.`)
      continue
    }
    seo[key] = text
    if (text.length > SEO_LIMITS[key]) {
      warnings.push(`seo.${key} tiene ${text.length} caracteres; se recomiendan ${SEO_LIMITS[key]} como máximo.`)
    }
  }
  return Object.keys(seo).length ? seo : undefined
}

/** Valida y normaliza el JSON de entrada. Junta todos los errores para corregirlos de una vez. */
export function parseEventoInput(raw: unknown, { makeKey }: ParseOptions): ParseResult {
  if (!isRecord(raw)) return { ok: false, errors: ['El evento debe ser un objeto JSON.'] }

  const errors = unknownKeys(raw, TOP_LEVEL_KEYS)
  const seoWarnings: string[] = []

  const title = nonEmptyString(raw.title)
  if (!title) errors.push('Falta "title".')

  let slug = title ? slugify(title) : ''
  if (present(raw, 'slug')) {
    const custom = typeof raw.slug === 'string' ? raw.slug.trim() : ''
    if (!SLUG_PATTERN.test(custom) || custom.length > 96) {
      errors.push('"slug" solo admite minúsculas, números y guiones (ej. noche-de-tecuanes).')
    } else {
      slug = custom
    }
  }
  if (title && !slug) errors.push('El título no genera un slug válido; indicá "slug".')

  let description: string | undefined
  if (present(raw, 'description')) {
    description = nonEmptyString(raw.description) ?? undefined
    if (!description) errors.push('"description" debe ser texto.')
  }

  let image: EventoDraft['image']
  if (present(raw, 'image')) {
    const source = isRecord(raw.image) ? raw.image : {}
    const path = nonEmptyString(source.path)
    const alt = nonEmptyString(source.alt)
    if (!path) errors.push('La imagen necesita "path" (ruta del archivo).')
    else if (!IMAGE_EXTENSIONS.test(path)) errors.push('La imagen debe ser .jpg, .jpeg, .png o .webp.')
    if (!alt) errors.push('La imagen necesita "alt" (texto alternativo).')
    if (isRecord(raw.image)) errors.push(...unknownKeys(raw.image, ['path', 'alt'], 'image.'))
    if (path && alt) image = { path, alt }
  }

  const timezone = present(raw, 'timezone') ? nonEmptyString(raw.timezone) ?? '' : DEFAULT_EVENT_TIMEZONE
  let validTimezone = true
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone }).format(0)
  } catch {
    validTimezone = false
  }

  let schedule: EventoScheduleDraft | null = null
  if (!validTimezone || !timezone) {
    errors.push('"timezone" debe ser un identificador IANA como America/Mexico_City.')
  } else {
    const scheduleErrors: string[] = []
    schedule = parseSchedule(raw, timezone, makeKey, scheduleErrors)
    errors.push(...scheduleErrors)
    if (schedule && !scheduleErrors.length) {
      const verdict = validateEventSchedule(schedule)
      if (verdict !== true) errors.push(`Horario inválido: ${verdict}`)
    }
  }

  const location = parseLocation(raw.location, errors)

  if (present(raw, 'isFeatured') && typeof raw.isFeatured !== 'boolean') {
    errors.push('"isFeatured" debe ser true o false.')
  }

  const seo = parseSeo(raw.seo, errors, seoWarnings)

  if (errors.length || !title || !schedule) return { ok: false, errors }

  const warnings = [
    ...(description ? [] : ['Sin descripción: la página del evento quedará vacía.']),
    ...(image ? [] : ['Sin imagen: se usará la imagen genérica de la agenda.']),
    ...(location ? [] : ['Sin ubicación: el evento no mostrará dónde se realiza.']),
    ...seoWarnings,
  ]

  return {
    ok: true,
    warnings,
    evento: {
      title,
      slug,
      ...(description ? { description } : {}),
      ...(image ? { image } : {}),
      schedule,
      ...(location ? { location } : {}),
      isFeatured: raw.isFeatured === true,
      ...(seo ? { seo } : {}),
    },
  }
}

export interface LugarOption {
  _id: string
  title: string
}

export type LugarMatch =
  | { status: 'found'; lugar: LugarOption }
  | { status: 'ambiguous'; candidates: LugarOption[] }
  | { status: 'missing' }

/** Coincidencia exacta única = enlazar; coincidencias parciales o repetidas = preguntar; nada = texto libre. */
export function findLugar(lugares: LugarOption[], name: string): LugarMatch {
  const target = normalizeName(name)
  const exact = lugares.filter((lugar) => normalizeName(lugar.title) === target)
  if (exact.length === 1) return { status: 'found', lugar: exact[0] }
  if (exact.length > 1) return { status: 'ambiguous', candidates: exact }

  const partial = lugares.filter((lugar) => {
    const title = normalizeName(lugar.title)
    return title.includes(target) || target.includes(title)
  })
  return partial.length ? { status: 'ambiguous', candidates: partial } : { status: 'missing' }
}

export interface ExistingEvento {
  _id: string
  title: string | null
  slug: string | null
  date: string | null
}

function localDay(instant: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant))
}

/** Mismo slug, o mismo título en el mismo día local (un evento semanal existente cuenta por título). */
export function findDuplicateEventos(existing: ExistingEvento[], evento: EventoDraft): ExistingEvento[] {
  const title = normalizeName(evento.title)
  const timezone = evento.schedule.timezone
  const day = evento.schedule.scheduleType === 'single' ? localDay(evento.schedule.date, timezone) : null

  return existing.filter((item) => {
    if (item.slug === evento.slug) return true
    if (!item.title || normalizeName(item.title) !== title) return false
    if (!day || !item.date) return true
    return localDay(item.date, timezone) === day
  })
}

interface BuildOptions {
  id: string
  makeKey: MakeKey
  imageAssetId?: string
  lugarId?: string
  locationText?: string
}

export interface EventoDocument {
  _id: string
  _type: 'evento'
  title: string
  slug: { _type: 'slug'; current: string }
  description?: PortableTextBlockDraft[]
  image?: { _type: 'image'; asset: { _type: 'reference'; _ref: string }; alt: string }
  scheduleType: 'single' | 'weekly'
  timezone: string
  closed: false
  date?: string
  endDate?: string
  weekly?: { seriesStart: string; seriesEnd?: string; slots: WeeklySlotInput[] }
  location?: { _type: 'reference'; _ref: string }
  locationText?: string
  isFeatured: boolean
  seo?: { metaTitle?: string; metaDescription?: string }
}

/** Arma el documento de Sanity. Solo acepta ids de borrador: este flujo nunca publica. */
export function buildEventoDocument(evento: EventoDraft, options: BuildOptions): EventoDocument {
  if (!options.id.startsWith('drafts.')) throw new Error('El id debe empezar con "drafts."')

  return {
    _id: options.id,
    _type: 'evento' as const,
    title: evento.title,
    slug: { _type: 'slug' as const, current: evento.slug },
    ...(evento.description ? { description: toPortableText(evento.description, options.makeKey) } : {}),
    ...(evento.image && options.imageAssetId
      ? { image: { _type: 'image' as const, asset: { _type: 'reference' as const, _ref: options.imageAssetId }, alt: evento.image.alt } }
      : {}),
    ...evento.schedule,
    ...(options.lugarId ? { location: { _type: 'reference' as const, _ref: options.lugarId } } : {}),
    ...(!options.lugarId && options.locationText ? { locationText: options.locationText } : {}),
    isFeatured: evento.isFeatured,
    ...(evento.seo ? { seo: evento.seo } : {}),
  }
}

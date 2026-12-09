/**
 * Lógica pura para crear eventos como borrador en Sanity a partir de un JSON.
 * La usa `scripts/create-evento.mts` (vía `evento-cli.ts`); no hace red ni lee archivos para poder probarse aislada.
 */
import { DEFAULT_EVENT_TIMEZONE, validateEventSchedule } from './event-schedule'
import { markdownToPortableText, type PortableBlock } from './evento-markdown'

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
  seo?: { metaTitle?: string; metaDescription?: string; ogImageAlt?: string }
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
const SEO_KEYS = ['metaTitle', 'metaDescription', 'ogImageAlt']
const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp)$/i
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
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

  // Mismo criterio que `wallClock().toInstant` de event-schedule.ts: se prueban los offsets a ambos lados de
  // un cambio de horario y se conservan los instantes cuya hora local es exactamente la pedida.
  // Sin ninguno (hueco de horario de verano) no hay instante: null. Con varios (hora repetida), el más temprano.
  const nominal = Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4] ?? '00'}Z`)
  const candidates = new Set<number>()
  for (const hours of [-36, -12, 0, 12, 36]) {
    const candidate = nominal - offsetMs(nominal + hours * 3_600_000, timezone)
    if (candidate + offsetMs(candidate, timezone) === nominal) candidates.add(candidate)
  }
  return candidates.size ? new Date(Math.min(...candidates)).toISOString() : null
}

export interface PortableTextBlockDraft {
  _type: 'block'
  _key: string
  style: 'normal'
  markDefs: []
  children: { _type: 'span'; _key: string; text: string; marks: [] }[]
}

/**
 * Conversión de texto plano (sin sintaxis). `buildEventoDocument` usa `markdownToPortableText`, que para un texto sin
 * sintaxis produce exactamente estos mismos bloques; esta versión queda como referencia de esa equivalencia.
 */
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

const SCHEDULE_ERRORS_ES: Record<string, string> = {
  'Invalid schedule object.': 'El horario no es un objeto válido.',
  'Required schedule field is missing.': 'Falta un campo obligatorio del horario.',
  'Schedule flags must be boolean.': 'Los indicadores del horario deben ser true o false.',
  'Use a valid calendar date (year 0001–9998).': 'Usá una fecha válida del calendario (año 0001–9998).',
  'Use a datetime with an explicit timezone offset.': 'Usá una fecha y hora con el desfase de zona horaria explícito.',
  'Invalid datetime.': 'Fecha y hora inválidas.',
  'Use a time in HH:mm format.': 'Usá una hora con formato HH:mm.',
  'End must follow start; select next day only for overnight sessions shorter than 24 hours.':
    'El fin debe ser posterior al inicio; marcá "endsNextDay" solo en sesiones nocturnas de menos de 24 horas.',
  'Invalid schedule type.': '"scheduleType" debe ser "single" o "weekly".',
  'End date must follow start date.': 'La fecha de fin debe ser posterior a la de inicio.',
  'Series end cannot precede series start.': 'El fin de la serie no puede ser anterior a su inicio.',
  'Provide 1–21 weekly slots.': 'Indicá entre 1 y 21 sesiones semanales.',
  'Weekly slot keys must be unique.': 'Las claves de las sesiones semanales deben ser únicas.',
  'Select a weekday (0–6).': 'Elegí un día de la semana (0–6).',
  'At most 500 exceptions are supported per series.': 'Se admiten como máximo 500 excepciones por serie.',
  'Exception must identify a scheduled date and an existing slot key within series bounds.':
    'La excepción debe indicar una fecha programada y una sesión existente dentro de los límites de la serie.',
  'Only one exception is allowed per date and slot.': 'Solo se permite una excepción por fecha y sesión.',
  'Select cancellation or replacement.': 'Elegí cancelación o reemplazo.',
  'Cancellation cannot contain replacement fields.': 'Una cancelación no puede incluir campos de reemplazo.',
  'Unknown-end sessions cannot have an end time or next-day flag.':
    'Una sesión sin fin conocido no puede tener hora de fin ni marcar el día siguiente.',
  'Replacement sessions need an end time or explicit unknown end.':
    'Un reemplazo necesita hora de fin o marcar el fin como desconocido.',
  'Manual occurrence closure is only for unknown-end sessions.':
    'El cierre manual de una sesión solo aplica a sesiones sin fin conocido.',
  'Invalid event schedule.': 'Horario del evento inválido.',
  'A valid evaluation clock is required.': 'Se necesita un reloj de evaluación válido.',
}

/**
 * Traduce un mensaje de `validateEventSchedule` (event-schedule.ts, en inglés porque lo comparte el Studio).
 * Un mensaje sin traducción se devuelve tal cual.
 */
export function translateScheduleError(message: string): string {
  const known = SCHEDULE_ERRORS_ES[message]
  if (known) return known
  const timezone = /^Invalid time zone specified: (.+)$/.exec(message)
  return timezone ? `Zona horaria inválida: ${timezone[1]}.` : message
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && DATE_PATTERN.test(value) && isRealDate(value)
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

  const typeErrorsBefore = errors.length
  if (!present(weekly, 'seriesStart')) {
    errors.push('Falta "weekly.seriesStart" (fecha de inicio de la serie, como 2027-01-09).')
  } else if (!isDateString(weekly.seriesStart)) {
    errors.push('"weekly.seriesStart" debe ser una fecha como 2027-01-09.')
  }
  if (present(weekly, 'seriesEnd') && !isDateString(weekly.seriesEnd)) {
    errors.push('"weekly.seriesEnd" debe ser una fecha como 2027-03-27.')
  }

  const slots = weekly.slots.map((slot, index): WeeklySlotInput | null => {
    const at = `weekly.slots[${index}]`
    if (!isRecord(slot)) {
      errors.push(`"${at}" debe ser un objeto.`)
      return null
    }
    errors.push(...unknownKeys(slot, SLOT_KEYS, `${at}.`))
    if (typeof slot.weekday !== 'number' || !Number.isInteger(slot.weekday) || slot.weekday < 0 || slot.weekday > 6) {
      errors.push(`"${at}.weekday" debe ser un entero de 0 (domingo) a 6 (sábado).`)
    }
    for (const key of ['startTime', 'endTime'] as const) {
      if (typeof slot[key] !== 'string' || !TIME_PATTERN.test(slot[key])) {
        errors.push(`"${at}.${key}" debe ser una hora como 10:00.`)
      }
    }
    if (present(slot, 'endsNextDay') && typeof slot.endsNextDay !== 'boolean') {
      errors.push(`"${at}.endsNextDay" debe ser true o false.`)
    }
    return {
      _type: 'weeklySlot',
      _key: makeKey(),
      weekday: slot.weekday as number,
      startTime: slot.startTime as string,
      endTime: slot.endTime as string,
      endsNextDay: slot.endsNextDay === true,
    }
  })
  if (slots.some((slot) => slot === null) || errors.length > typeErrorsBefore) return null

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

function parseSeo(value: unknown, hasImage: boolean, errors: string[], warnings: string[]): EventoDraft['seo'] {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value)) {
    errors.push('"seo" debe ser un objeto.')
    return undefined
  }
  errors.push(...unknownKeys(value, SEO_KEYS, 'seo.'))
  const seo: NonNullable<EventoDraft['seo']> = {}
  for (const key of SEO_KEYS as (keyof NonNullable<EventoDraft['seo']>)[]) {
    if (!present(value, key)) continue
    const text = nonEmptyString(value[key])
    if (!text) {
      errors.push(`"seo.${key}" debe ser texto.`)
      continue
    }
    if (key === 'ogImageAlt' && !hasImage) {
      errors.push('"seo.ogImageAlt" necesita "image": es el texto alternativo de la imagen para redes.')
      continue
    }
    seo[key] = text
    if (key !== 'ogImageAlt' && text.length > SEO_LIMITS[key]) {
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

  const title = nonEmptyString(raw.title)?.replace(/\s+/g, ' ') ?? null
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
    if (!description) {
      errors.push('"description" debe ser texto.')
    } else {
      // Solo valida: las claves reales se generan al armar el documento, sin gastar las de los horarios.
      const converted = markdownToPortableText(description, () => 'validacion')
      if (!converted.ok) errors.push(...converted.errors.map((error) => `"description": ${error}`))
    }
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
      if (verdict !== true) errors.push(`Horario inválido: ${translateScheduleError(verdict)}`)
    }
  }

  const location = parseLocation(raw.location, errors)

  if (present(raw, 'isFeatured') && typeof raw.isFeatured !== 'boolean') {
    errors.push('"isFeatured" debe ser true o false.')
  }

  const seo = parseSeo(raw.seo, present(raw, 'image'), errors, seoWarnings)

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
  if (!target) return { status: 'missing' }
  // Un título que queda vacío al normalizarlo no es un nombre: ni coincide ni "contiene" cualquier cosa.
  const named = lugares.filter((lugar) => normalizeName(lugar.title))
  const exact = named.filter((lugar) => normalizeName(lugar.title) === target)
  if (exact.length === 1) return { status: 'found', lugar: exact[0] }
  if (exact.length > 1) return { status: 'ambiguous', candidates: exact }

  const partial = named.filter((lugar) => {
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
  description?: PortableBlock[]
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
  seo?: {
    metaTitle?: string
    metaDescription?: string
    ogImage?: { _type: 'image'; asset: { _type: 'reference'; _ref: string }; alt: string }
  }
}

/** Arma el documento de Sanity. Solo acepta ids de borrador: este flujo nunca publica. */
export function buildEventoDocument(evento: EventoDraft, options: BuildOptions): EventoDocument {
  if (!options.id.startsWith('drafts.')) throw new Error('El id debe empezar con "drafts."')

  let description: PortableBlock[] | undefined
  if (evento.description) {
    const converted = markdownToPortableText(evento.description, options.makeKey)
    if (!converted.ok) throw new Error(`La descripción no es válida:\n${converted.errors.join('\n')}`)
    description = converted.blocks
  }

  // La imagen para redes es el mismo asset que la imagen del evento: no hay una segunda subida.
  const { ogImageAlt, ...seoFields } = evento.seo ?? {}
  const imageAssetId = evento.image && options.imageAssetId ? options.imageAssetId : undefined
  const seo = {
    ...seoFields,
    ...(evento.image && imageAssetId
      ? { ogImage: { _type: 'image' as const, asset: { _type: 'reference' as const, _ref: imageAssetId }, alt: ogImageAlt ?? evento.image.alt } }
      : {}),
  }

  return {
    _id: options.id,
    _type: 'evento' as const,
    title: evento.title,
    slug: { _type: 'slug' as const, current: evento.slug },
    ...(description ? { description } : {}),
    ...(evento.image && imageAssetId
      ? { image: { _type: 'image' as const, asset: { _type: 'reference' as const, _ref: imageAssetId }, alt: evento.image.alt } }
      : {}),
    ...evento.schedule,
    ...(options.lugarId ? { location: { _type: 'reference' as const, _ref: options.lugarId } } : {}),
    ...(!options.lugarId && options.locationText ? { locationText: options.locationText } : {}),
    isFeatured: evento.isFeatured,
    ...(Object.keys(seo).length ? { seo } : {}),
  }
}

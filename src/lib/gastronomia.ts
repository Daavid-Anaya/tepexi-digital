// Módulo puro y compartido por el schema de Sanity (Studio), los normalizadores
// y la página de detalle de gastronomía. No importa nada del servidor.

export const DISH_TYPES = [
  { value: 'antojitos', title: 'Antojitos y Entradas', description: 'Memelas, chalupas, gorditas, tlacoyos y tamales' },
  { value: 'caldos-sopas', title: 'Caldos y Sopas', description: 'Caldos, sopas y consomés' },
  { value: 'platos-fuertes', title: 'Platos Fuertes', description: 'Guisos, moles y barbacoa' },
  { value: 'bebidas', title: 'Bebidas Tradicionales', description: 'Pulque, atole, champurrado y mezcal' },
  { value: 'postres-dulces', title: 'Postres y Dulces', description: 'Dulces típicos, conservas y pan de fiesta' },
] as const

export type DishType = (typeof DISH_TYPES)[number]['value']

export const DISH_TYPE_LABELS: Record<DishType, string> = Object.fromEntries(
  DISH_TYPES.map((type) => [type.value, type.title]),
) as Record<DishType, string>

export interface Range {
  min: number
  max: number | null
}

export type Season = { allYear: true } | { allYear: false; startMonth: number; endMonth: number }

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const

export const MONTH_OPTIONS = MONTH_NAMES.map((title, index) => ({ title, value: index + 1 }))

// Separa los extremos de un rango: guion medio con un espacio a cada lado.
const RANGE_SEPARATOR = ' – '

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
}

function isMonth(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12
}

// ---------------------------------------------------------------------------
// Lectura defensiva (datos de Sanity → tipos de la página)
// ---------------------------------------------------------------------------

const DISH_TYPE_VALUES: readonly string[] = DISH_TYPES.map((type) => type.value)

export function isDishType(value: unknown): value is DishType {
  return typeof value === 'string' && DISH_TYPE_VALUES.includes(value)
}

export function readDishTypes(value: unknown): DishType[] | null {
  if (!Array.isArray(value)) return null

  const results: DishType[] = []
  for (const item of value) {
    if (isDishType(item) && !results.includes(item)) {
      results.push(item)
    }
  }

  return results.length > 0 ? results : null
}

export function readRange(value: unknown): Range | null {
  if (!isRecord(value) || !isPositiveInteger(value.min)) return null

  const min = value.min
  const max = isPositiveInteger(value.max) && value.max > min ? value.max : null

  return { min, max }
}

export function readMinutes(value: unknown): number | null {
  return isPositiveInteger(value) ? value : null
}

export function readSeason(value: unknown): Season | null {
  if (!isRecord(value)) return null
  if (value.allYear === true) return { allYear: true }
  if (!isMonth(value.startMonth) || !isMonth(value.endMonth)) return null

  return { allYear: false, startMonth: value.startMonth, endMonth: value.endMonth }
}

// ---------------------------------------------------------------------------
// Formato para la página
// ---------------------------------------------------------------------------

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return plural(minutes, 'minuto', 'minutos')

  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60

  return rest === 0 ? plural(hours, 'hora', 'horas') : `${hours} h ${rest} min`
}

export function formatMinuteRange(range: Range): string {
  if (range.max === null) return formatMinutes(range.min)

  if (range.min % 60 === 0 && range.max % 60 === 0) {
    return `${range.min / 60}-${plural(range.max / 60, 'hora', 'horas')}`
  }

  if (range.max < 60) {
    return `${range.min}-${plural(range.max, 'minuto', 'minutos')}`
  }

  return `${formatMinutes(range.min)}${RANGE_SEPARATOR}${formatMinutes(range.max)}`
}

export function formatServings(range: Range): string {
  return range.max === null
    ? plural(range.min, 'persona', 'personas')
    : `${range.min}-${plural(range.max, 'persona', 'personas')}`
}

export function formatSeason(season: Season): string {
  if (season.allYear) return 'Todo el año'

  const start = MONTH_NAMES[season.startMonth - 1]
  const end = MONTH_NAMES[season.endMonth - 1]

  return start === end ? start : `${start}${RANGE_SEPARATOR}${end}`
}

// ---------------------------------------------------------------------------
// Validación del Studio
// ---------------------------------------------------------------------------

export function validateRange(value: unknown): true | string {
  if (!isRecord(value)) return true

  const { min, max } = value
  const hasMax = typeof max === 'number'

  if (typeof min !== 'number') return hasMax ? 'Indica el mínimo.' : true
  if (hasMax && max < min) return 'El máximo no puede ser menor que el mínimo.'

  return true
}

export function validateSeason(value: unknown): true | string {
  if (!isRecord(value)) return true
  if (value.allYear === true) return true

  const hasStart = typeof value.startMonth === 'number'
  const hasEnd = typeof value.endMonth === 'number'

  if (hasStart && hasEnd) return true
  if (!hasStart && !hasEnd) return true

  return 'Indica el mes de inicio y el de fin, o marca "Todo el año".'
}

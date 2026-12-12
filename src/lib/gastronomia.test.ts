import { describe, expect, it } from 'vitest'
import {
  DISH_TYPES,
  DISH_TYPE_LABELS,
  formatMinuteRange,
  formatMinutes,
  formatSeason,
  formatServings,
  isDishType,
  readDishTypes,
  readMinutes,
  readRange,
  readSeason,
  validateRange,
  validateSeason,
} from '@/lib/gastronomia'

describe('dish types', () => {
  it('offers exactly the five agreed values with their labels', () => {
    expect(DISH_TYPES.map((type) => type.value)).toEqual([
      'antojitos',
      'caldos-sopas',
      'platos-fuertes',
      'bebidas',
      'postres-dulces',
    ])
    expect(DISH_TYPE_LABELS).toEqual({
      antojitos: 'Antojitos y Entradas',
      'caldos-sopas': 'Caldos y Sopas',
      'platos-fuertes': 'Platos Fuertes',
      bebidas: 'Bebidas Tradicionales',
      'postres-dulces': 'Postres y Dulces',
    })
  })

  it('recognizes only the five values', () => {
    expect(isDishType('postres-dulces')).toBe(true)
    expect(isDishType('pan-dulces')).toBe(false)
    expect(isDishType(3)).toBe(false)
  })

  it('drops the retired values and anything unknown', () => {
    expect(readDishTypes(['restaurante', 'mercado', 'platillo-tipico', 'pan-dulces'])).toBeNull()
    expect(readDishTypes(['bebidas', 'restaurante', 'bebidas', 3, 'antojitos'])).toEqual(['bebidas', 'antojitos'])
    expect(readDishTypes('bebidas')).toBeNull()
  })
})

describe('reading structured fields', () => {
  it('reads a range of positive whole numbers', () => {
    expect(readRange({ min: 180, max: 240 })).toEqual({ min: 180, max: 240 })
    expect(readRange({ min: 30 })).toEqual({ min: 30, max: null })
    expect(readRange({ min: 4, max: 4 })).toEqual({ min: 4, max: null })
  })

  it('ignores a max below the min and rejects an unusable min', () => {
    expect(readRange({ min: 6, max: 4 })).toEqual({ min: 6, max: null })
    expect(readRange({ min: 0, max: 4 })).toBeNull()
    expect(readRange({ min: 2.5 })).toBeNull()
    expect(readRange('3-4 horas')).toBeNull()
    expect(readRange(null)).toBeNull()
  })

  it('reads minutes only as positive whole numbers', () => {
    expect(readMinutes(30)).toBe(30)
    expect(readMinutes(0)).toBeNull()
    expect(readMinutes('30 minutos')).toBeNull()
  })

  it('reads a season as all year or as a month range', () => {
    expect(readSeason({ allYear: true, startMonth: 10 })).toEqual({ allYear: true })
    expect(readSeason({ startMonth: 10, endMonth: 11 })).toEqual({ allYear: false, startMonth: 10, endMonth: 11 })
    expect(readSeason({ allYear: false, startMonth: 11, endMonth: 2 })).toEqual({ allYear: false, startMonth: 11, endMonth: 2 })
    expect(readSeason({ startMonth: 10 })).toBeNull()
    expect(readSeason({ startMonth: 13, endMonth: 2 })).toBeNull()
    expect(readSeason('Octubre – Noviembre')).toBeNull()
  })
})

describe('formatting for the page', () => {
  it('formats minutes in the most natural unit', () => {
    expect(formatMinutes(1)).toBe('1 minuto')
    expect(formatMinutes(30)).toBe('30 minutos')
    expect(formatMinutes(60)).toBe('1 hora')
    expect(formatMinutes(180)).toBe('3 horas')
    expect(formatMinutes(90)).toBe('1 h 30 min')
  })

  it('formats time ranges as in the examples', () => {
    expect(formatMinuteRange({ min: 180, max: 240 })).toBe('3-4 horas')
    expect(formatMinuteRange({ min: 30, max: 45 })).toBe('30-45 minutos')
    expect(formatMinuteRange({ min: 30, max: null })).toBe('30 minutos')
    expect(formatMinuteRange({ min: 45, max: 90 })).toBe('45 minutos – 1 h 30 min')
  })

  it('formats servings', () => {
    expect(formatServings({ min: 4, max: 6 })).toBe('4-6 personas')
    expect(formatServings({ min: 1, max: null })).toBe('1 persona')
    expect(formatServings({ min: 8, max: null })).toBe('8 personas')
  })

  it('formats seasons', () => {
    expect(formatSeason({ allYear: false, startMonth: 10, endMonth: 11 })).toBe('Octubre – Noviembre')
    expect(formatSeason({ allYear: false, startMonth: 12, endMonth: 12 })).toBe('Diciembre')
    expect(formatSeason({ allYear: true })).toBe('Todo el año')
  })
})

describe('Studio validation', () => {
  it('accepts an empty or valid range', () => {
    expect(validateRange(undefined)).toBe(true)
    expect(validateRange({ min: 3 })).toBe(true)
    expect(validateRange({ min: 3, max: 4 })).toBe(true)
  })

  it('rejects a range without min or with max below min', () => {
    expect(validateRange({ max: 4 })).toBe('Indica el mínimo.')
    expect(validateRange({ min: 6, max: 4 })).toBe('El máximo no puede ser menor que el mínimo.')
  })

  it('requires both months unless the season is all year', () => {
    expect(validateSeason(undefined)).toBe(true)
    expect(validateSeason({ allYear: true })).toBe(true)
    expect(validateSeason({ startMonth: 11, endMonth: 2 })).toBe(true)
    expect(validateSeason({ startMonth: 10 })).toBe('Indica el mes de inicio y el de fin, o marca "Todo el año".')
  })
})

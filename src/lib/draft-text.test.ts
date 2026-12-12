import { describe, expect, it } from 'vitest'
import { findByTitle, normalizeName } from './draft-text'

describe('normalizeName', () => {
  it('quita acentos, pasa a minúsculas y junta los espacios', () => {
    expect(normalizeName('  Café   DE  Olla ')).toBe('cafe de olla')
  })
})

describe('findByTitle', () => {
  const categorias = [
    { _id: 'c1', title: 'Caldos y Sopas', extra: 1 },
    { _id: 'c2', title: 'Postres' },
    { _id: 'c3', title: 'Postres y Dulcería' },
  ]

  it('devuelve el elemento completo cuando el nombre coincide exacto con uno solo', () => {
    expect(findByTitle(categorias, ' caldos  Y sopas ')).toEqual({ status: 'found', match: categorias[0] })
  })

  it('prefiere la coincidencia exacta a las parciales', () => {
    expect(findByTitle(categorias, 'postres')).toEqual({ status: 'found', match: categorias[1] })
  })

  it('es ambiguo con varias coincidencias exactas o parciales', () => {
    const repetidas = [categorias[1], { _id: 'c9', title: 'POSTRES' }]
    expect(findByTitle(repetidas, 'postres')).toEqual({ status: 'ambiguous', candidates: repetidas })
    expect(findByTitle(categorias, 'dulce')).toEqual({ status: 'ambiguous', candidates: [categorias[2]] })
    expect(findByTitle(categorias, 'sopa')).toEqual({ status: 'ambiguous', candidates: [categorias[0]] })
  })

  it('no encuentra nada con nombre vacío, títulos vacíos o sin parecido', () => {
    expect(findByTitle(categorias, '  ')).toEqual({ status: 'missing' })
    expect(findByTitle([{ title: ' ' }], 'postres')).toEqual({ status: 'missing' })
    expect(findByTitle(categorias, 'Bebidas')).toEqual({ status: 'missing' })
  })
})

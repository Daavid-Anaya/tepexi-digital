import { describe, expect, it } from 'vitest'
import {
  buildEventoDocument,
  findDuplicateEventos,
  findLugar,
  localToInstant,
  parseEventoInput,
  slugify,
  toPortableText,
} from './evento-draft'

function keys() {
  let next = 0
  return () => `k${++next}`
}

const singleInput = {
  title: 'Noche de Tecuanes',
  description: 'Danza tradicional en la plaza.\n\nEntrada libre.',
  image: { path: 'flyer.jpg', alt: 'Bailarines con máscaras de tecuán' },
  date: '2026-12-20T18:00',
  endDate: '2026-12-20T21:30',
  location: { lugar: 'Plaza Principal' },
}

function parseOk(raw: unknown) {
  const result = parseEventoInput(raw, { makeKey: keys() })
  if (!result.ok) throw new Error(`expected ok, got ${result.errors.join(' | ')}`)
  return result
}

function parseErrors(raw: unknown) {
  const result = parseEventoInput(raw, { makeKey: keys() })
  if (result.ok) throw new Error('expected errors')
  return result.errors
}

describe('slugify', () => {
  it('quita acentos, pasa a minúsculas y une con guiones', () => {
    expect(slugify('  Feria de Tepexi: ¡Año 2026!  ')).toBe('feria-de-tepexi-ano-2026')
  })

  it('corta a 96 caracteres sin dejar un guion final', () => {
    const slug = slugify(`${'a'.repeat(95)} b`)
    expect(slug).toBe('a'.repeat(95))
  })
})

describe('localToInstant', () => {
  it('interpreta la hora local en la zona horaria del evento', () => {
    expect(localToInstant('2026-12-20T18:00', 'America/Mexico_City')).toBe('2026-12-21T00:00:00.000Z')
  })

  it('respeta un offset explícito', () => {
    expect(localToInstant('2026-12-20T18:00:00-05:00', 'America/Mexico_City')).toBe('2026-12-20T23:00:00.000Z')
  })

  it('rechaza fechas que no existen o mal formadas', () => {
    expect(localToInstant('2026-02-30T10:00', 'America/Mexico_City')).toBeNull()
    expect(localToInstant('20 de diciembre', 'America/Mexico_City')).toBeNull()
  })
})

describe('toPortableText', () => {
  it('convierte cada párrafo en un bloque normal y une los saltos simples', () => {
    expect(toPortableText('Primera línea\nsigue.\n\n  Segundo párrafo  ', keys())).toEqual([
      { _type: 'block', _key: 'k1', style: 'normal', markDefs: [], children: [{ _type: 'span', _key: 'k2', text: 'Primera línea sigue.', marks: [] }] },
      { _type: 'block', _key: 'k3', style: 'normal', markDefs: [], children: [{ _type: 'span', _key: 'k4', text: 'Segundo párrafo', marks: [] }] },
    ])
  })
})

describe('parseEventoInput', () => {
  it('normaliza un evento único con slug derivado y fechas en UTC', () => {
    const { evento, warnings } = parseOk(singleInput)
    expect(evento).toMatchObject({
      title: 'Noche de Tecuanes',
      slug: 'noche-de-tecuanes',
      schedule: {
        scheduleType: 'single',
        timezone: 'America/Mexico_City',
        closed: false,
        date: '2026-12-21T00:00:00.000Z',
        endDate: '2026-12-21T03:30:00.000Z',
      },
      location: { lugar: 'Plaza Principal' },
      isFeatured: false,
    })
    expect(warnings).toEqual([])
  })

  it('normaliza una actividad semanal y genera las claves de las sesiones', () => {
    const { evento } = parseOk({
      title: 'Taller de barro',
      scheduleType: 'weekly',
      weekly: { seriesStart: '2027-01-09', slots: [{ weekday: 6, startTime: '10:00', endTime: '12:00' }] },
      location: { text: 'Casa de Cultura' },
    })
    expect(evento.schedule).toEqual({
      scheduleType: 'weekly',
      timezone: 'America/Mexico_City',
      closed: false,
      weekly: {
        seriesStart: '2027-01-09',
        slots: [{ _type: 'weeklySlot', _key: 'k1', weekday: 6, startTime: '10:00', endTime: '12:00', endsNextDay: false }],
      },
    })
  })

  it('advierte lo que falta sin bloquear la carga', () => {
    const { warnings } = parseOk({
      title: 'Evento mínimo',
      date: '2026-12-20T18:00',
      seo: { metaTitle: 'x'.repeat(61), metaDescription: 'y'.repeat(161) },
    })
    expect(warnings).toEqual([
      'Sin descripción: la página del evento quedará vacía.',
      'Sin imagen: se usará la imagen genérica de la agenda.',
      'Sin ubicación: el evento no mostrará dónde se realiza.',
      'seo.metaTitle tiene 61 caracteres; se recomiendan 60 como máximo.',
      'seo.metaDescription tiene 161 caracteres; se recomiendan 160 como máximo.',
    ])
  })

  it('rechaza entradas que no son un objeto', () => {
    expect(parseErrors(null)).toEqual(['El evento debe ser un objeto JSON.'])
  })

  it('rechaza campos desconocidos para no perder datos mal nombrados', () => {
    expect(parseErrors({ ...singleInput, fecha: '2026-12-20' })).toEqual(['Campo desconocido: "fecha".'])
  })

  it('exige título, alt de la imagen y una fecha válida', () => {
    expect(parseErrors({ image: { path: 'flyer.jpg' }, date: 'mañana' })).toEqual([
      'Falta "title".',
      'La imagen necesita "alt" (texto alternativo).',
      '"date" debe ser una fecha y hora como 2026-12-20T18:00.',
    ])
  })

  it('rechaza formatos de imagen que Sanity no debe recibir', () => {
    expect(parseErrors({ ...singleInput, image: { path: 'flyer.pdf', alt: 'Flyer' } })).toEqual([
      'La imagen debe ser .jpg, .jpeg, .png o .webp.',
    ])
  })

  it('aplica la misma regla de horario que el Studio', () => {
    expect(parseErrors({ ...singleInput, endDate: '2026-12-20T17:00' })).toEqual([
      'Horario inválido: End date must follow start date.',
    ])
  })

  it('rechaza un slug con formato inválido', () => {
    expect(parseErrors({ ...singleInput, slug: 'Noche de Tecuanes' })).toEqual([
      '"slug" solo admite minúsculas, números y guiones (ej. noche-de-tecuanes).',
    ])
  })

  it('exige exactamente una forma de ubicación', () => {
    expect(parseErrors({ ...singleInput, location: { lugar: 'Plaza', text: 'Plaza' } })).toEqual([
      '"location" debe ser { "lugar": "..." } o { "text": "..." }.',
    ])
  })

  it('deja las excepciones semanales para el Studio', () => {
    expect(parseErrors({
      title: 'Taller',
      scheduleType: 'weekly',
      weekly: { seriesStart: '2027-01-09', slots: [{ weekday: 6, startTime: '10:00', endTime: '12:00' }], exceptions: [] },
    })).toEqual(['Campo desconocido: "weekly.exceptions". Las excepciones se cargan desde el Studio.'])
  })
})

describe('findLugar', () => {
  const lugares = [
    { _id: 'l1', title: 'Plaza Principal' },
    { _id: 'l2', title: 'Ex Convento de Tepexi' },
    { _id: 'l3', title: 'Convento Viejo' },
  ]

  it('encuentra el lugar sin importar acentos ni mayúsculas', () => {
    expect(findLugar(lugares, '  plaza  PRINCIPAL ')).toEqual({ status: 'found', lugar: lugares[0] })
  })

  it('marca como ambiguo un nombre que solo coincide en parte', () => {
    expect(findLugar(lugares, 'convento')).toEqual({ status: 'ambiguous', candidates: [lugares[1], lugares[2]] })
  })

  it('informa que no existe cuando nada se parece', () => {
    expect(findLugar(lugares, 'Mercado municipal')).toEqual({ status: 'missing' })
  })
})

describe('findDuplicateEventos', () => {
  const { evento } = parseOk(singleInput)

  it('detecta el mismo slug y el mismo título en el mismo día local', () => {
    const existing = [
      { _id: 'a', title: 'Otro', slug: 'noche-de-tecuanes', date: '2027-01-01T00:00:00.000Z' },
      { _id: 'b', title: 'NOCHE de tecuanes', slug: 'otra', date: '2026-12-20T23:00:00.000Z' },
      { _id: 'c', title: 'Noche de Tecuanes', slug: 'otra-mas', date: '2026-12-22T23:00:00.000Z' },
    ]
    expect(findDuplicateEventos(existing, evento).map((item) => item._id)).toEqual(['a', 'b'])
  })

  it('trata como duplicado un evento semanal con el mismo título', () => {
    expect(findDuplicateEventos([{ _id: 'w', title: 'Noche de Tecuanes', slug: 'serie', date: null }], evento)).toHaveLength(1)
  })
})

describe('buildEventoDocument', () => {
  it('arma el borrador con referencias a la imagen y al lugar', () => {
    const { evento } = parseOk(singleInput)
    const doc = buildEventoDocument(evento, { id: 'drafts.abc', imageAssetId: 'image-1', lugarId: 'l1', makeKey: keys() })
    expect(doc).toEqual({
      _id: 'drafts.abc',
      _type: 'evento',
      title: 'Noche de Tecuanes',
      slug: { _type: 'slug', current: 'noche-de-tecuanes' },
      description: toPortableText(singleInput.description, keys()),
      image: { _type: 'image', asset: { _type: 'reference', _ref: 'image-1' }, alt: 'Bailarines con máscaras de tecuán' },
      scheduleType: 'single',
      timezone: 'America/Mexico_City',
      closed: false,
      date: '2026-12-21T00:00:00.000Z',
      endDate: '2026-12-21T03:30:00.000Z',
      location: { _type: 'reference', _ref: 'l1' },
      isFeatured: false,
    })
  })

  it('usa locationText cuando el lugar no está en el directorio', () => {
    const { evento } = parseOk({ ...singleInput, image: undefined, description: undefined, seo: { metaTitle: 'Tecuanes' } })
    const doc = buildEventoDocument(evento, { id: 'drafts.abc', locationText: 'Plaza Principal', makeKey: keys() })
    expect(doc.location).toBeUndefined()
    expect(doc.locationText).toBe('Plaza Principal')
    expect(doc.image).toBeUndefined()
    expect(doc.description).toBeUndefined()
    expect(doc.seo).toEqual({ metaTitle: 'Tecuanes' })
  })

  it('rechaza ids que no sean de borrador', () => {
    const { evento } = parseOk(singleInput)
    expect(() => buildEventoDocument(evento, { id: 'abc', makeKey: keys() })).toThrow('El id debe empezar con "drafts."')
  })
})

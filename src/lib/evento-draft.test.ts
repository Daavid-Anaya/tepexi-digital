import { describe, expect, it } from 'vitest'
import {
  buildEventoDocument,
  findDuplicateEventos,
  findLugar,
  localToInstant,
  parseEventoInput,
  translateScheduleError,
} from './evento-draft'
import { slugify } from './draft-text'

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

  it('devuelve null para una hora local que no existe (salto de horario de verano)', () => {
    expect(localToInstant('2026-03-08T02:30', 'America/New_York')).toBeNull()
    expect(localToInstant('2026-03-08T02:00', 'America/New_York')).toBeNull()
    expect(localToInstant('2026-03-08T02:59:59', 'America/New_York')).toBeNull()
  })

  it('conserva las horas vecinas al salto de horario de verano', () => {
    expect(localToInstant('2026-03-08T01:59', 'America/New_York')).toBe('2026-03-08T06:59:00.000Z')
    expect(localToInstant('2026-03-08T03:00', 'America/New_York')).toBe('2026-03-08T07:00:00.000Z')
  })

  it('usa el instante más temprano en una hora local repetida', () => {
    expect(localToInstant('2026-11-01T01:30', 'America/New_York')).toBe('2026-11-01T05:30:00.000Z')
    expect(localToInstant('2026-11-01T01:00', 'America/New_York')).toBe('2026-11-01T05:00:00.000Z')
    expect(localToInstant('2026-11-01T02:00', 'America/New_York')).toBe('2026-11-01T07:00:00.000Z')
  })

  it('convierte una hora normal en una zona con horario de verano', () => {
    expect(localToInstant('2026-07-01T12:00', 'America/New_York')).toBe('2026-07-01T16:00:00.000Z')
    expect(localToInstant('2026-01-15T12:00', 'America/New_York')).toBe('2026-01-15T17:00:00.000Z')
  })

  it('no altera la zona por defecto en las fechas de cambio de horario de otros países', () => {
    expect(localToInstant('2026-03-08T02:30', 'America/Mexico_City')).toBe('2026-03-08T08:30:00.000Z')
    expect(localToInstant('2026-11-01T01:30', 'America/Mexico_City')).toBe('2026-11-01T07:30:00.000Z')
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
      seo: { metaTitle: 'x'.repeat(61), metaDescription: 'y'.repeat(126) },
    })
    expect(warnings).toEqual([
      'Sin descripción: la página del evento quedará vacía.',
      'Sin imagen: se usará la imagen genérica de la agenda.',
      'Sin ubicación: el evento no mostrará dónde se realiza.',
      'seo.metaTitle tiene 61 caracteres; se recomiendan 60 como máximo.',
      'seo.metaDescription tiene 126 caracteres; se recomiendan 125 como máximo.',
    ])
  })

  it('no avisa por una metaDescription de 125 caracteres, el largo que muestran las vistas previas', () => {
    const { warnings } = parseOk({
      title: 'Evento mínimo',
      date: '2026-12-20T18:00',
      seo: { metaTitle: 'x'.repeat(60), metaDescription: 'y'.repeat(125) },
    })
    expect(warnings.filter((warning) => warning.startsWith('seo.'))).toEqual([])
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
      'Horario inválido: La fecha de fin debe ser posterior a la de inicio.',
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

  it('ignora lugares cuyo título queda vacío al normalizarlo', () => {
    const conVacios = [{ _id: 'v1', title: '   ' }, { _id: 'v2', title: '\u0301' }, ...lugares]
    expect(findLugar(conVacios, 'Mercado municipal')).toEqual({ status: 'missing' })
    expect(findLugar(conVacios, 'plaza principal')).toEqual({ status: 'found', lugar: lugares[0] })
    expect(findLugar(conVacios, 'convento')).toEqual({ status: 'ambiguous', candidates: [lugares[1], lugares[2]] })
  })

  it('devuelve missing cuando el nombre buscado queda vacío', () => {
    expect(findLugar(lugares, '   ')).toEqual({ status: 'missing' })
    expect(findLugar([{ _id: 'v1', title: ' ' }, ...lugares], '')).toEqual({ status: 'missing' })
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
      description: [
        { _type: 'block', _key: 'k1', style: 'normal', markDefs: [], children: [{ _type: 'span', _key: 'k2', text: 'Danza tradicional en la plaza.', marks: [] }] },
        { _type: 'block', _key: 'k3', style: 'normal', markDefs: [], children: [{ _type: 'span', _key: 'k4', text: 'Entrada libre.', marks: [] }] },
      ],
      image: { _type: 'image', asset: { _type: 'reference', _ref: 'image-1' }, alt: 'Bailarines con máscaras de tecuán' },
      scheduleType: 'single',
      timezone: 'America/Mexico_City',
      closed: false,
      date: '2026-12-21T00:00:00.000Z',
      endDate: '2026-12-21T03:30:00.000Z',
      location: { _type: 'reference', _ref: 'l1' },
      isFeatured: false,
      seo: { ogImage: { _type: 'image', asset: { _type: 'reference', _ref: 'image-1' }, alt: 'Bailarines con máscaras de tecuán' } },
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

  it('convierte la descripción en Markdown a bloques de Portable Text (S27)', () => {
    const { evento } = parseOk({ ...singleInput, description: '## Qué te llevás\n\n- **Danza** en vivo' })
    const doc = buildEventoDocument(evento, { id: 'drafts.abc', imageAssetId: 'image-1', makeKey: keys() })
    expect(doc.description).toEqual([
      { _type: 'block', _key: 'k1', style: 'h2', markDefs: [], children: [{ _type: 'span', _key: 'k2', text: 'Qué te llevás', marks: [] }] },
      {
        _type: 'block',
        _key: 'k3',
        style: 'normal',
        listItem: 'bullet',
        level: 1,
        markDefs: [],
        children: [{ _type: 'span', _key: 'k4', text: 'Danza', marks: ['strong'] }, { _type: 'span', _key: 'k5', text: ' en vivo', marks: [] }],
      },
    ])
  })

  it('con imagen, seo.ogImage reutiliza el mismo asset y el alt de la imagen (S28)', () => {
    const { evento } = parseOk({ ...singleInput, seo: { metaTitle: 'Tecuanes' } })
    const doc = buildEventoDocument(evento, { id: 'drafts.abc', imageAssetId: 'image-1', makeKey: keys() })
    expect(doc.seo).toEqual({
      metaTitle: 'Tecuanes',
      ogImage: { _type: 'image', asset: { _type: 'reference', _ref: 'image-1' }, alt: 'Bailarines con máscaras de tecuán' },
    })
    expect(doc.image?.asset._ref).toBe(doc.seo?.ogImage?.asset._ref)
  })

  it('seo.ogImageAlt se usa como alt de la imagen para redes y no se escribe como campo propio (S28)', () => {
    const { evento } = parseOk({ ...singleInput, seo: { metaDescription: 'Danza en la plaza', ogImageAlt: 'Danzantes bajo las luces de la plaza' } })
    const doc = buildEventoDocument(evento, { id: 'drafts.abc', imageAssetId: 'image-1', makeKey: keys() })
    expect(doc.image?.alt).toBe('Bailarines con máscaras de tecuán')
    expect(doc.seo).toEqual({
      metaDescription: 'Danza en la plaza',
      ogImage: { _type: 'image', asset: { _type: 'reference', _ref: 'image-1' }, alt: 'Danzantes bajo las luces de la plaza' },
    })
  })

  it('el marcador de la prueba en seco aparece también en seo.ogImage (S28)', () => {
    const { evento } = parseOk(singleInput)
    const doc = buildEventoDocument(evento, { id: 'drafts.abc', imageAssetId: '(se sube al confirmar)', makeKey: keys() })
    expect(doc.image?.asset._ref).toBe('(se sube al confirmar)')
    expect(doc.seo?.ogImage?.asset._ref).toBe('(se sube al confirmar)')
  })

  it('sin imagen no hay seo.ogImage (S28)', () => {
    const { evento } = parseOk({ ...singleInput, image: undefined })
    const doc = buildEventoDocument(evento, { id: 'drafts.abc', locationText: 'Plaza Principal', makeKey: keys() })
    expect(doc.seo).toBeUndefined()
  })

  it('rechaza ids que no sean de borrador', () => {
    const { evento } = parseOk(singleInput)
    expect(() => buildEventoDocument(evento, { id: 'abc', makeKey: keys() })).toThrow('El id debe empezar con "drafts."')
  })
})

describe('título', () => {
  it('colapsa los espacios repetidos y deriva el slug del título limpio', () => {
    const { evento } = parseOk({ ...singleInput, title: '  Noche   de \t Tecuanes  ' })
    expect(evento.title).toBe('Noche de Tecuanes')
    expect(evento.slug).toBe('noche-de-tecuanes')
  })
})

describe('translateScheduleError', () => {
  it('traduce un mensaje conocido', () => {
    expect(translateScheduleError('End date must follow start date.')).toBe('La fecha de fin debe ser posterior a la de inicio.')
  })

  it('muestra tal cual un mensaje sin traducción', () => {
    expect(translateScheduleError('Something new.')).toBe('Something new.')
  })

  it('traduce el error de zona horaria de Intl', () => {
    expect(translateScheduleError('Invalid time zone specified: Mars/Base')).toBe('Zona horaria inválida: Mars/Base.')
  })

  it('muestra en español los errores del horario al validar un evento', () => {
    const base = { title: 'Taller', scheduleType: 'weekly' }
    const slot = { weekday: 6, startTime: '10:00', endTime: '12:00' }
    expect(parseErrors({ ...base, weekly: { seriesStart: '2027-01-09', slots: [{ ...slot, startTime: '12:00', endTime: '10:00' }] } })).toEqual([
      'Horario inválido: El fin debe ser posterior al inicio; marcá "endsNextDay" solo en sesiones nocturnas de menos de 24 horas.',
    ])
    expect(parseErrors({ ...base, weekly: { seriesStart: '2027-01-09', seriesEnd: '2027-01-02', slots: [slot] } })).toEqual([
      'Horario inválido: El fin de la serie no puede ser anterior a su inicio.',
    ])
    expect(parseErrors({ ...base, weekly: { seriesStart: '2027-01-09', slots: [] } })).toEqual([
      'Horario inválido: Indicá entre 1 y 21 sesiones semanales.',
    ])
  })
})

describe('horarios inválidos en español (S25)', () => {
  const weekly = { title: 'Taller', scheduleType: 'weekly' }
  const slot = { weekday: 6, startTime: '10:00', endTime: '12:00' }
  const withSlot = (overrides: Record<string, unknown>) => ({
    ...weekly,
    weekly: { seriesStart: '2027-01-09', slots: [{ ...slot, ...overrides }] },
  })

  it('un fin anterior al inicio', () => {
    expect(parseErrors({ ...singleInput, endDate: '2026-12-20T17:00' })).toEqual([
      'Horario inválido: La fecha de fin debe ser posterior a la de inicio.',
    ])
    expect(parseErrors(withSlot({ startTime: '12:00', endTime: '10:00' }))).toEqual([
      'Horario inválido: El fin debe ser posterior al inicio; marcá "endsNextDay" solo en sesiones nocturnas de menos de 24 horas.',
    ])
  })

  it('un día de la semana inválido', () => {
    expect(parseErrors(withSlot({ weekday: 7 }))).toEqual([
      '"weekly.slots[0].weekday" debe ser un entero de 0 (domingo) a 6 (sábado).',
    ])
  })

  it('una hora que no es HH:mm', () => {
    expect(parseErrors(withSlot({ startTime: '25:00' }))).toEqual([
      '"weekly.slots[0].startTime" debe ser una hora como 10:00.',
    ])
  })

  it('una serie semanal sin sesiones', () => {
    expect(parseErrors({ ...weekly, weekly: { seriesStart: '2027-01-09', slots: [] } })).toEqual([
      'Horario inválido: Indicá entre 1 y 21 sesiones semanales.',
    ])
  })
})

describe('parseEventoInput: entradas inválidas', () => {
  const weeklyBase = { title: 'Taller', scheduleType: 'weekly' }
  const slot = { weekday: 6, startTime: '10:00', endTime: '12:00' }
  const weekly = (overrides: Record<string, unknown> = {}, slotOverrides: Record<string, unknown> = {}) => ({
    ...weeklyBase,
    weekly: { seriesStart: '2027-01-09', slots: [{ ...slot, ...slotOverrides }], ...overrides },
  })

  it('exige seriesStart en una actividad semanal', () => {
    expect(parseErrors({ ...weeklyBase, weekly: { slots: [slot] } })).toEqual([
      'Falta "weekly.seriesStart" (fecha de inicio de la serie, como 2027-01-09).',
    ])
  })

  it('valida que seriesStart y seriesEnd sean fechas YYYY-MM-DD', () => {
    for (const bad of [20270109, '09/01/2027', '2027-02-30', '2027-1-9', true]) {
      expect(parseErrors(weekly({ seriesStart: bad }))).toEqual(['"weekly.seriesStart" debe ser una fecha como 2027-01-09.'])
      expect(parseErrors(weekly({ seriesEnd: bad }))).toEqual(['"weekly.seriesEnd" debe ser una fecha como 2027-03-27.'])
    }
  })

  it('valida que weekday sea un entero de 0 a 6', () => {
    for (const bad of ['sábado', 7, -1, 1.5, '6', null]) {
      expect(parseErrors(weekly({}, { weekday: bad }))).toEqual([
        '"weekly.slots[0].weekday" debe ser un entero de 0 (domingo) a 6 (sábado).',
      ])
    }
  })

  it('valida que startTime y endTime sean HH:mm', () => {
    for (const bad of ['10', 1000, '25:00', '10:60', '10:00:00', null]) {
      expect(parseErrors(weekly({}, { startTime: bad }))).toEqual(['"weekly.slots[0].startTime" debe ser una hora como 10:00.'])
      expect(parseErrors(weekly({}, { endTime: bad }))).toEqual(['"weekly.slots[0].endTime" debe ser una hora como 10:00.'])
    }
  })

  it('valida que endsNextDay sea booleano', () => {
    expect(parseErrors(weekly({}, { endsNextDay: 'sí' }))).toEqual(['"weekly.slots[0].endsNextDay" debe ser true o false.'])
    expect(parseErrors(weekly({}, { endsNextDay: 1 }))).toEqual(['"weekly.slots[0].endsNextDay" debe ser true o false.'])
  })

  it('acepta endsNextDay booleano y lo respeta', () => {
    const { evento } = parseOk(weekly({}, { startTime: '22:00', endTime: '02:00', endsNextDay: true }))
    expect(evento.schedule).toMatchObject({ weekly: { slots: [{ startTime: '22:00', endTime: '02:00', endsNextDay: true }] } })
  })

  it('junta los errores de todas las sesiones antes de validar el horario', () => {
    expect(parseErrors({
      ...weeklyBase,
      weekly: {
        seriesStart: 'pronto',
        slots: [{ weekday: 9, startTime: 'x', endTime: '12:00' }, { weekday: 1, startTime: '10:00', endTime: '11:00', endsNextDay: 'no' }],
      },
    })).toEqual([
      '"weekly.seriesStart" debe ser una fecha como 2027-01-09.',
      '"weekly.slots[0].weekday" debe ser un entero de 0 (domingo) a 6 (sábado).',
      '"weekly.slots[0].startTime" debe ser una hora como 10:00.',
      '"weekly.slots[1].endsNextDay" debe ser true o false.',
    ])
  })

  it('rechaza sesiones que no son objetos y una lista de sesiones que no es lista', () => {
    expect(parseErrors({ ...weeklyBase, weekly: { seriesStart: '2027-01-09', slots: ['sábado'] } })).toEqual(['"weekly.slots[0]" debe ser un objeto.'])
    expect(parseErrors({ ...weeklyBase, weekly: { seriesStart: '2027-01-09', slots: 'sábados' } })).toEqual(['"weekly.slots" debe ser una lista de sesiones.'])
  })

  it('exige "weekly" y rechaza fechas únicas en una actividad semanal', () => {
    expect(parseErrors(weeklyBase)).toEqual(['Falta "weekly" con "seriesStart" y "slots".'])
    expect(parseErrors({ ...weekly(), date: '2026-12-20T18:00', endDate: '2026-12-20T19:00' })).toEqual([
      'Una actividad semanal usa "weekly", no "date" ni "endDate".',
    ])
  })

  it('rechaza "weekly" en un evento único y un scheduleType desconocido', () => {
    expect(parseErrors({ ...singleInput, weekly: { seriesStart: '2027-01-09', slots: [slot] } })).toEqual([
      '"weekly" solo se usa con "scheduleType": "weekly".',
    ])
    expect(parseErrors({ ...singleInput, scheduleType: 'monthly' })).toEqual(['"scheduleType" debe ser "single" o "weekly".'])
  })

  it('rechaza una zona horaria inválida', () => {
    for (const bad of ['Mars/Base', '', 5]) {
      expect(parseErrors({ ...singleInput, timezone: bad })).toEqual(['"timezone" debe ser un identificador IANA como America/Mexico_City.'])
    }
  })

  it('rechaza una hora local inexistente en la zona del evento', () => {
    expect(parseErrors({ ...singleInput, timezone: 'America/New_York', date: '2026-03-08T02:30', endDate: undefined })).toEqual([
      '"date" debe ser una fecha y hora como 2026-12-20T18:00.',
    ])
  })

  it('exige isFeatured booleano', () => {
    for (const bad of ['sí', 1, 'true']) {
      expect(parseErrors({ ...singleInput, isFeatured: bad })).toEqual(['"isFeatured" debe ser true o false.'])
    }
  })

  it('exige que seo y location sean objetos', () => {
    for (const bad of ['texto', 5, ['a'], true]) {
      expect(parseErrors({ ...singleInput, seo: bad })).toEqual(['"seo" debe ser un objeto.'])
      expect(parseErrors({ ...singleInput, location: bad })).toEqual(['"location" debe ser { "lugar": "..." } o { "text": "..." }.'])
    }
  })

  it('exige que description sea texto', () => {
    expect(parseErrors({ ...singleInput, description: 5 })).toEqual(['"description" debe ser texto.'])
  })

  it('acepta seo.ogImageAlt con imagen y lo conserva en el evento (S28)', () => {
    const { evento, warnings } = parseOk({ ...singleInput, seo: { ogImageAlt: 'x'.repeat(200) } })
    expect(evento.seo).toEqual({ ogImageAlt: 'x'.repeat(200) })
    expect(warnings).toEqual([])
  })

  it('rechaza seo.ogImageAlt sin imagen (S28)', () => {
    expect(parseErrors({ ...singleInput, image: undefined, seo: { ogImageAlt: 'Danzantes' } })).toEqual([
      '"seo.ogImageAlt" necesita "image": es el texto alternativo de la imagen para redes.',
    ])
  })

  it('exige que seo.ogImageAlt sea texto (S28)', () => {
    for (const bad of [5, '  ', true, ['a']]) {
      expect(parseErrors({ ...singleInput, seo: { ogImageAlt: bad } })).toEqual(['"seo.ogImageAlt" debe ser texto.'])
    }
  })

  it('sigue rechazando claves de seo desconocidas', () => {
    expect(parseErrors({ ...singleInput, seo: { ogImage: 'x' } })).toEqual(['Campo desconocido: "seo.ogImage".'])
  })

  it('un error de Markdown en la descripción sale en español con su línea (S27)', () => {
    expect(parseErrors({ ...singleInput, description: 'Hola\n\n# Título\n\nUn **énfasis' })).toEqual([
      '"description": Línea 3: el título de nivel 1 ("# ") no se admite; usá "## ", "### " o "#### ".',
      '"description": Línea 5: la marca "**" no se cierra.',
    ])
  })

  it('validar la descripción no consume claves: las sesiones semanales conservan su numeración (S27)', () => {
    const { evento } = parseOk({
      title: 'Taller',
      description: '## Hola\n\n- uno',
      scheduleType: 'weekly',
      weekly: { seriesStart: '2027-01-09', slots: [{ weekday: 6, startTime: '10:00', endTime: '12:00' }] },
    })
    expect(evento.schedule).toMatchObject({ weekly: { slots: [{ _key: 'k1' }] } })
    expect(evento.description).toBe('## Hola\n\n- uno')
  })
})

import { describe, expect, it } from 'vitest'
import {
  buildPlatilloDocument,
  findDuplicatePlatillos,
  listPlatilloImages,
  parsePlatilloInput,
} from './platillo-draft'

function keys() {
  let next = 0
  return () => `k${++next}`
}

const minimal = { title: 'Mole de Caderas', category: 'Platos fuertes' }

const full = {
  title: 'Mole de Caderas',
  category: 'Platos fuertes',
  introduction: 'Un guiso ancestral.',
  description: 'Se prepara en temporada.\n\nSe sirve con tortillas.',
  images: [
    { path: 'a.jpg', alt: 'Plato de mole de caderas' },
    { path: 'b.png', decorative: true },
  ],
  descriptionImage: { path: 'c.webp', alt: 'Cocinera preparando el mole' },
  keyIngredients: [
    { name: 'Chile guajillo', description: 'Da el color.', icon: 'flame' },
    { name: 'Maíz', icon: 'grain' },
    { name: 'Hoja santa', icon: 'leaf' },
    { name: 'Caderas', image: { path: 'd.jpg', alt: 'Caderas de chivo' } },
    { name: 'Sal' },
  ],
  preparationSteps: [
    { title: 'Remojar', description: 'Remojá los chiles.', durationMinutes: 30 },
    { title: 'Servir', description: 'Servilo caliente.' },
  ],
  dishType: ['platos-fuertes', 'caldos-sopas', 'platos-fuertes'],
  priceRange: '$$',
  difficulty: 'medio',
  origin: 'Mixteca Poblana, Puebla',
  preparationTime: { min: 180, max: 240 },
  servings: { min: 4, max: 4 },
  season: { startMonth: 10, endMonth: 11 },
  quote: { text: 'Sin mole no hay fiesta.', author: 'Doña Lupe' },
  seo: { metaTitle: 'Mole de Caderas', metaDescription: 'El guiso de la Mixteca.', ogImageAlt: 'Mole servido' },
}

function parseOk(raw: unknown) {
  const result = parsePlatilloInput(raw, { makeKey: keys() })
  if (!result.ok) throw new Error(`expected ok, got ${result.errors.join(' | ')}`)
  return result
}

function parseErrors(raw: unknown) {
  const result = parsePlatilloInput(raw, { makeKey: keys() })
  if (result.ok) throw new Error('expected errors')
  return result.errors
}

describe('parsePlatilloInput: título, slug y categoría', () => {
  it('acepta lo mínimo (título y categoría) y deriva el slug', () => {
    const { platillo } = parseOk({ title: '  Mole   de Caderas ', category: ' Platos fuertes ' })
    expect(platillo).toEqual({
      title: 'Mole de Caderas',
      slug: 'mole-de-caderas',
      category: 'Platos fuertes',
      images: [],
      keyIngredients: [],
      preparationSteps: [],
      dishType: [],
    })
  })

  it('rechaza lo que no es un objeto', () => {
    for (const bad of [null, 'x', 3, [], undefined]) {
      expect(parseErrors(bad)).toEqual(['El platillo debe ser un objeto JSON.'])
    }
  })

  it('exige título y categoría', () => {
    expect(parseErrors({})).toEqual(['Falta "title".', 'Falta "category" (nombre de la categoría).'])
    expect(parseErrors({ title: '   ', category: '' })).toEqual(['Falta "title".', 'Falta "category" (nombre de la categoría).'])
  })

  it('exige que la categoría sea el nombre en texto', () => {
    expect(parseErrors({ ...minimal, category: 5 })).toEqual(['"category" debe ser el nombre de la categoría (texto).'])
  })

  it('acepta un slug propio válido', () => {
    expect(parseOk({ ...minimal, slug: 'mole-caderas' }).platillo.slug).toBe('mole-caderas')
  })

  it('rechaza un slug propio inválido', () => {
    for (const bad of ['Mole Caderas', 'mole_caderas', '', 7, 'a'.repeat(97)]) {
      expect(parseErrors({ ...minimal, slug: bad })).toEqual([
        '"slug" solo admite minúsculas, números y guiones (ej. mole-de-caderas).',
      ])
    }
  })

  it('un título larguísimo deriva un slug de 96 caracteres como máximo, válido y sin guion final', () => {
    const pattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
    // Palabras de 7 letras: el carácter 96 cae justo en un guion, que no debe quedar al final.
    const title = 'abcdefg '.repeat(20)
    const { slug } = parseOk({ title, category: 'Postres' }).platillo
    expect(slug.length).toBeLessThanOrEqual(96)
    expect(slug).toMatch(pattern)
    expect(slug.endsWith('-')).toBe(false)
    expect(slug).toBe('abcdefg-'.repeat(11) + 'abcdefg')
    // Una sola palabra enorme se corta exactamente en 96.
    expect(parseOk({ title: 'a'.repeat(200), category: 'Postres' }).platillo.slug).toBe('a'.repeat(96))
    // El corte justo antes de un guion también se limpia.
    const cut = parseOk({ title: `${'a'.repeat(95)} ${'b'.repeat(10)}`, category: 'Postres' }).platillo.slug
    expect(cut).toBe('a'.repeat(95))
    expect(cut).toMatch(pattern)
  })

  it('pide un slug cuando el título no genera ninguno', () => {
    expect(parseErrors({ title: '¡¡¡', category: 'Postres' })).toEqual(['El título no genera un slug válido; indicá "slug".'])
    expect(parseOk({ title: '¡¡¡', category: 'Postres', slug: 'postre' }).platillo.slug).toBe('postre')
  })

  it('rechaza campos desconocidos, incluido cost', () => {
    expect(parseErrors({ ...minimal, cost: 100, foo: 1 })).toEqual([
      'Campo desconocido: "cost".',
      'Campo desconocido: "foo".',
    ])
  })
})

describe('parsePlatilloInput: introducción y descripción', () => {
  it('exige texto', () => {
    expect(parseErrors({ ...minimal, introduction: 5, description: '  ' })).toEqual([
      '"introduction" debe ser texto.',
      '"description" debe ser texto.',
    ])
  })

  it('antepone el nombre del campo a los errores de Markdown', () => {
    const errors = parseErrors({ ...minimal, introduction: '# Título', description: '| a | b |' })
    expect(errors).toHaveLength(2)
    expect(errors[0].startsWith('"introduction": ')).toBe(true)
    expect(errors[1].startsWith('"description": ')).toBe(true)
  })

  it('conserva el Markdown tal cual cuando es válido', () => {
    const { platillo } = parseOk({ ...minimal, introduction: 'Un **guiso**.', description: '## Historia' })
    expect(platillo.introduction).toBe('Un **guiso**.')
    expect(platillo.description).toBe('## Historia')
  })
})

describe('parsePlatilloInput: imágenes de la galería', () => {
  it('exige una lista de objetos', () => {
    expect(parseErrors({ ...minimal, images: 'a.jpg' })).toEqual(['"images" debe ser una lista.'])
    expect(parseErrors({ ...minimal, images: ['a.jpg'] })).toEqual(['"images[0]" debe ser un objeto.'])
  })

  it('exige la ruta y una extensión de imagen', () => {
    expect(parseErrors({ ...minimal, images: [{ alt: 'x' }] })).toEqual(['"images[0].path" es obligatorio (ruta del archivo).'])
    expect(parseErrors({ ...minimal, images: [{ path: 'a.gif', alt: 'x' }] })).toEqual([
      '"images[0].path" debe ser .jpg, .jpeg, .png o .webp.',
    ])
  })

  it('exige alt salvo que la imagen sea decorativa', () => {
    expect(parseErrors({ ...minimal, images: [{ path: 'a.jpg' }] })).toEqual([
      '"images[0]" necesita "alt" (texto alternativo) o "decorative": true.',
    ])
    const { platillo } = parseOk({ ...minimal, images: [{ path: 'a.jpg', decorative: true }, { path: 'b.jpg', alt: 'x', decorative: false }] })
    expect(platillo.images).toEqual([
      { path: 'a.jpg', decorative: true },
      { path: 'b.jpg', alt: 'x', decorative: false },
    ])
  })

  it('valida los tipos de alt y decorative y las claves desconocidas', () => {
    expect(parseErrors({ ...minimal, images: [{ path: 'a.jpg', alt: 4, decorative: 'si', extra: 1 }] })).toEqual([
      'Campo desconocido: "images[0].extra".',
      '"images[0].decorative" debe ser true o false.',
      '"images[0].alt" debe ser texto.',
    ])
  })
})

describe('parsePlatilloInput: imagen de descripción', () => {
  it('exige objeto, ruta, extensión y alt', () => {
    expect(parseErrors({ ...minimal, descriptionImage: 'c.webp' })).toEqual([
      '"descriptionImage" debe ser un objeto con "path" y "alt".',
    ])
    expect(parseErrors({ ...minimal, descriptionImage: {} })).toEqual([
      '"descriptionImage.path" es obligatorio (ruta del archivo).',
      '"descriptionImage.alt" es obligatorio (texto alternativo).',
    ])
    expect(parseErrors({ ...minimal, descriptionImage: { path: 'c.tiff', alt: 'x', extra: true } })).toEqual([
      'Campo desconocido: "descriptionImage.extra".',
      '"descriptionImage.path" debe ser .jpg, .jpeg, .png o .webp.',
    ])
  })

  it('la acepta con ruta y alt', () => {
    expect(parseOk({ ...minimal, descriptionImage: { path: ' c.webp ', alt: ' Cocinera ' } }).platillo.descriptionImage).toEqual({
      path: 'c.webp',
      alt: 'Cocinera',
    })
  })
})

describe('parsePlatilloInput: ingredientes clave', () => {
  it('exige una lista de objetos con nombre', () => {
    expect(parseErrors({ ...minimal, keyIngredients: {} })).toEqual(['"keyIngredients" debe ser una lista.'])
    expect(parseErrors({ ...minimal, keyIngredients: ['sal'] })).toEqual(['"keyIngredients[0]" debe ser un objeto.'])
    expect(parseErrors({ ...minimal, keyIngredients: [{}] })).toEqual(['"keyIngredients[0].name" es obligatorio.'])
  })

  it('valida descripción, ícono y claves desconocidas', () => {
    expect(parseErrors({ ...minimal, keyIngredients: [{ name: 'Sal', description: 3, icon: 'star', extra: 1 }] })).toEqual([
      'Campo desconocido: "keyIngredients[0].extra".',
      '"keyIngredients[0].description" debe ser texto.',
      '"keyIngredients[0].icon" debe ser uno de: utensils, flame, leaf, grain.',
    ])
  })

  it('exige alt en la imagen del ingrediente y una extensión válida', () => {
    expect(parseErrors({ ...minimal, keyIngredients: [{ name: 'Sal', image: { path: 's.jpg' } }] })).toEqual([
      '"keyIngredients[0].image.alt" es obligatorio (texto alternativo).',
    ])
    expect(parseErrors({ ...minimal, keyIngredients: [{ name: 'Sal', image: { path: 's.bmp', alt: 'x' } }] })).toEqual([
      '"keyIngredients[0].image.path" debe ser .jpg, .jpeg, .png o .webp.',
    ])
  })

  it('normaliza los ingredientes válidos', () => {
    const { platillo } = parseOk({
      ...minimal,
      keyIngredients: [{ name: ' Sal ', description: ' Mineral ', icon: 'grain', image: { path: 's.jpg', alt: 'Sal gruesa' } }],
    })
    expect(platillo.keyIngredients).toEqual([
      { name: 'Sal', description: 'Mineral', icon: 'grain', image: { path: 's.jpg', alt: 'Sal gruesa' } },
    ])
  })
})

describe('parsePlatilloInput: pasos de preparación', () => {
  it('exige lista de objetos con título y descripción', () => {
    expect(parseErrors({ ...minimal, preparationSteps: 'x' })).toEqual(['"preparationSteps" debe ser una lista.'])
    expect(parseErrors({ ...minimal, preparationSteps: [3] })).toEqual(['"preparationSteps[0]" debe ser un objeto.'])
    expect(parseErrors({ ...minimal, preparationSteps: [{}] })).toEqual([
      '"preparationSteps[0].title" es obligatorio.',
      '"preparationSteps[0].description" es obligatorio.',
    ])
  })

  it('exige que la duración sea un entero positivo de minutos', () => {
    for (const bad of [0, -5, 1.5, '30']) {
      expect(parseErrors({ ...minimal, preparationSteps: [{ title: 'a', description: 'b', durationMinutes: bad }] })).toEqual([
        '"preparationSteps[0].durationMinutes" debe ser un entero positivo (minutos).',
      ])
    }
  })

  it('rechaza claves desconocidas (la clave del schema es "duration", la de entrada "durationMinutes")', () => {
    expect(parseErrors({ ...minimal, preparationSteps: [{ title: 'a', description: 'b', duration: 30 }] })).toEqual([
      'Campo desconocido: "preparationSteps[0].duration".',
    ])
  })
})

describe('parsePlatilloInput: tipos y valores simples', () => {
  it('lista los tipos válidos cuando hay desconocidos', () => {
    expect(parseErrors({ ...minimal, dishType: ['postres-dulces', 'pan-dulces', 'restaurante'] })).toEqual([
      '"dishType" tiene valores desconocidos: pan-dulces, restaurante. Valores válidos: antojitos, caldos-sopas, platos-fuertes, bebidas, postres-dulces.',
    ])
    expect(parseErrors({ ...minimal, dishType: 'bebidas' })).toEqual(['"dishType" debe ser una lista.'])
  })

  it('quita los tipos repetidos conservando el orden', () => {
    expect(parseOk({ ...minimal, dishType: ['bebidas', 'antojitos', 'bebidas'] }).platillo.dishType).toEqual(['bebidas', 'antojitos'])
  })

  it('valida priceRange, difficulty y origin', () => {
    expect(parseErrors({ ...minimal, priceRange: '$$$$', difficulty: 'dificil', origin: 4 })).toEqual([
      '"priceRange" debe ser "$", "$$" o "$$$".',
      '"difficulty" debe ser "facil", "medio" o "avanzado".',
      '"origin" debe ser texto.',
    ])
    const { platillo } = parseOk({ ...minimal, priceRange: '$', difficulty: 'avanzado', origin: ' Tepexi ' })
    expect(platillo).toMatchObject({ priceRange: '$', difficulty: 'avanzado', origin: 'Tepexi' })
  })
})

describe('parsePlatilloInput: rangos', () => {
  it('exige un objeto con min entero positivo', () => {
    expect(parseErrors({ ...minimal, preparationTime: 30 })).toEqual(['"preparationTime" debe ser un objeto { "min", "max" }.'])
    expect(parseErrors({ ...minimal, servings: {} })).toEqual(['Falta "servings.min".'])
    for (const bad of [0, 2.5, '4', -1]) {
      expect(parseErrors({ ...minimal, servings: { min: bad } })).toEqual(['"servings.min" debe ser un entero positivo.'])
    }
  })

  it('valida max y que no sea menor que min', () => {
    expect(parseErrors({ ...minimal, preparationTime: { min: 60, max: 0 } })).toEqual(['"preparationTime.max" debe ser un entero positivo.'])
    expect(parseErrors({ ...minimal, preparationTime: { min: 60, max: 30 } })).toEqual([
      '"preparationTime.max" no puede ser menor que "min".',
    ])
    expect(parseErrors({ ...minimal, servings: { min: 2, extra: 1 } })).toEqual(['Campo desconocido: "servings.extra".'])
  })

  it('guarda min y max, y max igual a min se guarda sin max', () => {
    expect(parseOk({ ...minimal, preparationTime: { min: 180, max: 240 }, servings: { min: 4, max: 4 } }).platillo).toMatchObject({
      preparationTime: { min: 180, max: 240 },
      servings: { min: 4 },
    })
    expect(parseOk({ ...minimal, servings: { min: 4, max: 4 } }).platillo.servings).toEqual({ min: 4 })
    expect(parseOk({ ...minimal, servings: { min: 3 } }).platillo.servings).toEqual({ min: 3 })
  })
})

describe('parsePlatilloInput: temporada', () => {
  it('acepta todo el año', () => {
    expect(parseOk({ ...minimal, season: { allYear: true } }).platillo.season).toEqual({ allYear: true })
  })

  it('acepta un rango de meses, también cruzando de año', () => {
    expect(parseOk({ ...minimal, season: { startMonth: 11, endMonth: 2 } }).platillo.season).toEqual({
      allYear: false,
      startMonth: 11,
      endMonth: 2,
    })
  })

  it('rechaza meses fuera de 1-12 o no enteros', () => {
    for (const bad of [0, 13, 1.5, '3']) {
      expect(parseErrors({ ...minimal, season: { startMonth: bad, endMonth: 3 } })).toEqual([
        '"season.startMonth" debe ser un entero de 1 a 12.',
      ])
      expect(parseErrors({ ...minimal, season: { startMonth: 3, endMonth: bad } })).toEqual([
        '"season.endMonth" debe ser un entero de 1 a 12.',
      ])
    }
  })

  it('pide los dos meses o todo el año', () => {
    expect(parseErrors({ ...minimal, season: {} })).toEqual(['"season" necesita "allYear": true o "startMonth" y "endMonth".'])
    expect(parseErrors({ ...minimal, season: { startMonth: 3 } })).toEqual(['Falta "season.endMonth".'])
    expect(parseErrors({ ...minimal, season: { endMonth: 3 } })).toEqual(['Falta "season.startMonth".'])
    expect(parseErrors({ ...minimal, season: 'todo el año' })).toEqual([
      '"season" debe ser { "allYear": true } o { "startMonth", "endMonth" }.',
    ])
  })

  it('no mezcla todo el año con meses y valida allYear', () => {
    expect(parseErrors({ ...minimal, season: { allYear: true, startMonth: 1, endMonth: 2 } })).toEqual([
      '"season" no puede combinar "allYear" con "startMonth" o "endMonth".',
    ])
    expect(parseErrors({ ...minimal, season: { allYear: 'si' } })).toEqual(['"season.allYear" debe ser true o false.'])
    expect(parseErrors({ ...minimal, season: { allYear: false } })).toEqual([
      '"season" necesita "allYear": true o "startMonth" y "endMonth".',
    ])
    expect(parseErrors({ ...minimal, season: { startMonth: 1, endMonth: 2, extra: 1 } })).toEqual(['Campo desconocido: "season.extra".'])
  })
})

describe('parsePlatilloInput: cita', () => {
  it('exige texto y autor', () => {
    expect(parseErrors({ ...minimal, quote: 'x' })).toEqual(['"quote" debe ser un objeto { "text", "author" }.'])
    expect(parseErrors({ ...minimal, quote: { text: ' ' } })).toEqual(['"quote.text" es obligatorio.', '"quote.author" es obligatorio.'])
    expect(parseErrors({ ...minimal, quote: { text: 'a', author: 'b', extra: 1 } })).toEqual(['Campo desconocido: "quote.extra".'])
  })

  it('la normaliza', () => {
    expect(parseOk({ ...minimal, quote: { text: ' Hola ', author: ' Ana ' } }).platillo.quote).toEqual({ text: 'Hola', author: 'Ana' })
  })
})

describe('parsePlatilloInput: SEO', () => {
  it('exige un objeto con textos y claves conocidas', () => {
    expect(parseErrors({ ...minimal, seo: 'x' })).toEqual(['"seo" debe ser un objeto.'])
    expect(parseErrors({ ...minimal, seo: { metaTitle: 3, ogImage: 'x' } })).toEqual([
      'Campo desconocido: "seo.ogImage".',
      '"seo.metaTitle" debe ser texto.',
    ])
  })

  it('rechaza seo.ogImageAlt sin imágenes en la galería', () => {
    expect(parseErrors({ ...minimal, seo: { ogImageAlt: 'x' } })).toEqual([
      '"seo.ogImageAlt" necesita al menos una imagen en "images": es el texto alternativo de la imagen para redes.',
    ])
  })

  it('conserva el SEO válido', () => {
    const { platillo } = parseOk({ ...minimal, images: [{ path: 'a.jpg', alt: 'x' }], seo: { metaTitle: 'T', ogImageAlt: 'Alt' } })
    expect(platillo.seo).toEqual({ metaTitle: 'T', ogImageAlt: 'Alt' })
  })
})

describe('parsePlatilloInput: errores juntos', () => {
  it('junta todos los errores en una sola pasada', () => {
    expect(
      parseErrors({
        foo: 1,
        slug: 'Mal Slug',
        images: [{ path: 'a.gif' }],
        keyIngredients: [{}],
        dishType: ['x'],
        servings: { min: 0 },
        season: { startMonth: 13, endMonth: 1 },
        quote: {},
      }),
    ).toEqual([
      'Campo desconocido: "foo".',
      'Falta "title".',
      '"slug" solo admite minúsculas, números y guiones (ej. mole-de-caderas).',
      'Falta "category" (nombre de la categoría).',
      '"images[0].path" debe ser .jpg, .jpeg, .png o .webp.',
      '"images[0]" necesita "alt" (texto alternativo) o "decorative": true.',
      '"keyIngredients[0].name" es obligatorio.',
      '"dishType" tiene valores desconocidos: x. Valores válidos: antojitos, caldos-sopas, platos-fuertes, bebidas, postres-dulces.',
      '"servings.min" debe ser un entero positivo.',
      '"season.startMonth" debe ser un entero de 1 a 12.',
      '"quote.text" es obligatorio.',
      '"quote.author" es obligatorio.',
    ])
  })
})

describe('parsePlatilloInput: advertencias', () => {
  const fiveIngredients = [
    { name: 'a' },
    { name: 'b' },
    { name: 'c' },
    { name: 'd', image: { path: 'd.jpg', alt: 'd' } },
    { name: 'e' },
  ]
  const gallery = [{ path: 'a.jpg', alt: 'x' }]

  it('un platillo completo no tiene advertencias', () => {
    expect(parseOk({ ...full, seo: { metaTitle: 'Mole' } }).warnings).toEqual([])
  })

  it('avisa cuando no hay imágenes en la galería', () => {
    expect(parseOk({ ...minimal, keyIngredients: fiveIngredients }).warnings).toEqual([
      'Sin imágenes: la galería del platillo quedará vacía.',
    ])
  })

  it('avisa cuando no hay cinco ingredientes clave', () => {
    expect(parseOk({ ...minimal, images: gallery }).warnings).toEqual([
      'Hay 0 ingredientes clave; la cuadrícula de la página espera 5 tarjetas.',
    ])
    expect(parseOk({ ...minimal, images: gallery, keyIngredients: [{ name: 'a' }] }).warnings).toEqual([
      'Hay 1 ingrediente clave; la cuadrícula de la página espera 5 tarjetas.',
    ])
    expect(parseOk({ ...minimal, images: gallery, keyIngredients: [...fiveIngredients, { name: 'f' }] }).warnings).toEqual([
      'Hay 6 ingredientes clave; la cuadrícula de la página espera 5 tarjetas.',
    ])
  })

  it('avisa cuando el ingrediente 4 no tiene imagen', () => {
    const ingredients = fiveIngredients.map((item, index) => (index === 3 ? { name: 'd' } : item))
    expect(parseOk({ ...minimal, images: gallery, keyIngredients: ingredients }).warnings).toEqual([
      'El ingrediente 4 ("d") no tiene imagen; la tarjeta 4 de la cuadrícula es de tipo imagen.',
    ])
  })

  it('avisa por los largos de SEO', () => {
    const { warnings } = parseOk({
      ...minimal,
      images: gallery,
      keyIngredients: fiveIngredients,
      seo: { metaTitle: 'x'.repeat(61), metaDescription: 'y'.repeat(126), ogImageAlt: 'z'.repeat(300) },
    })
    expect(warnings).toEqual([
      'seo.metaTitle tiene 61 caracteres; se recomiendan 60 como máximo.',
      'seo.metaDescription tiene 126 caracteres; se recomiendan 125 como máximo.',
    ])
  })

  it('no avisa por una metaDescription de 125 caracteres, el largo que muestran las vistas previas', () => {
    const { warnings } = parseOk({
      ...minimal,
      images: gallery,
      keyIngredients: fiveIngredients,
      seo: { metaTitle: 'x'.repeat(60), metaDescription: 'y'.repeat(125) },
    })
    expect(warnings).toEqual([])
  })

  it('avisa cuando la primera imagen es decorativa y no hay alt para redes', () => {
    const decorative = [{ path: 'a.jpg', decorative: true }]
    expect(parseOk({ ...minimal, images: decorative, keyIngredients: fiveIngredients }).warnings).toEqual([
      'La primera imagen es decorativa y no hay "seo.ogImageAlt": no se generará la imagen para redes.',
    ])
    expect(parseOk({ ...minimal, images: decorative, keyIngredients: fiveIngredients, seo: { ogImageAlt: 'Mole' } }).warnings).toEqual([])
  })
})

describe('listPlatilloImages', () => {
  it('lista galería, imagen de descripción e ingredientes, una vez cada ruta', () => {
    const { platillo } = parseOk(full)
    expect(listPlatilloImages(platillo)).toEqual(['a.jpg', 'b.png', 'c.webp', 'd.jpg'])
  })

  it('no repite una ruta usada en varios lugares', () => {
    const { platillo } = parseOk({
      ...minimal,
      images: [{ path: 'a.jpg', alt: 'x' }, { path: 'a.jpg', alt: 'y' }],
      descriptionImage: { path: 'a.jpg', alt: 'z' },
      keyIngredients: [{ name: 'n', image: { path: 'b.jpg', alt: 'w' } }, { name: 'm', image: { path: 'b.jpg', alt: 'v' } }],
    })
    expect(listPlatilloImages(platillo)).toEqual(['a.jpg', 'b.jpg'])
  })

  it('devuelve una lista vacía sin imágenes', () => {
    expect(listPlatilloImages(parseOk(minimal).platillo)).toEqual([])
  })
})

describe('buildPlatilloDocument', () => {
  const imageAssetIds = { 'a.jpg': 'image-a', 'b.png': 'image-b', 'c.webp': 'image-c', 'd.jpg': 'image-d' }
  const ref = (id: string) => ({ _type: 'reference', _ref: id })
  const block = (key: string, spanKey: string, text: string) => ({
    _type: 'block',
    _key: key,
    style: 'normal',
    markDefs: [],
    children: [{ _type: 'span', _key: spanKey, text, marks: [] }],
  })

  it('arma el borrador completo', () => {
    const { platillo } = parseOk(full)
    const doc = buildPlatilloDocument(platillo, { id: 'drafts.abc', makeKey: keys(), categoryId: 'cat-1', imageAssetIds })
    expect(doc).toEqual({
      _id: 'drafts.abc',
      _type: 'gastronomia',
      title: 'Mole de Caderas',
      slug: { _type: 'slug', current: 'mole-de-caderas' },
      category: ref('cat-1'),
      introduction: [block('k1', 'k2', 'Un guiso ancestral.')],
      description: [block('k3', 'k4', 'Se prepara en temporada.'), block('k5', 'k6', 'Se sirve con tortillas.')],
      images: [
        { _type: 'image', _key: 'k7', asset: ref('image-a'), alt: 'Plato de mole de caderas', isDecorative: false },
        { _type: 'image', _key: 'k8', asset: ref('image-b'), isDecorative: true },
      ],
      descriptionImage: { _type: 'image', asset: ref('image-c'), alt: 'Cocinera preparando el mole' },
      keyIngredients: [
        { _key: 'k9', name: 'Chile guajillo', description: 'Da el color.', icon: 'flame' },
        { _key: 'k10', name: 'Maíz', icon: 'grain' },
        { _key: 'k11', name: 'Hoja santa', icon: 'leaf' },
        { _key: 'k12', name: 'Caderas', image: { _type: 'image', asset: ref('image-d'), alt: 'Caderas de chivo' } },
        { _key: 'k13', name: 'Sal' },
      ],
      preparationSteps: [
        { _key: 'k14', title: 'Remojar', description: 'Remojá los chiles.', duration: 30 },
        { _key: 'k15', title: 'Servir', description: 'Servilo caliente.' },
      ],
      dishType: ['platos-fuertes', 'caldos-sopas'],
      priceRange: '$$',
      difficulty: 'medio',
      origin: 'Mixteca Poblana, Puebla',
      preparationTime: { min: 180, max: 240 },
      servings: { min: 4 },
      season: { allYear: false, startMonth: 10, endMonth: 11 },
      quote: { text: 'Sin mole no hay fiesta.', author: 'Doña Lupe' },
      seo: {
        metaTitle: 'Mole de Caderas',
        metaDescription: 'El guiso de la Mixteca.',
        ogImage: { _type: 'image', asset: ref('image-a'), alt: 'Mole servido' },
      },
    })
  })

  it('con lo mínimo solo escribe título, slug y categoría', () => {
    const { platillo } = parseOk(minimal)
    expect(buildPlatilloDocument(platillo, { id: 'drafts.x', makeKey: keys(), categoryId: 'cat-1', imageAssetIds: {} })).toEqual({
      _id: 'drafts.x',
      _type: 'gastronomia',
      title: 'Mole de Caderas',
      slug: { _type: 'slug', current: 'mole-de-caderas' },
      category: ref('cat-1'),
    })
  })

  it('escribe la temporada de todo el año', () => {
    const { platillo } = parseOk({ ...minimal, season: { allYear: true } })
    const doc = buildPlatilloDocument(platillo, { id: 'drafts.x', makeKey: keys(), categoryId: 'c', imageAssetIds: {} })
    expect(doc.season).toEqual({ allYear: true })
  })

  it('seo.ogImage usa la primera imagen y su alt cuando no hay ogImageAlt', () => {
    const { platillo } = parseOk({ ...minimal, images: [{ path: 'a.jpg', alt: 'Plato' }, { path: 'b.png', alt: 'Otro' }] })
    const doc = buildPlatilloDocument(platillo, { id: 'drafts.x', makeKey: keys(), categoryId: 'c', imageAssetIds })
    expect(doc.seo).toEqual({ ogImage: { _type: 'image', asset: ref('image-a'), alt: 'Plato' } })
  })

  it('una primera imagen decorativa sin alt y sin ogImageAlt no genera seo.ogImage', () => {
    const { platillo } = parseOk({ ...minimal, images: [{ path: 'a.jpg', decorative: true }], seo: { metaTitle: 'T' } })
    const doc = buildPlatilloDocument(platillo, { id: 'drafts.x', makeKey: keys(), categoryId: 'c', imageAssetIds })
    expect(doc.seo).toEqual({ metaTitle: 'T' })
  })

  it('sin imágenes y sin SEO no hay seo, y nunca hay cost', () => {
    const { platillo } = parseOk(minimal)
    const doc = buildPlatilloDocument(platillo, { id: 'drafts.x', makeKey: keys(), categoryId: 'c', imageAssetIds: {} })
    expect(doc.seo).toBeUndefined()
    expect('cost' in doc).toBe(false)
  })

  it('convierte el Markdown a Portable Text', () => {
    const { platillo } = parseOk({ ...minimal, description: '## Historia\n\n- **Maíz** criollo' })
    const doc = buildPlatilloDocument(platillo, { id: 'drafts.x', makeKey: keys(), categoryId: 'c', imageAssetIds: {} })
    expect(doc.description?.map((item) => item.style)).toEqual(['h2', 'normal'])
    expect(doc.description?.[1].listItem).toBe('bullet')
  })

  it('rechaza ids que no sean de borrador', () => {
    const { platillo } = parseOk(minimal)
    expect(() => buildPlatilloDocument(platillo, { id: 'abc', makeKey: keys(), categoryId: 'c', imageAssetIds: {} })).toThrow(
      'El id debe empezar con "drafts."',
    )
  })

  it('falla si falta el asset de una imagen', () => {
    const { platillo } = parseOk({ ...minimal, images: [{ path: 'a.jpg', alt: 'x' }] })
    expect(() => buildPlatilloDocument(platillo, { id: 'drafts.x', makeKey: keys(), categoryId: 'c', imageAssetIds: {} })).toThrow(
      'Falta el asset de la imagen "a.jpg".',
    )
  })
})

describe('findDuplicatePlatillos', () => {
  const existing = [
    { _id: 'a', title: 'Otro nombre', slug: 'mole-de-caderas' },
    { _id: 'b', title: 'MOLE  de cadérás', slug: 'otro-slug' },
    { _id: 'c', title: 'Tlayudas', slug: 'tlayudas' },
    { _id: 'd', title: null, slug: null },
  ]

  it('encuentra por slug y por título sin acentos ni mayúsculas', () => {
    const { platillo } = parseOk(minimal)
    expect(findDuplicatePlatillos(existing, platillo).map((item) => item._id)).toEqual(['a', 'b'])
  })

  it('no marca como duplicado lo que no coincide', () => {
    const { platillo } = parseOk({ title: 'Pozole', category: 'Caldos' })
    expect(findDuplicatePlatillos(existing, platillo)).toEqual([])
  })
})

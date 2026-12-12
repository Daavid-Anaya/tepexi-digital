import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { ConvertedImage } from './draft-image'
import { runPlatilloCli, type CliDeps } from './platillo-cli'
import type { PlatilloDocument } from './platillo-draft'

const USAGE = [
  'Uso:',
  '  node scripts/create-platillo.mts <platillo.json> [--dry-run]',
  '  node scripts/create-platillo.mts --list-categorias',
].join('\n')

const ENV = {
  NEXT_PUBLIC_SANITY_PROJECT_ID: 'proj',
  NEXT_PUBLIC_SANITY_DATASET: 'prod',
  SANITY_API_READ_TOKEN: 'read-token-123',
  SANITY_API_WRITE_TOKEN: 'write-token-456',
}

const JSON_FILE = path.resolve('/carga/platillo.json')
const file = (name: string) => path.resolve('/carga', name)

/** Contenido de cada archivo de imagen y lo que devuelve la conversión falsa (los bytes que se hashean y se suben). */
const contentOf = (name: string) => `bytes-${name}`
const convertedOf = (name: string) => `webp:${contentOf(name)}`
const sha1Of = (name: string) => createHash('sha1').update(convertedOf(name)).digest('hex')
/** Id del asset que devuelve la subida falsa para un archivo: `image-<nombre sin extensión>`. */
const assetOf = (name: string) => `image-${name.replace(/\.[^.]+$/, '')}`

const INGREDIENTS = [
  { name: 'Chile guajillo', icon: 'flame' },
  { name: 'Maíz', icon: 'grain' },
  { name: 'Hoja santa', icon: 'leaf' },
  // Misma ruta que la primera imagen de la galería: el archivo se sube una sola vez.
  { name: 'Caderas', image: { path: 'd.jpg', alt: 'Caderas de chivo' } },
  { name: 'Sal' },
]

const validPlatillo = {
  title: 'Mole de Caderas',
  category: 'Platos fuertes',
  introduction: 'Un guiso ancestral.',
  images: [
    { path: 'a.jpg', alt: 'Plato de mole de caderas' },
    { path: 'b.png', decorative: true },
  ],
  descriptionImage: { path: 'a.jpg', alt: 'Mole servido' },
  keyIngredients: INGREDIENTS,
  preparationSteps: [{ title: 'Remojar', description: 'Remojá los chiles.', durationMinutes: 30 }],
  dishType: ['platos-fuertes'],
}

const minimalPlatillo = { title: 'Tlayuda', category: 'Antojitos' }

interface Options {
  env?: Record<string, string | undefined>
  files?: Record<string, string>
  /** Archivos que no existen en el disco falso. */
  omit?: string[]
  categorias?: { _id: string; title: string }[]
  existing?: { _id: string; title: string | null; slug: string | null }[]
  fetchError?: Error
  /** Archivos cuyo contenido convertido ya estaba en Sanity (la búsqueda por SHA-1). */
  preexisting?: string[]
  draftExists?: boolean
  referencedBy?: Record<string, number>
  cleanupCheckError?: Error
  convertError?: Error
  readError?: Error
  /** La subida número N (desde 1) falla. */
  uploadFailsAt?: number
  createError?: Error
  deleteError?: Error
}

function setup(options: Options = {}) {
  const calls: string[] = []
  const fetches: { query: string; params: Record<string, unknown> | undefined }[] = []
  const factories = { read: [] as unknown[], write: [] as unknown[] }
  const uploads: { type: string; filename: string | undefined; body: string }[] = []
  const conversions: { bytes: string; filename: string }[] = []
  const created: PlatilloDocument[] = []
  const deleted: string[] = []
  const out: string[] = []
  const err: string[] = []
  const files = new Map(
    Object.entries({
      [JSON_FILE]: JSON.stringify(validPlatillo),
      [file('a.jpg')]: contentOf('a.jpg'),
      [file('b.png')]: contentOf('b.png'),
      [file('d.jpg')]: contentOf('d.jpg'),
      ...options.files,
    }),
  )
  for (const name of options.omit ?? []) files.delete(file(name))
  const categorias = options.categorias ?? [
    { _id: 'cat-1', title: 'Platos fuertes' },
    { _id: 'cat-2', title: 'Postres y Dulces' },
  ]
  const known = new Map((options.preexisting ?? []).map((name) => [sha1Of(name), assetOf(name)]))

  let keys = 0
  let uploadCount = 0
  const deps: CliDeps = {
    env: options.env ?? ENV,
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
    fileExists: (name) => files.has(name),
    readFile: (name) => files.get(name) ?? '',
    readBytes: (name) => {
      calls.push('readBytes')
      if (options.readError) throw options.readError
      return Buffer.from(files.get(name) ?? '')
    },
    convertImage: async (bytes, filename) => {
      conversions.push({ bytes: Buffer.from(bytes).toString(), filename })
      if (options.convertError) throw options.convertError
      const result: ConvertedImage = {
        bytes: Buffer.from(`webp:${Buffer.from(bytes).toString()}`),
        filename: filename.replace(/\.[^.]+$/, '.webp'),
        converted: true,
        reason: 'format',
        beforeBytes: bytes.length,
        afterBytes: bytes.length + 5,
      }
      return result
    },
    makeKey: () => `k${++keys}`,
    makeId: () => 'uuid-1',
    readClient: (config) => {
      factories.read.push(config)
      return {
        fetch: async (query: string, params?: Record<string, unknown>) => {
          calls.push('fetch')
          fetches.push({ query, params })
          if (options.fetchError) throw options.fetchError
          if (query.includes('sanity.imageAsset')) return (known.get(params?.sha1 as string) ?? null) as never
          if (query.includes('_id == $id')) {
            if (options.cleanupCheckError) throw options.cleanupCheckError
            return (options.draftExists ? params?.id : null) as never
          }
          if (query.includes('references($assetId)')) {
            if (options.cleanupCheckError) throw options.cleanupCheckError
            return (options.referencedBy?.[params?.assetId as string] ?? 0) as never
          }
          return (query.includes('"categoria"') ? categorias : options.existing ?? []) as never
        },
      }
    },
    writeClient: (config) => {
      factories.write.push(config)
      return {
        assets: {
          upload: async (type, body, uploadOptions) => {
            calls.push('upload')
            uploadCount += 1
            uploads.push({ type, filename: uploadOptions?.filename, body: body.toString() })
            if (options.uploadFailsAt === uploadCount) throw new Error('subida rota')
            return { _id: assetOf(uploadOptions?.filename ?? '') }
          },
        },
        create: async (doc) => {
          calls.push('create')
          created.push(doc)
          if (options.createError) throw options.createError
          return doc
        },
        delete: async (id) => {
          calls.push('delete')
          deleted.push(id)
          if (options.deleteError) throw options.deleteError
          return {}
        },
      }
    },
  }
  return { deps, calls, fetches, factories, uploads, conversions, created, deleted, out, err }
}

const withJson = (value: unknown) => ({ [JSON_FILE]: typeof value === 'string' ? value : JSON.stringify(value) })
const READ_FACTORY = { projectId: 'proj', dataset: 'prod', token: 'read-token-123', perspective: 'raw' }
const STUDIO_LINK = 'Revisalo y publicalo en: https://tepexidigital.com.mx/studio/intent/edit/id=uuid-1;type=gastronomia'

describe('uso incorrecto', () => {
  it('sin argumentos muestra el uso y sale con 2 sin crear clientes', async () => {
    const t = setup()
    expect(await runPlatilloCli([], t.deps)).toBe(2)
    expect(t.err).toEqual([USAGE])
    expect(t.out).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('rechaza opciones desconocidas y más de un archivo', async () => {
    for (const args of [['--otra'], ['a.json', 'b.json'], ['--list-categorias', '--dry-run'], ['--dry-run'], ['--list-lugares']]) {
      const t = setup()
      expect(await runPlatilloCli(args, t.deps), args.join(' ')).toBe(2)
      expect(t.err).toEqual([USAGE])
      expect(t.out).toEqual([])
      expect(t.factories).toEqual({ read: [], write: [] })
    }
  })
})

describe('--list-categorias', () => {
  it('lista las categorías con el token de lectura, sin crear el cliente de escritura', async () => {
    const t = setup({ env: { ...ENV, SANITY_API_WRITE_TOKEN: undefined } })
    expect(await runPlatilloCli(['--list-categorias'], t.deps)).toBe(0)
    expect(t.out).toEqual(['- Platos fuertes\n- Postres y Dulces'])
    expect(t.err).toEqual([])
    expect(t.factories.read).toEqual([READ_FACTORY])
    expect(t.factories.write).toEqual([])
  })

  it('pide solo las publicadas de gastronomía, con nombre y ordenadas por nombre', async () => {
    const t = setup()
    await runPlatilloCli(['--list-categorias'], t.deps)
    expect(t.fetches).toHaveLength(1)
    const query = t.fetches[0].query
    expect(query).toContain('_type == "categoria"')
    expect(query).toContain('type == "gastronomia"')
    expect(query).toContain('!(_id in path("drafts.**"))')
    expect(query).toContain('!(_id in path("versions.**"))')
    expect(query).toContain('defined(name)')
    expect(query).toContain('order(name asc)')
    expect(query).toContain('"title": name')
  })

  it('avisa cuando no hay categorías', async () => {
    const t = setup({ categorias: [] })
    expect(await runPlatilloCli(['--list-categorias'], t.deps)).toBe(0)
    expect(t.out).toEqual(['(no hay categorías de gastronomía publicadas)'])
    expect(t.err).toEqual([])
  })

  it('sin las variables de lectura sale con 2 y las nombra, sin crear clientes', async () => {
    const t = setup({ env: { NEXT_PUBLIC_SANITY_PROJECT_ID: 'proj' } })
    expect(await runPlatilloCli(['--list-categorias'], t.deps)).toBe(2)
    expect(t.err).toEqual(['Faltan variables en .env.local: NEXT_PUBLIC_SANITY_DATASET, SANITY_API_READ_TOKEN.'])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('un error de Sanity sale con 2', async () => {
    const t = setup({ fetchError: new Error('Unauthorized') })
    expect(await runPlatilloCli(['--list-categorias'], t.deps)).toBe(2)
    expect(t.err).toEqual(['Error de Sanity: Unauthorized'])
    expect(t.out).toEqual([])
  })
})

describe('variables de entorno', () => {
  it('no exige el token de escritura en --dry-run', async () => {
    const t = setup({ env: { ...ENV, SANITY_API_WRITE_TOKEN: undefined } })
    expect(await runPlatilloCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(t.factories.write).toEqual([])
  })

  it('una creación real sin ninguna variable las nombra todas juntas, antes de leer o escribir nada', async () => {
    const t = setup({ env: {} })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.err).toEqual([
      'Faltan variables en .env.local: NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET, SANITY_API_READ_TOKEN, SANITY_API_WRITE_TOKEN.',
    ])
    expect(t.calls).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('una creación real con solo el token de escritura faltante lo nombra a él', async () => {
    const t = setup({ env: { ...ENV, SANITY_API_WRITE_TOKEN: undefined } })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.err).toEqual(['Faltan variables en .env.local: SANITY_API_WRITE_TOKEN.'])
    expect(t.calls).toEqual([])
  })

  it('un platillo inválido se rechaza antes de pedir credenciales', async () => {
    const t = setup({ env: {}, files: withJson({ title: 'Sin categoría' }) })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual(['El platillo no pasa la validación:\n  - Falta "category" (nombre de la categoría).'])
  })
})

describe('entrada inválida → 1, archivos → 1/2', () => {
  it('lista todos los errores de validación y sale con 1 sin tocar Sanity', async () => {
    const t = setup({ files: withJson({ title: '', category: 5, dishType: ['x'], extra: 1 }) })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toHaveLength(1)
    expect(t.err[0].startsWith('El platillo no pasa la validación:\n  - ')).toBe(true)
    for (const fragment of ['extra', 'Falta "title".', '"category" debe ser el nombre de la categoría (texto).', '"dishType" tiene valores desconocidos: x']) {
      expect(t.err[0]).toContain(fragment)
    }
    expect(t.out).toEqual([])
    expect(t.calls).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('un JSON mal formado sale con 1', async () => {
    const t = setup({ files: withJson('{ no es json') })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual([`${JSON_FILE} no es un JSON válido.`])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('un archivo que no existe sale con 2', async () => {
    const t = setup()
    const missing = path.resolve('/carga/otro.json')
    expect(await runPlatilloCli([missing], t.deps)).toBe(2)
    expect(t.err).toEqual([`No existe el archivo ${missing}.`])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('una imagen que no existe (relativa al JSON) sale con 1 sin leer nada ni tocar Sanity', async () => {
    const t = setup({ omit: ['b.png'] })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual(['No existe la imagen b.png.'])
    expect(t.out).toEqual([])
    expect(t.calls).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('si falla la lectura o la conversión de una imagen sale con 1 sin llamar a Sanity', async () => {
    const read = setup({ readError: new Error('EACCES') })
    expect(await runPlatilloCli([JSON_FILE], read.deps)).toBe(1)
    expect(read.err).toEqual([`No se pudo leer la imagen ${file('a.jpg')}: EACCES`])
    expect(read.fetches).toEqual([])

    const convert = setup({ convertError: new Error('formato roto') })
    expect(await runPlatilloCli([JSON_FILE], convert.deps)).toBe(1)
    expect(convert.err).toEqual(['No se pudo convertir la imagen a WebP: formato roto'])
    expect(convert.fetches).toEqual([])
    expect(convert.factories.write).toEqual([])
  })
})

describe('categoría y duplicados → 1', () => {
  it('una categoría que no existe lista las disponibles y sale con 1 sin escribir', async () => {
    const t = setup({ files: withJson({ ...minimalPlatillo, category: 'Antojitos' }) })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      '"Antojitos" no es una categoría de gastronomía publicada. Categorías disponibles:',
      '  - Platos fuertes',
      '  - Postres y Dulces',
      'Usá el nombre exacto en "category"; si falta, creala antes en el Studio.',
    ].join('\n')])
    expect(t.out).toEqual([])
    expect(t.factories.write).toEqual([])
    expect(t.calls).toEqual(['fetch'])
  })

  it('sin categorías publicadas lo dice en la lista de disponibles', async () => {
    const t = setup({ categorias: [], files: withJson(minimalPlatillo) })
    expect(await runPlatilloCli([JSON_FILE, '--dry-run'], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      '"Antojitos" no es una categoría de gastronomía publicada. Categorías disponibles:',
      '  (no hay categorías de gastronomía publicadas)',
      'Usá el nombre exacto en "category"; si falta, creala antes en el Studio.',
    ].join('\n')])
  })

  it('una categoría ambigua sale con 1 y lista los candidatos', async () => {
    const t = setup({
      files: withJson({ ...minimalPlatillo, category: 'platos' }),
      categorias: [{ _id: 'c1', title: 'Platos fuertes' }, { _id: 'c2', title: 'Platos típicos' }],
    })
    expect(await runPlatilloCli([JSON_FILE, '--dry-run'], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      '"platos" coincide con más de una categoría de gastronomía o solo en parte:',
      '  - Platos fuertes',
      '  - Platos típicos',
      'Usá el nombre exacto en "category".',
    ].join('\n')])
    expect(t.out).toEqual([])
  })

  it('la categoría se encuentra sin importar acentos ni mayúsculas', async () => {
    const t = setup({
      files: withJson({ ...minimalPlatillo, category: 'POSTRES  y dúlces' }),
      categorias: [{ _id: 'c9', title: 'Postres y Dulces' }],
    })
    expect(await runPlatilloCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(JSON.parse(t.out[1]).category).toEqual({ _type: 'reference', _ref: 'c9' })
  })

  it('un platillo duplicado (por título) sale con 1 sin subir ni crear nada', async () => {
    const t = setup({ existing: [{ _id: 'drafts.x', title: 'mole de CADERAS', slug: 'otro' }] })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      'Ya existe un platillo que parece el mismo:',
      '  - mole de CADERAS (drafts.x, slug: otro)',
      'Si es otro platillo, cambiá el título o indicá un "slug" distinto.',
    ].join('\n')])
    expect(t.out).toEqual([])
    expect(t.factories.write).toEqual([])
    expect(t.calls).not.toContain('upload')
    expect(t.calls).not.toContain('create')
  })

  it('un platillo duplicado (por slug) lo detecta aunque el título sea otro', async () => {
    const t = setup({ existing: [{ _id: 'y', title: null, slug: 'mole-de-caderas' }] })
    expect(await runPlatilloCli([JSON_FILE, '--dry-run'], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      'Ya existe un platillo que parece el mismo:',
      '  - (sin título) (y, slug: mole-de-caderas)',
      'Si es otro platillo, cambiá el título o indicá un "slug" distinto.',
    ].join('\n')])
  })

  it('consulta los platillos existentes (borradores incluidos) con el cliente de lectura en perspectiva raw', async () => {
    const t = setup()
    await runPlatilloCli([JSON_FILE, '--dry-run'], t.deps)
    expect(t.factories.read).toEqual([READ_FACTORY])
    expect(t.fetches.map((f) => f.query)).toEqual([
      '*[_type == "categoria" && type == "gastronomia" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && defined(name)] | order(name asc) { _id, "title": name }',
      '*[_type == "gastronomia"] { _id, title, "slug": slug.current }',
    ])
  })
})

describe('--dry-run', () => {
  it('valida y muestra el borrador con marcadores en lugar de ids de imagen, sin subir ni crear nada', async () => {
    const t = setup()
    expect(await runPlatilloCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(t.calls).toEqual(['readBytes', 'readBytes', 'readBytes', 'fetch', 'fetch'])
    expect(t.factories.write).toEqual([])
    expect(t.uploads).toEqual([])
    expect(t.created).toEqual([])
    expect(t.deleted).toEqual([])
    expect(t.err).toEqual([])
    expect(t.out).toHaveLength(5)
    expect(t.out[0]).toBe('Prueba en seco: el platillo es válido y no se escribió nada.')
    const preview = JSON.parse(t.out[1])
    const placeholder = { _type: 'reference', _ref: '(se sube al confirmar)' }
    expect(preview).toMatchObject({
      _id: 'drafts.uuid-1',
      _type: 'gastronomia',
      title: 'Mole de Caderas',
      slug: { _type: 'slug', current: 'mole-de-caderas' },
      category: { _type: 'reference', _ref: 'cat-1' },
      dishType: ['platos-fuertes'],
    })
    expect(preview.images.map((image: { asset: unknown }) => image.asset)).toEqual([placeholder, placeholder])
    expect(preview.descriptionImage.asset).toEqual(placeholder)
    expect(preview.keyIngredients[3].image.asset).toEqual(placeholder)
    expect(preview.seo.ogImage.asset).toEqual(placeholder)
    expect(t.out.slice(2)).toEqual([
      'Imagen: 11 B → 16 B (WebP 80 %) — a.jpg',
      'Imagen: 11 B → 16 B (WebP 80 %) — b.png',
      'Imagen: 11 B → 16 B (WebP 80 %) — d.jpg',
    ])
  })

  it('muestra los avisos por stderr con el prefijo "Aviso:" y no los mezcla con la salida', async () => {
    const t = setup({ files: withJson(minimalPlatillo), categorias: [{ _id: 'c1', title: 'Antojitos' }] })
    expect(await runPlatilloCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(t.err).toEqual([
      'Aviso: Sin imágenes: la galería del platillo quedará vacía.',
      'Aviso: Hay 0 ingredientes clave; la cuadrícula de la página espera 5 tarjetas.',
    ])
    expect(t.out).toHaveLength(2)
    expect(t.calls).toEqual(['fetch', 'fetch'])
  })
})

describe('creación real', () => {
  it('sube cada archivo una sola vez y después crea el borrador drafts.<uuid> con las referencias correctas', async () => {
    const t = setup()
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(0)
    // a.jpg se usa en la galería y como imagen de descripción: se lee, convierte y sube una sola vez.
    expect(t.calls).toEqual([
      'readBytes', 'readBytes', 'readBytes',
      'fetch', 'fetch',
      'fetch', 'fetch', 'fetch',
      'upload', 'upload', 'upload',
      'create',
    ])
    expect(t.conversions).toEqual([
      { bytes: contentOf('a.jpg'), filename: 'a.jpg' },
      { bytes: contentOf('b.png'), filename: 'b.png' },
      { bytes: contentOf('d.jpg'), filename: 'd.jpg' },
    ])
    expect(t.factories.write).toEqual([{ projectId: 'proj', dataset: 'prod', token: 'write-token-456' }])
    expect(t.uploads).toEqual([
      { type: 'image', filename: 'a.webp', body: convertedOf('a.jpg') },
      { type: 'image', filename: 'b.webp', body: convertedOf('b.png') },
      { type: 'image', filename: 'd.webp', body: convertedOf('d.jpg') },
    ])
    expect(t.fetches.filter((f) => f.query.includes('sanity.imageAsset')).map((f) => f.params)).toEqual([
      { sha1: sha1Of('a.jpg') },
      { sha1: sha1Of('b.png') },
      { sha1: sha1Of('d.jpg') },
    ])

    expect(t.created).toHaveLength(1)
    const doc = t.created[0]
    expect(doc._id).toBe('drafts.uuid-1')
    expect(doc._type).toBe('gastronomia')
    expect(doc.category).toEqual({ _type: 'reference', _ref: 'cat-1' })
    expect(doc.images?.map((image) => image.asset)).toEqual([
      { _type: 'reference', _ref: 'image-a' },
      { _type: 'reference', _ref: 'image-b' },
    ])
    expect(doc.descriptionImage?.asset).toEqual({ _type: 'reference', _ref: 'image-a' })
    expect(doc.keyIngredients?.[3].image?.asset).toEqual({ _type: 'reference', _ref: 'image-d' })
    expect(doc.seo?.ogImage?.asset).toEqual({ _type: 'reference', _ref: 'image-a' })

    expect(t.err).toEqual([])
    expect(t.out).toEqual(['Borrador creado: Mole de Caderas (drafts.uuid-1)', STUDIO_LINK])
    expect(t.deleted).toEqual([])
  })

  it('usa NEXT_PUBLIC_SITE_URL en el enlace al Studio cuando existe', async () => {
    const t = setup({ env: { ...ENV, NEXT_PUBLIC_SITE_URL: 'https://ejemplo.mx' } })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.out[1]).toBe('Revisalo y publicalo en: https://ejemplo.mx/studio/intent/edit/id=uuid-1;type=gastronomia')
  })

  it('sin imágenes no lee, busca ni sube nada y también muestra los avisos', async () => {
    const t = setup({ files: withJson(minimalPlatillo), categorias: [{ _id: 'c1', title: 'Antojitos' }] })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.calls).toEqual(['fetch', 'fetch', 'create'])
    expect(t.uploads).toEqual([])
    expect(t.err).toEqual([
      'Aviso: Sin imágenes: la galería del platillo quedará vacía.',
      'Aviso: Hay 0 ingredientes clave; la cuadrícula de la página espera 5 tarjetas.',
    ])
    expect(t.out).toEqual(['Borrador creado: Tlayuda (drafts.uuid-1)', STUDIO_LINK])
  })

  it('un error de lectura de Sanity sale con 2 sin escribir', async () => {
    const t = setup({ fetchError: new Error('Unauthorized') })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.err).toEqual(['Error de Sanity: Unauthorized'])
    expect(t.uploads).toEqual([])
    expect(t.created).toEqual([])
  })
})

describe('fallos al escribir', () => {
  it('si crear falla con imágenes nuevas, borra cada una (tras comprobar el borrador y las referencias) y sale con 2', async () => {
    const t = setup({ createError: new Error('boom') })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.calls.slice(11)).toEqual(['create', 'fetch', 'fetch', 'delete', 'fetch', 'delete', 'fetch', 'delete'])
    expect(t.deleted).toEqual(['image-a', 'image-b', 'image-d'])
    expect(t.err).toEqual([
      'La imagen subida (image-a) se borró.',
      'La imagen subida (image-b) se borró.',
      'La imagen subida (image-d) se borró.',
      'Error de Sanity: boom',
    ])
    expect(t.out).toEqual([])
  })

  it('nunca borra una imagen que Sanity ya tenía ni una que usa otro documento', async () => {
    const t = setup({ createError: new Error('boom'), preexisting: ['a.jpg'], referencedBy: { 'image-b': 2 } })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.deleted).toEqual(['image-d'])
    expect(t.err).toEqual([
      'La imagen (image-a) ya existía en Sanity; no se borró.',
      'La imagen (image-b) la usa otro documento; no se borró.',
      'La imagen subida (image-d) se borró.',
      'Error de Sanity: boom',
    ])
  })

  it('si el borrador sí se creó, no borra nada, avisa con el enlace y sale con 0', async () => {
    const t = setup({ createError: new Error('timeout'), draftExists: true })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.deleted).toEqual([])
    expect(t.fetches.at(-1)).toEqual({ query: '*[_id == $id][0]._id', params: { id: 'drafts.uuid-1' } })
    expect(t.err).toEqual(['La creación devolvió un error, pero el borrador sí se creó.'])
    expect(t.out).toEqual([STUDIO_LINK])
  })

  it('si falla la segunda subida, limpia la primera y no crea el documento', async () => {
    const t = setup({ uploadFailsAt: 2 })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.created).toEqual([])
    expect(t.uploads.map((upload) => upload.filename)).toEqual(['a.webp', 'b.webp'])
    expect(t.deleted).toEqual(['image-a'])
    expect(t.err).toEqual(['La imagen subida (image-a) se borró.', 'Error de Sanity: subida rota'])
  })

  it('si el borrado falla, dice que la imagen quedó sin usar en Sanity', async () => {
    const t = setup({ files: withJson({ ...validPlatillo, images: [validPlatillo.images[0]], descriptionImage: undefined, keyIngredients: [] }), createError: new Error('boom'), deleteError: new Error('sin permiso') })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.err).toContain('No se pudo borrar la imagen subida (image-a); quedó sin usar en Sanity.')
    expect(t.err.at(-1)).toBe('Error de Sanity: boom')
  })

  it('si no se puede comprobar el borrador o las referencias, no borra nada', async () => {
    const t = setup({ createError: new Error('boom'), cleanupCheckError: new Error('red caída') })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.deleted).toEqual([])
    expect(t.err).toEqual([
      'No se pudo comprobar si la imagen subida (image-a) está en uso; no se borró.',
      'No se pudo comprobar si la imagen subida (image-b) está en uso; no se borró.',
      'No se pudo comprobar si la imagen subida (image-d) está en uso; no se borró.',
      'Error de Sanity: boom',
    ])
  })

  it('si crear falla y no había imágenes, no busca ni borra nada', async () => {
    const t = setup({ files: withJson(minimalPlatillo), categorias: [{ _id: 'c1', title: 'Antojitos' }], createError: new Error('boom') })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.calls).toEqual(['fetch', 'fetch', 'create'])
    expect(t.err.at(-1)).toBe('Error de Sanity: boom')
  })
})

describe('tokens', () => {
  it('nunca imprime un token, ni siquiera dentro de un error de Sanity', async () => {
    const t = setup({ createError: new Error('Bearer write-token-456 rechazado; lectura read-token-123') })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(2)
    const all = [...t.out, ...t.err].join('\n')
    expect(all).not.toContain('write-token-456')
    expect(all).not.toContain('read-token-123')
    expect(t.err.at(-1)).toBe('Error de Sanity: Bearer [oculto] rechazado; lectura [oculto]')
  })
})

describe('script real', () => {
  it('node scripts/create-platillo.mts sin argumentos resuelve los imports y sale con 2', () => {
    const script = fileURLToPath(new URL('../../scripts/create-platillo.mts', import.meta.url))
    const result = spawnSync(process.execPath, [script], { encoding: 'utf-8', timeout: 30_000 })
    expect(result.stderr).toBe(`${USAGE}\n`)
    expect(result.stdout).toBe('')
    expect(result.status).toBe(2)
  }, 30_000)
})

describe('imágenes repetidas con otra ruta', () => {
  it('una misma imagen escrita como "./a.jpg" y "a.jpg" se lee y se sube una sola vez', async () => {
    const t = setup({ files: withJson({ ...validPlatillo, descriptionImage: { path: './a.jpg', alt: 'Mole servido' } }) })
    expect(await runPlatilloCli([JSON_FILE], t.deps)).toBe(0)
    const filenames = t.uploads.map((upload) => upload.filename)
    expect(filenames).toEqual([...new Set(filenames)])
    const doc = t.created[0] as { descriptionImage?: { asset: unknown }; images?: { asset: unknown }[] }
    expect(doc.descriptionImage?.asset).toEqual(doc.images?.[0]?.asset)
  })

  it('en --dry-run lista el archivo una sola vez con la primera ruta que lo nombra', async () => {
    const t = setup({ files: withJson({ ...validPlatillo, descriptionImage: { path: './a.jpg', alt: 'Mole servido' } }) })
    expect(await runPlatilloCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(t.out.slice(2)).toEqual([
      'Imagen: 11 B → 16 B (WebP 80 %) — a.jpg',
      'Imagen: 11 B → 16 B (WebP 80 %) — b.png',
      'Imagen: 11 B → 16 B (WebP 80 %) — d.jpg',
    ])
  })
})

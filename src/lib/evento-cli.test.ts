import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runEventoCli, type CliDeps } from './evento-cli'
import sharp from 'sharp'
import { convertToWebp, type ConvertedImage } from './draft-image'

const USAGE = [
  'Uso:',
  '  node scripts/create-evento.mts <evento.json> [--dry-run]',
  '  node scripts/create-evento.mts --list-lugares',
].join('\n')

const ENV = {
  NEXT_PUBLIC_SANITY_PROJECT_ID: 'proj',
  NEXT_PUBLIC_SANITY_DATASET: 'prod',
  SANITY_API_READ_TOKEN: 'read-token-123',
  SANITY_API_WRITE_TOKEN: 'write-token-456',
}

/** Lo que devuelve la conversión falsa: los bytes que se hashean y se suben. */
const CONVERTED = 'webp-bytes'
const JSON_FILE = path.resolve('/carga/evento.json')
const FLYER = path.resolve('/carga/flyer.jpg')

const validEvento = {
  title: 'Noche de Tecuanes',
  description: 'Danza tradicional.',
  image: { path: 'flyer.jpg', alt: 'Bailarines con máscaras de tecuán' },
  date: '2026-12-20T18:00',
  endDate: '2026-12-20T21:30',
  location: { lugar: 'Plaza Principal' },
}

interface Options {
  env?: Record<string, string | undefined>
  files?: Record<string, string>
  lugares?: { _id: string; title: string }[]
  existing?: { _id: string; title: string | null; slug: string | null; date: string | null }[]
  fetchError?: Error
  /** Id de una imagen que ya estaba en Sanity con el mismo contenido (la búsqueda por SHA-1). */
  existingAssetId?: string
  /** Si el borrador `drafts.uuid-1` existe cuando se comprueba después de un fallo al crear. */
  draftExists?: boolean
  /** Cuántos documentos referencian la imagen. */
  referencedBy?: number
  /** Fallo solo al comprobar la limpieza (borrador o referencias), no en las lecturas previas. */
  cleanupCheckError?: Error
  /** Tamaños que informa la conversión falsa (antes, después); por defecto, los reales de los bytes. */
  imageSizes?: [number, number]
  /** Si la conversión falsa deja la imagen tal cual (un .webp). */
  alreadyWebp?: boolean
  /** Si la conversión falsa vuelve a codificar un .webp con metadatos (S33). */
  reencodedWebp?: boolean
  convertError?: Error
  /** Fallo al leer el archivo de imagen (S33). */
  readError?: Error
  uploadError?: Error
  createError?: Error
  deleteError?: Error
}

function setup(options: Options = {}) {
  const calls: string[] = []
  const queries: string[] = []
  const fetches: { query: string; params: Record<string, unknown> | undefined }[] = []
  const factories = { read: [] as unknown[], write: [] as unknown[] }
  const uploads: { type: string; filename: string | undefined; body: string }[] = []
  const conversions: { bytes: string; filename: string }[] = []
  const created: Record<string, unknown>[] = []
  const deleted: string[] = []
  const out: string[] = []
  const err: string[] = []
  const files = new Map(Object.entries({ [JSON_FILE]: JSON.stringify(validEvento), [FLYER]: 'bytes', ...options.files }))
  const lugares = options.lugares ?? [{ _id: 'lugar-1', title: 'Plaza Principal' }, { _id: 'lugar-2', title: 'Casa de Cultura' }]

  let keys = 0
  const deps: CliDeps = {
    env: options.env ?? ENV,
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
    fileExists: (file) => files.has(file),
    readFile: (file) => files.get(file) ?? '',
    readBytes: (file) => {
      calls.push('readBytes')
      if (options.readError) throw options.readError
      return Buffer.from(files.get(file) ?? '')
    },
    convertImage: async (bytes, filename) => {
      conversions.push({ bytes: Buffer.from(bytes).toString(), filename })
      if (options.convertError) throw options.convertError
      const result: ConvertedImage = options.alreadyWebp
        ? { bytes: Buffer.from(bytes), filename, converted: false, reason: 'unchanged', beforeBytes: bytes.length, afterBytes: bytes.length }
        : {
            bytes: Buffer.from(CONVERTED),
            filename: filename.replace(/\.[^.]+$/, '.webp'),
            converted: true,
            reason: options.reencodedWebp ? 'metadata' : 'format',
            beforeBytes: options.imageSizes?.[0] ?? bytes.length,
            afterBytes: options.imageSizes?.[1] ?? CONVERTED.length,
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
          queries.push(query)
          fetches.push({ query, params })
          if (options.fetchError) throw options.fetchError
          if (query.includes('sanity.imageAsset')) return (options.existingAssetId ?? null) as never
          if (query.includes('_id == $id')) {
            if (options.cleanupCheckError) throw options.cleanupCheckError
            return (options.draftExists ? params?.id : null) as never
          }
          if (query.includes('references($assetId)')) {
            if (options.cleanupCheckError) throw options.cleanupCheckError
            return (options.referencedBy ?? 0) as never
          }
          return (query.includes('"lugar"') ? lugares : options.existing ?? []) as never
        },
      }
    },
    writeClient: (config) => {
      factories.write.push(config)
      return {
        assets: {
          upload: async (type, body, uploadOptions) => {
            calls.push('upload')
            uploads.push({ type, filename: uploadOptions?.filename, body: body.toString() })
            if (options.uploadError) throw options.uploadError
            return { _id: 'image-abc-1x1-jpg' }
          },
        },
        create: async (doc) => {
          calls.push('create')
          created.push(doc as unknown as Record<string, unknown>)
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
  return { deps, calls, queries, fetches, factories, uploads, conversions, created, deleted, out, err }
}

describe('uso incorrecto', () => {
  it('sin argumentos muestra el uso y sale con 2 sin crear clientes', async () => {
    const t = setup()
    expect(await runEventoCli([], t.deps)).toBe(2)
    expect(t.err).toEqual([USAGE])
    expect(t.out).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('rechaza opciones desconocidas y más de un archivo', async () => {
    for (const args of [['--otra'], ['a.json', 'b.json'], ['--list-lugares', '--dry-run'], ['--dry-run']]) {
      const t = setup()
      expect(await runEventoCli(args, t.deps), args.join(' ')).toBe(2)
      expect(t.err).toEqual([USAGE])
      expect(t.out).toEqual([])
      expect(t.factories).toEqual({ read: [], write: [] })
    }
  })
})

describe('--list-lugares (S15, S17)', () => {
  it('lista los lugares con el token de lectura, sin crear el cliente de escritura', async () => {
    const t = setup({ env: { ...ENV, SANITY_API_WRITE_TOKEN: undefined } })
    expect(await runEventoCli(['--list-lugares'], t.deps)).toBe(0)
    expect(t.out).toEqual(['- Plaza Principal\n- Casa de Cultura'])
    expect(t.err).toEqual([])
    expect(t.factories.read).toEqual([{ projectId: 'proj', dataset: 'prod', token: 'read-token-123', perspective: 'raw' }])
    expect(t.factories.write).toEqual([])
  })

  it('excluye borradores y versiones de los lugares', async () => {
    const t = setup()
    await runEventoCli(['--list-lugares'], t.deps)
    expect(t.queries).toHaveLength(1)
    expect(t.queries[0]).toContain('_type == "lugar"')
    expect(t.queries[0]).toContain('!(_id in path("drafts.**"))')
    expect(t.queries[0]).toContain('!(_id in path("versions.**"))')
  })

  it('avisa cuando no hay lugares', async () => {
    const t = setup({ lugares: [] })
    expect(await runEventoCli(['--list-lugares'], t.deps)).toBe(0)
    expect(t.out).toEqual(['(no hay lugares publicados)'])
  })
})

describe('variables de entorno (S17)', () => {
  it('lista solo lo que necesita --list-lugares', async () => {
    const t = setup({ env: { NEXT_PUBLIC_SANITY_DATASET: 'prod' } })
    expect(await runEventoCli(['--list-lugares'], t.deps)).toBe(2)
    expect(t.err).toEqual(['Faltan variables en .env.local: NEXT_PUBLIC_SANITY_PROJECT_ID, SANITY_API_READ_TOKEN.'])
    expect(t.out).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('no exige el token de escritura en --dry-run', async () => {
    const t = setup({ env: { ...ENV, SANITY_API_READ_TOKEN: undefined, SANITY_API_WRITE_TOKEN: undefined } })
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(2)
    expect(t.err).toEqual(['Faltan variables en .env.local: SANITY_API_READ_TOKEN.'])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('en una creación real exige también el token de escritura, antes de leer o escribir nada', async () => {
    const t = setup({ env: { ...ENV, SANITY_API_READ_TOKEN: '', SANITY_API_WRITE_TOKEN: '' } })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.err).toEqual(['Faltan variables en .env.local: SANITY_API_READ_TOKEN, SANITY_API_WRITE_TOKEN.'])
    expect(t.factories).toEqual({ read: [], write: [] })
    expect(t.calls).toEqual([])
  })

  it('una creación real con solo el token de escritura faltante lo nombra a él', async () => {
    const t = setup({ env: { ...ENV, SANITY_API_WRITE_TOKEN: undefined } })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.err).toEqual(['Faltan variables en .env.local: SANITY_API_WRITE_TOKEN.'])
    expect(t.calls).toEqual([])
  })

  it('un evento inválido se rechaza antes de pedir credenciales', async () => {
    const t = setup({ env: {}, files: { [JSON_FILE]: JSON.stringify({ title: 'Sin fecha' }) } })
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(1)
    expect(t.factories).toEqual({ read: [], write: [] })
  })
})

describe('evento inválido → 1, archivos → 1/2', () => {
  it('lista los errores de validación y sale con 1 sin tocar Sanity', async () => {
    const t = setup({ files: { [JSON_FILE]: JSON.stringify({ image: { path: 'flyer.jpg' }, date: 'mañana' }) } })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      'El evento no pasa la validación:',
      '  - Falta "title".',
      '  - La imagen necesita "alt" (texto alternativo).',
      '  - "date" debe ser una fecha y hora como 2026-12-20T18:00.',
    ].join('\n')])
    expect(t.out).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
    expect(t.calls).toEqual([])
  })

  it('un JSON mal formado sale con 1', async () => {
    const t = setup({ files: { [JSON_FILE]: '{no es json' } })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual([`${JSON_FILE} no es un JSON válido.`])
    expect(t.calls).toEqual([])
  })

  it('un archivo que no existe sale con 2', async () => {
    const t = setup()
    const missing = path.resolve('/carga/otro.json')
    expect(await runEventoCli([missing], t.deps)).toBe(2)
    expect(t.err).toEqual([`No existe el archivo ${missing}.`])
    expect(t.calls).toEqual([])
  })

  it('una imagen que no existe (relativa al JSON) sale con 1', async () => {
    const t = setup()
    t.deps.fileExists = (file) => file === JSON_FILE
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual(['No existe la imagen flyer.jpg.'])
    expect(t.factories).toEqual({ read: [], write: [] })
  })
})

describe('--dry-run (S6)', () => {
  it('valida y muestra el borrador sin subir ni crear nada', async () => {
    const t = setup()
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch'])
    expect(t.factories.write).toEqual([])
    expect(t.factories.read).toEqual([{ projectId: 'proj', dataset: 'prod', token: 'read-token-123', perspective: 'raw' }])
    expect(t.uploads).toEqual([])
    expect(t.created).toEqual([])
    expect(t.deleted).toEqual([])
    expect(t.err).toEqual([])
    expect(t.out).toHaveLength(3)
    expect(t.out[0]).toBe('Prueba en seco: el evento es válido y no se escribió nada.')
    expect(JSON.parse(t.out[1])).toMatchObject({
      _id: 'drafts.uuid-1',
      _type: 'evento',
      title: 'Noche de Tecuanes',
      location: { _type: 'reference', _ref: 'lugar-1' },
      image: { asset: { _ref: '(se sube al confirmar)' }, alt: 'Bailarines con máscaras de tecuán' },
    })
  })

  it('un lugar fuera del directorio queda como texto y avisa por stderr', async () => {
    const t = setup({ files: { [JSON_FILE]: JSON.stringify({ ...validEvento, location: { lugar: 'Mercado municipal' } }) } })
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(t.err).toEqual(['Aviso: "Mercado municipal" no está en el directorio: se guardará como ubicación no registrada.'])
    const preview = JSON.parse(t.out[1])
    expect(preview.locationText).toBe('Mercado municipal')
    expect(preview.location).toBeUndefined()
  })

  it('un lugar ambiguo sale con 1 y lista los candidatos', async () => {
    const t = setup({
      files: { [JSON_FILE]: JSON.stringify({ ...validEvento, location: { lugar: 'plaza' } }) },
      lugares: [{ _id: 'l1', title: 'Plaza Principal' }, { _id: 'l2', title: 'Plaza Nueva' }],
    })
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      '"plaza" coincide con más de un lugar o solo en parte:',
      '  - Plaza Principal',
      '  - Plaza Nueva',
      'Usá el nombre exacto en "location.lugar", o { "text": "..." } si no es ninguno de ellos.',
    ].join('\n')])
    expect(t.out).toEqual([])
  })

  it('un evento duplicado sale con 1 sin escribir', async () => {
    const t = setup({ existing: [{ _id: 'drafts.x', title: 'Noche de Tecuanes', slug: 'otra', date: '2026-12-21T00:00:00.000Z' }] })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      'Ya existe un evento que parece el mismo:',
      '  - Noche de Tecuanes (drafts.x, slug: otra, fecha: 2026-12-21T00:00:00.000Z)',
      'Si es otro evento, cambiá el título o indicá un "slug" distinto.',
    ].join('\n')])
    expect(t.factories.write).toEqual([])
    expect(t.calls).not.toContain('upload')
    expect(t.calls).not.toContain('create')
  })
})

describe('creación real (S5, S17)', () => {
  it('sube la imagen y después crea el borrador drafts.<uuid>', async () => {
    const t = setup({ env: { ...ENV, NEXT_PUBLIC_SITE_URL: 'https://ejemplo.mx' } })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch', 'fetch', 'upload', 'create'])
    expect(t.factories.write).toEqual([{ projectId: 'proj', dataset: 'prod', token: 'write-token-456' }])
    expect(t.uploads).toEqual([{ type: 'image', filename: 'flyer.webp', body: CONVERTED }])
    expect(t.created).toHaveLength(1)
    expect(t.created[0]).toMatchObject({
      _id: 'drafts.uuid-1',
      _type: 'evento',
      title: 'Noche de Tecuanes',
      image: { _type: 'image', asset: { _type: 'reference', _ref: 'image-abc-1x1-jpg' }, alt: 'Bailarines con máscaras de tecuán' },
      location: { _type: 'reference', _ref: 'lugar-1' },
    })
    expect(t.deleted).toEqual([])
    expect(t.err).toEqual([])
    expect(t.out).toEqual([
      'Borrador creado: Noche de Tecuanes (drafts.uuid-1)',
      'Revisalo y publicalo en: https://ejemplo.mx/studio/intent/edit/id=uuid-1;type=evento',
    ])
  })

  it('sin imagen no sube nada y usa el sitio por defecto en el enlace', async () => {
    const sinImagen = { ...validEvento, image: undefined }
    const t = setup({ files: { [JSON_FILE]: JSON.stringify(sinImagen) } })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.calls).toEqual(['fetch', 'fetch', 'create'])
    expect(t.created[0]._id).toBe('drafts.uuid-1')
    expect(t.created[0].image).toBeUndefined()
    expect(t.out[1]).toBe('Revisalo y publicalo en: https://tepexidigital.com.mx/studio/intent/edit/id=uuid-1;type=evento')
  })

  it('un error de lectura de Sanity sale con 2 sin escribir', async () => {
    const t = setup({ fetchError: new Error('Unauthorized') })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.err).toEqual(['Error de Sanity: Unauthorized'])
    expect(t.factories.write).toEqual([])
  })
})

const SHA1_OF_FLYER = createHash('sha1').update(CONVERTED).digest('hex')
const ASSET_ID = 'image-abc-1x1-jpg'
const ASSET_LOOKUP = {
  query: '*[_type == "sanity.imageAsset" && sha1hash == $sha1][0]._id',
  params: { sha1: SHA1_OF_FLYER },
}
const STUDIO_LINK = 'Revisalo y publicalo en: https://tepexidigital.com.mx/studio/intent/edit/id=uuid-1;type=evento'

describe('fallos al escribir (S24)', () => {
  it('busca antes de subir una imagen con el mismo SHA-1, con el cliente de lectura', async () => {
    const t = setup()
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.fetches.filter((f) => f.query.includes('sanity.imageAsset'))).toEqual([ASSET_LOOKUP])
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch', 'fetch', 'upload', 'create'])
  })

  it('(a) si la imagen ya existía antes, nunca la borra: ni siquiera comprueba referencias', async () => {
    const t = setup({ createError: new Error('boom'), existingAssetId: ASSET_ID })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch', 'fetch', 'upload', 'create'])
    expect(t.deleted).toEqual([])
    expect(t.err).toEqual([`La imagen (${ASSET_ID}) ya existía en Sanity; no se borró.`, 'Error de Sanity: boom'])
    expect(t.out).toEqual([])
  })

  it('(b) si el borrador sí se creó, no borra nada, avisa con el enlace y sale con 0', async () => {
    const t = setup({ createError: new Error('timeout'), draftExists: true })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch', 'fetch', 'upload', 'create', 'fetch'])
    expect(t.fetches.at(-1)).toEqual({ query: '*[_id == $id][0]._id', params: { id: 'drafts.uuid-1' } })
    expect(t.deleted).toEqual([])
    expect(t.err).toEqual(['La creación devolvió un error, pero el borrador sí se creó.'])
    expect(t.out).toEqual([STUDIO_LINK])
  })

  it('(c) si otro documento usa la imagen, no la borra y sale con 2', async () => {
    const t = setup({ createError: new Error('boom'), referencedBy: 1 })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch', 'fetch', 'upload', 'create', 'fetch', 'fetch'])
    expect(t.fetches.at(-1)).toEqual({ query: 'count(*[references($assetId)])', params: { assetId: ASSET_ID } })
    expect(t.deleted).toEqual([])
    expect(t.err).toEqual([`La imagen (${ASSET_ID}) la usa otro documento; no se borró.`, 'Error de Sanity: boom'])
    expect(t.out).toEqual([])
  })

  it('(d) si la imagen es nueva y nadie la usa, la borra y lo dice', async () => {
    const t = setup({ createError: new Error('boom') })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch', 'fetch', 'upload', 'create', 'fetch', 'fetch', 'delete'])
    expect(t.deleted).toEqual([ASSET_ID])
    expect(t.err).toEqual([`La imagen subida (${ASSET_ID}) se borró.`, 'Error de Sanity: boom'])
    expect(t.out).toEqual([])
  })

  it('(d) con una imagen nueva y un fallo al crear, el orden es lugares → eventos → escritor → SHA-1 → subida → crear → borrador → referencias → borrado', async () => {
    const t = setup({ createError: new Error('boom') })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    const queries = [...t.queries]
    const order = t.calls.map((call) => {
      if (call !== 'fetch') return call
      const query = queries.shift() ?? ''
      if (query.includes('_type == "lugar"')) return 'lugares'
      if (query.includes('_type == "evento"')) return 'eventos'
      if (query.includes('sanity.imageAsset')) return 'sha1'
      if (query.includes('_id == $id')) return 'borrador'
      if (query.includes('references($assetId)')) return 'referencias'
      return `consulta desconocida: ${query}`
    })
    expect(order).toEqual(['readBytes', 'lugares', 'eventos', 'sha1', 'upload', 'create', 'borrador', 'referencias', 'delete'])
    // El cliente de escritura se crea después de las lecturas previas y antes de la búsqueda por SHA-1.
    expect(t.factories.write).toEqual([{ projectId: 'proj', dataset: 'prod', token: 'write-token-456' }])
    expect(t.fetches.map((f) => f.params)).toEqual([
      undefined,
      undefined,
      { sha1: SHA1_OF_FLYER },
      { id: 'drafts.uuid-1' },
      { assetId: ASSET_ID },
    ])
    expect(t.deleted).toEqual([ASSET_ID])
    expect(t.err).toEqual([`La imagen subida (${ASSET_ID}) se borró.`, 'Error de Sanity: boom'])
    expect(t.out).toEqual([])
  })

  it('(d) si el borrado falla, dice que la imagen quedó sin usar en Sanity', async () => {
    const t = setup({ createError: new Error('boom'), deleteError: new Error('sin permiso') })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch', 'fetch', 'upload', 'create', 'fetch', 'fetch', 'delete'])
    expect(t.deleted).toEqual([ASSET_ID])
    expect(t.err).toEqual([
      `No se pudo borrar la imagen subida (${ASSET_ID}); quedó sin usar en Sanity.`,
      'Error de Sanity: boom',
    ])
    expect(t.out).toEqual([])
  })

  it('si no se puede comprobar el borrador o las referencias, no borra nada', async () => {
    const t = setup({ createError: new Error('boom'), cleanupCheckError: new Error('red caída') })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.deleted).toEqual([])
    expect(t.calls).not.toContain('delete')
    expect(t.err).toEqual([
      `No se pudo comprobar si la imagen subida (${ASSET_ID}) está en uso; no se borró.`,
      'Error de Sanity: boom',
    ])
  })

  it('si crear falla y no había imagen, no busca ni borra nada', async () => {
    const sinImagen = { ...validEvento, image: undefined }
    const t = setup({ files: { [JSON_FILE]: JSON.stringify(sinImagen) }, createError: new Error('boom') })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.calls).toEqual(['fetch', 'fetch', 'create'])
    expect(t.err).toEqual(['Aviso: Sin imagen: se usará la imagen genérica de la agenda.', 'Error de Sanity: boom'])
  })

  it('si falla la subida, no crea ni borra nada', async () => {
    const t = setup({ uploadError: new Error('subida rota') })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch', 'fetch', 'upload'])
    expect(t.err).toEqual(['Error de Sanity: subida rota'])
  })

  it('--dry-run no busca la imagen por SHA-1 ni sube nada', async () => {
    const t = setup()
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch'])
  })
})

describe('tokens (S17)', () => {
  it('nunca imprime un token, ni siquiera dentro de un error de Sanity', async () => {
    const t = setup({ createError: new Error('Bearer write-token-456 rechazado; lectura read-token-123') })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(2)
    const all = [...t.out, ...t.err].join('\n')
    expect(all).not.toContain('write-token-456')
    expect(all).not.toContain('read-token-123')
    expect(t.err.at(-1)).toBe('Error de Sanity: Bearer [oculto] rechazado; lectura [oculto]')
  })
})

describe('descripción en Markdown e imagen para redes (S27, S28)', () => {
  const withEvento = (extra: Record<string, unknown>) => ({ files: { [JSON_FILE]: JSON.stringify({ ...validEvento, ...extra }) } })

  it('la creación real escribe seo.ogImage con el mismo asset y una sola subida', async () => {
    const t = setup()
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.uploads).toEqual([{ type: 'image', filename: 'flyer.webp', body: CONVERTED }])
    expect(t.created[0].seo).toEqual({
      ogImage: { _type: 'image', asset: { _type: 'reference', _ref: ASSET_ID }, alt: 'Bailarines con máscaras de tecuán' },
    })
  })

  it('usa seo.ogImageAlt como alt para redes y deja el alt de la imagen intacto', async () => {
    const t = setup(withEvento({ seo: { ogImageAlt: 'Danzantes en la plaza al anochecer' } }))
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.created[0].image).toEqual({ _type: 'image', asset: { _type: 'reference', _ref: ASSET_ID }, alt: 'Bailarines con máscaras de tecuán' })
    expect(t.created[0].seo).toEqual({
      ogImage: { _type: 'image', asset: { _type: 'reference', _ref: ASSET_ID }, alt: 'Danzantes en la plaza al anochecer' },
    })
  })

  it('la prueba en seco muestra el mismo marcador en image y en seo.ogImage, sin subir nada', async () => {
    const t = setup()
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    const preview = JSON.parse(t.out[1])
    expect(preview.image.asset._ref).toBe('(se sube al confirmar)')
    expect(preview.seo).toEqual({
      ogImage: { _type: 'image', asset: { _type: 'reference', _ref: '(se sube al confirmar)' }, alt: 'Bailarines con máscaras de tecuán' },
    })
    expect(t.uploads).toEqual([])
    expect(t.created).toEqual([])
  })

  it('seo.ogImageAlt sin imagen sale con 1 sin tocar Sanity', async () => {
    const t = setup(withEvento({ image: undefined, seo: { ogImageAlt: 'Danzantes' } }))
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      'El evento no pasa la validación:',
      '  - "seo.ogImageAlt" necesita "image": es el texto alternativo de la imagen para redes.',
    ].join('\n')])
    expect(t.calls).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
  })

  it('un error de Markdown en la descripción sale con 1, con su línea, sin tocar Sanity', async () => {
    const t = setup(withEvento({ description: 'Hola\n\n# Título' }))
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(1)
    expect(t.err).toEqual([[
      'El evento no pasa la validación:',
      '  - "description": Línea 3: el título de nivel 1 ("# ") no se admite; usá "## ", "### " o "#### ".',
    ].join('\n')])
    expect(t.calls).toEqual([])
  })

  it('la descripción en Markdown llega al documento como bloques de Portable Text', async () => {
    const t = setup(withEvento({ description: '## Qué te llevás\n\n- Danza' }))
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.created[0].description).toMatchObject([
      { style: 'h2', children: [{ text: 'Qué te llevás' }] },
      { style: 'normal', listItem: 'bullet', level: 1, children: [{ text: 'Danza' }] },
    ])
  })

  it('con el borrador ya creado y un error de Sanity, la limpieza no cambia: no borra la imagen y sale con 0', async () => {
    const t = setup({ createError: new Error('timeout'), draftExists: true })
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.uploads).toHaveLength(1)
    expect(t.deleted).toEqual([])
    expect(t.err).toEqual(['La creación devolvió un error, pero el borrador sí se creó.'])
  })
})

describe('conversión automática a WebP (S32)', () => {
  const WEBP_FILE = path.resolve('/carga/flyer.webp')
  const conImagen = (image: string) => ({
    files: {
      [JSON_FILE]: JSON.stringify({ ...validEvento, image: { path: image, alt: 'Bailarines con máscaras de tecuán' } }),
    },
  })

  it('la prueba en seco convierte, muestra antes → después y no escribe nada', async () => {
    const t = setup({ imageSizes: [3_670_016, 614_400] })
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(t.conversions).toEqual([{ bytes: 'bytes', filename: 'flyer.jpg' }])
    expect(t.out.at(-1)).toBe('Imagen: 3.5 MB → 600 KB (WebP 80 %)')
    expect(t.out).toHaveLength(3)
    expect(JSON.parse(t.out[1])._id).toBe('drafts.uuid-1')
    expect(t.calls).toEqual(['readBytes', 'fetch', 'fetch'])
    expect(t.factories.write).toEqual([])
    expect(t.uploads).toEqual([])
    expect(t.err).toEqual([])
  })

  it('la subida recibe los bytes convertidos con extensión .webp, y el archivo se lee una sola vez', async () => {
    const t = setup()
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    expect(t.calls.filter((call) => call === 'readBytes')).toHaveLength(1)
    expect(t.conversions).toEqual([{ bytes: 'bytes', filename: 'flyer.jpg' }])
    expect(t.uploads).toEqual([{ type: 'image', filename: 'flyer.webp', body: CONVERTED }])
    expect(t.out).toEqual([
      'Borrador creado: Noche de Tecuanes (drafts.uuid-1)',
      STUDIO_LINK,
    ])
  })

  it('la búsqueda por SHA-1 usa los bytes convertidos, no los del archivo original', async () => {
    const t = setup()
    expect(await runEventoCli([JSON_FILE], t.deps)).toBe(0)
    const lookups = t.fetches.filter((f) => f.query.includes('sanity.imageAsset'))
    expect(lookups).toEqual([{ query: ASSET_LOOKUP.query, params: { sha1: createHash('sha1').update(CONVERTED).digest('hex') } }])
    expect(lookups[0].params?.sha1).not.toBe(createHash('sha1').update('bytes').digest('hex'))
  })

  it('si la conversión falla sale con 1 con el mensaje exacto y no llama a Sanity', async () => {
    for (const args of [[JSON_FILE], [JSON_FILE, '--dry-run']]) {
      const t = setup({ convertError: new Error('Input buffer contains unsupported image format') })
      expect(await runEventoCli(args, t.deps)).toBe(1)
      expect(t.err).toEqual(['No se pudo convertir la imagen a WebP: Input buffer contains unsupported image format'])
      expect(t.out).toEqual([])
      expect(t.calls).toEqual(['readBytes'])
      expect(t.factories).toEqual({ read: [], write: [] })
      expect(t.uploads).toEqual([])
      expect(t.created).toEqual([])
      expect(t.deleted).toEqual([])
    }
  })

  it('una imagen .webp se sube tal cual y la prueba en seco lo dice', async () => {
    const files = { ...conImagen('flyer.webp').files, [WEBP_FILE]: 'bytes' }
    const real = setup({ files, alreadyWebp: true })
    expect(await runEventoCli([JSON_FILE], real.deps)).toBe(0)
    expect(real.uploads).toEqual([{ type: 'image', filename: 'flyer.webp', body: 'bytes' }])
    expect(real.fetches.filter((f) => f.query.includes('sanity.imageAsset'))[0].params).toEqual({
      sha1: createHash('sha1').update('bytes').digest('hex'),
    })

    const dry = setup({ files, alreadyWebp: true })
    expect(await runEventoCli([JSON_FILE, '--dry-run'], dry.deps)).toBe(0)
    expect(dry.out.at(-1)).toBe('Imagen: 5 B (ya es WebP; se sube sin cambios)')
  })

  it('(b) un .webp con metadatos u orientación se vuelve a codificar y la prueba en seco dice "sin metadatos"', async () => {
    const files = { ...conImagen('flyer.webp').files, [WEBP_FILE]: 'bytes' }
    const dry = setup({ files, reencodedWebp: true, imageSizes: [3_670_016, 614_400] })
    expect(await runEventoCli([JSON_FILE, '--dry-run'], dry.deps)).toBe(0)
    expect(dry.conversions).toEqual([{ bytes: 'bytes', filename: 'flyer.webp' }])
    expect(dry.out.at(-1)).toBe('Imagen: 3.5 MB → 600 KB (WebP 80 %, sin metadatos)')
    expect(dry.out).toHaveLength(3)
    expect(dry.calls).toEqual(['readBytes', 'fetch', 'fetch'])
    expect(dry.factories.write).toEqual([])
    expect(dry.uploads).toEqual([])
    expect(dry.err).toEqual([])

    const real = setup({ files, reencodedWebp: true })
    expect(await runEventoCli([JSON_FILE], real.deps)).toBe(0)
    expect(real.uploads).toEqual([{ type: 'image', filename: 'flyer.webp', body: CONVERTED }])
    expect(real.err).toEqual([])
  })

  it('(a) un .webp inválido sale con 1 y "La imagen WebP no es válida", sin escribir en Sanity', async () => {
    const files = { ...conImagen('flyer.webp').files, [WEBP_FILE]: 'roto' }
    for (const args of [[JSON_FILE], [JSON_FILE, '--dry-run']]) {
      const t = setup({ files, convertError: new Error('Input buffer has corrupt header: webp: unable to parse image') })
      expect(await runEventoCli(args, t.deps)).toBe(1)
      expect(t.err).toEqual(['La imagen WebP no es válida: Input buffer has corrupt header: webp: unable to parse image'])
      expect(t.out).toEqual([])
      expect(t.calls).toEqual(['readBytes'])
      expect(t.factories).toEqual({ read: [], write: [] })
      expect(t.uploads).toEqual([])
      expect(t.created).toEqual([])
      expect(t.deleted).toEqual([])
    }
  })

  it('(c) si falla la lectura del archivo sale con 1 y "No se pudo leer la imagen", sin convertir ni llamar a Sanity', async () => {
    for (const args of [[JSON_FILE], [JSON_FILE, '--dry-run']]) {
      const t = setup({ readError: new Error('EACCES: permission denied') })
      expect(await runEventoCli(args, t.deps)).toBe(1)
      expect(t.err).toEqual([`No se pudo leer la imagen ${FLYER}: EACCES: permission denied`])
      expect(t.out).toEqual([])
      expect(t.conversions).toEqual([])
      expect(t.calls).toEqual(['readBytes'])
      expect(t.factories).toEqual({ read: [], write: [] })
      expect(t.uploads).toEqual([])
      expect(t.created).toEqual([])
      expect(t.deleted).toEqual([])
    }
  })

  it('sin imagen no lee ni convierte nada y no muestra la línea Imagen', async () => {
    const t = setup({ files: { [JSON_FILE]: JSON.stringify({ ...validEvento, image: undefined }) } })
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(0)
    expect(t.calls).toEqual(['fetch', 'fetch'])
    expect(t.conversions).toEqual([])
    expect(t.out).toHaveLength(2)
  })
})

describe('un .webp se decide por su contenido, con la conversión real (S1)', () => {
  const WEBP_FILE = path.resolve('/carga/flyer.webp')
  const files = {
    [JSON_FILE]: JSON.stringify({ ...validEvento, image: { path: 'flyer.webp', alt: 'Bailarines con máscaras de tecuán' } }),
    [WEBP_FILE]: 'placeholder',
  }
  /** CLI con la conversión real de sharp y `content` como bytes del archivo `flyer.webp`. */
  const withRealConversion = (content: Buffer) => {
    const t = setup({ files })
    t.deps.convertImage = convertToWebp
    t.deps.readBytes = (file) => {
      t.calls.push('readBytes')
      if (file !== WEBP_FILE) throw new Error(`archivo inesperado: ${file}`)
      return content
    }
    return t
  }
  const png = () => sharp({ create: { width: 32, height: 32, channels: 3, background: '#336699' } }).png().toBuffer()
  const jpegWithExif = () =>
    sharp({ create: { width: 32, height: 32, channels: 3, background: '#336699' } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'x' } } })
      .toBuffer()

  it('un PNG con extensión .webp se convierte: la prueba en seco muestra la línea normal, sin escribir, y sale con 0', async () => {
    const dry = withRealConversion(await png())
    expect(await runEventoCli([JSON_FILE, '--dry-run'], dry.deps)).toBe(0)
    expect(dry.out.at(-1)).toMatch(/^Imagen: \d+ B → \d+ B \(WebP 80 %\)$/)
    expect(dry.out).toHaveLength(3)
    expect(dry.factories.write).toEqual([])
    expect(dry.uploads).toEqual([])
    expect(dry.err).toEqual([])

    const real = withRealConversion(await png())
    expect(await runEventoCli([JSON_FILE], real.deps)).toBe(0)
    expect(real.uploads).toHaveLength(1)
    expect(real.uploads[0].filename).toBe('flyer.webp')
    expect(real.uploads[0].body.startsWith('RIFF')).toBe(true)
    expect(real.uploads[0].body.slice(8, 12)).toBe('WEBP')
    expect(real.err).toEqual([])
  })

  it('un JPEG con EXIF y extensión .webp se convierte como un JPEG: línea normal, sin "sin metadatos"', async () => {
    const dry = withRealConversion(await jpegWithExif())
    expect(await runEventoCli([JSON_FILE, '--dry-run'], dry.deps)).toBe(0)
    expect(dry.out.at(-1)).toMatch(/^Imagen: \d+ B → \d+ B \(WebP 80 %\)$/)
    expect(dry.err).toEqual([])
  })

  it('un contenido ilegible con extensión .webp sale con 1 y "La imagen WebP no es válida", sin llamar a Sanity', async () => {
    for (const args of [[JSON_FILE], [JSON_FILE, '--dry-run']]) {
      const t = withRealConversion(Buffer.from('esto no es una imagen'))
      expect(await runEventoCli(args, t.deps)).toBe(1)
      expect(t.err).toHaveLength(1)
      expect(t.err[0]).toMatch(/^La imagen WebP no es válida: /)
      expect(t.out).toEqual([])
      expect(t.calls).toEqual(['readBytes'])
      expect(t.factories).toEqual({ read: [], write: [] })
      expect(t.uploads).toEqual([])
    }
  })

  it('un contenido ilegible con otra extensión conserva "No se pudo convertir la imagen a WebP"', async () => {
    const t = setup()
    t.deps.convertImage = convertToWebp
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(1)
    expect(t.err).toHaveLength(1)
    expect(t.err[0]).toMatch(/^No se pudo convertir la imagen a WebP: /)
    expect(t.out).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
  })
})

describe('script real (S20)', () => {
  it('node scripts/create-evento.mts sin argumentos resuelve los imports y sale con 2', () => {
    const script = fileURLToPath(new URL('../../scripts/create-evento.mts', import.meta.url))
    const result = spawnSync(process.execPath, [script], { encoding: 'utf-8', timeout: 30_000 })
    expect(result.stderr).toBe(`${USAGE}\n`)
    expect(result.stdout).toBe('')
    expect(result.status).toBe(2)
  }, 30_000)
})

describe('un WebP con otra extensión se sube como .webp, con la conversión real (S9)', () => {
  const PNG_NAMED_FILE = path.resolve('/carga/flyer.png')
  const files = {
    [JSON_FILE]: JSON.stringify({ ...validEvento, image: { path: 'flyer.png', alt: 'Bailarines con máscaras de tecuán' } }),
    [PNG_NAMED_FILE]: 'placeholder',
  }
  const withRealConversion = (content: Buffer) => {
    const t = setup({ files })
    t.deps.convertImage = convertToWebp
    t.deps.readBytes = (file) => {
      t.calls.push('readBytes')
      if (file !== PNG_NAMED_FILE) throw new Error(`archivo inesperado: ${file}`)
      return content
    }
    return t
  }
  const cleanWebp = () => sharp({ create: { width: 32, height: 32, channels: 3, background: '#336699' } }).webp().toBuffer()

  it('un WebP limpio guardado como .png: la prueba en seco dice "ya es WebP", sin escribir, y sale con 0', async () => {
    const input = await cleanWebp()
    const dry = withRealConversion(input)
    expect(await runEventoCli([JSON_FILE, '--dry-run'], dry.deps)).toBe(0)
    expect(dry.out.at(-1)).toBe(`Imagen: ${input.length} B (ya es WebP; se sube sin cambios)`)
    expect(dry.out).toHaveLength(3)
    expect(dry.factories.write).toEqual([])
    expect(dry.uploads).toEqual([])
    expect(dry.err).toEqual([])

    const real = withRealConversion(input)
    expect(await runEventoCli([JSON_FILE], real.deps)).toBe(0)
    expect(real.uploads).toHaveLength(1)
    expect(real.uploads[0].filename).toBe('flyer.webp')
    expect(real.uploads[0].body.slice(8, 12)).toBe('WEBP')
    expect(real.err).toEqual([])
  })

  it('un contenido ilegible guardado como .png conserva "No se pudo convertir la imagen a WebP" y sale con 1', async () => {
    const t = withRealConversion(Buffer.from('esto no es una imagen'))
    expect(await runEventoCli([JSON_FILE, '--dry-run'], t.deps)).toBe(1)
    expect(t.err).toHaveLength(1)
    expect(t.err[0]).toMatch(/^No se pudo convertir la imagen a WebP: /)
    expect(t.out).toEqual([])
    expect(t.factories).toEqual({ read: [], write: [] })
  })
})

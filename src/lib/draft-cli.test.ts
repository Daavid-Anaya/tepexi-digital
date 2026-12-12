import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { CliError, createDraftWithImages, requireSanityEnv, type ReadClient, type WriteClient } from './draft-cli'
import type { ConvertedImage } from './draft-image'

interface Doc {
  _id: string
  title: string
  images: string[]
}

function image(content: string): ConvertedImage {
  const bytes = Buffer.from(content)
  return { bytes, filename: `${content}.webp`, converted: true, reason: 'format', beforeBytes: bytes.length, afterBytes: bytes.length }
}

const sha1 = (content: string) => createHash('sha1').update(content).digest('hex')

interface Options {
  /** Contenidos de imagen que Sanity ya tenía. */
  known?: string[]
  /** El contenido cuya subida falla. */
  failUploadOf?: string
  createError?: Error
  draftExists?: boolean
  referenced?: string[]
}

function setup(options: Options = {}) {
  const out: string[] = []
  const err: string[] = []
  const uploads: string[] = []
  const created: Doc[] = []
  const deleted: string[] = []
  const reader: ReadClient = {
    fetch: (async (query: string, params?: Record<string, unknown>) => {
      if (query.includes('sanity.imageAsset')) {
        const known = (options.known ?? []).find((content) => sha1(content) === params?.sha1)
        return known ? `image-${known}` : null
      }
      if (query.includes('_id == $id')) return options.draftExists ? params?.id : null
      return (options.referenced ?? []).includes(String(params?.assetId)) ? 1 : 0
    }) as ReadClient['fetch'],
  }
  const writer: WriteClient<Doc> = {
    assets: {
      upload: async (_type, body) => {
        const content = body.toString()
        if (content === options.failUploadOf) throw new Error('fallo de subida')
        uploads.push(content)
        return { _id: `image-${content}` }
      },
    },
    create: async (doc) => {
      if (options.createError) throw options.createError
      created.push(doc)
    },
    delete: async (id) => {
      deleted.push(id)
    },
  }
  const deps = { env: {}, stdout: (line: string) => out.push(line), stderr: (line: string) => err.push(line) }
  const run = (contents: string[]) =>
    createDraftWithImages<Doc>({
      deps,
      reader,
      writer,
      id: 'drafts.uuid-1',
      type: 'platillo',
      images: contents.map(image),
      build: (assetIds) => ({ _id: 'drafts.uuid-1', title: 'Mole', images: assetIds }),
    })
  return { out, err, uploads, created, deleted, run }
}

describe('createDraftWithImages', () => {
  it('sube cada imagen en orden, arma el documento con sus ids y avisa con el enlace al Studio', async () => {
    const s = setup()
    await s.run(['uno', 'dos'])
    expect(s.uploads).toEqual(['uno', 'dos'])
    expect(s.created).toEqual([{ _id: 'drafts.uuid-1', title: 'Mole', images: ['image-uno', 'image-dos'] }])
    expect(s.out).toEqual([
      'Borrador creado: Mole (drafts.uuid-1)',
      'Revisalo y publicalo en: https://tepexidigital.com.mx/studio/intent/edit/id=uuid-1;type=platillo',
    ])
    expect(s.err).toEqual([])
    expect(s.deleted).toEqual([])
  })

  it('crea el borrador sin subir nada cuando no hay imágenes', async () => {
    const s = setup()
    await s.run([])
    expect(s.uploads).toEqual([])
    expect(s.created).toHaveLength(1)
  })

  it('si falla una subida, borra solo las ya subidas que son nuevas y no usa otro documento, y relanza el error', async () => {
    const s = setup({ failUploadOf: 'tres', known: ['dos'], referenced: ['image-cuatro'] })
    await expect(s.run(['uno', 'dos', 'tres'])).rejects.toThrow('fallo de subida')
    expect(s.created).toEqual([])
    expect(s.deleted).toEqual(['image-uno'])
    expect(s.err).toEqual(['La imagen subida (image-uno) se borró.', 'La imagen (image-dos) ya existía en Sanity; no se borró.'])
  })

  it('no borra una imagen que usa otro documento', async () => {
    const s = setup({ createError: new Error('boom'), referenced: ['image-uno'] })
    await expect(s.run(['uno', 'dos'])).rejects.toThrow('boom')
    expect(s.deleted).toEqual(['image-dos'])
    expect(s.err).toEqual(['La imagen (image-uno) la usa otro documento; no se borró.', 'La imagen subida (image-dos) se borró.'])
  })

  it('si el borrador sí se creó pese al error, no borra nada y lo avisa', async () => {
    const s = setup({ createError: new Error('timeout'), draftExists: true })
    await s.run(['uno', 'dos'])
    expect(s.deleted).toEqual([])
    expect(s.err).toEqual(['La creación devolvió un error, pero el borrador sí se creó.'])
    expect(s.out).toEqual(['Revisalo y publicalo en: https://tepexidigital.com.mx/studio/intent/edit/id=uuid-1;type=platillo'])
  })

  it('una imagen repetida se trata una sola vez al limpiar', async () => {
    const s = setup({ createError: new Error('boom') })
    await expect(s.run(['uno', 'uno'])).rejects.toThrow('boom')
    expect(s.deleted).toEqual(['image-uno'])
  })
})

describe('requireSanityEnv', () => {
  const READ = { NEXT_PUBLIC_SANITY_PROJECT_ID: 'proj', NEXT_PUBLIC_SANITY_DATASET: 'prod', SANITY_API_READ_TOKEN: 'read' }
  const failure = (run: () => void): CliError | null => {
    try {
      run()
    } catch (error) {
      expect(error).toBeInstanceOf(CliError)
      return error as CliError
    }
    return null
  }

  it('con { write: false } solo exige las variables de lectura', () => {
    expect(failure(() => requireSanityEnv({ env: READ }, { write: false }))).toBeNull()
    const error = failure(() => requireSanityEnv({ env: {} }, { write: false }))
    expect(error?.code).toBe(2)
    expect(error?.message).toBe(
      'Faltan variables en .env.local: NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET, SANITY_API_READ_TOKEN.',
    )
  })

  it('con { write: true } exige además el token de escritura, en un solo mensaje', () => {
    expect(failure(() => requireSanityEnv({ env: { ...READ, SANITY_API_WRITE_TOKEN: 'write' } }, { write: true }))).toBeNull()
    const onlyWrite = failure(() => requireSanityEnv({ env: READ }, { write: true }))
    expect(onlyWrite?.code).toBe(2)
    expect(onlyWrite?.message).toBe('Faltan variables en .env.local: SANITY_API_WRITE_TOKEN.')
    expect(failure(() => requireSanityEnv({ env: { SANITY_API_READ_TOKEN: 'read' } }, { write: true }))?.message).toBe(
      'Faltan variables en .env.local: NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET, SANITY_API_WRITE_TOKEN.',
    )
  })
})

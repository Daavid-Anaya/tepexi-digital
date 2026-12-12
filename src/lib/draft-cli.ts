/**
 * Piezas compartidas por las líneas de comandos de carga asistida (`evento-cli.ts` y `platillo-cli.ts`): crean un
 * documento en Sanity como BORRADOR y nunca publican. Todo lo que toca el mundo exterior (clientes de Sanity,
 * archivos, salida, entorno) entra por `CliDeps`, así que se prueba con dependencias falsas y sin red.
 *
 * Variables (en `.env.local`): NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET y SANITY_API_READ_TOKEN
 * para leer. Una creación real exige además SANITY_API_WRITE_TOKEN (rol Editor), que solo se usa para escribir.
 *
 * Códigos de salida: 0 = listo; 1 = el JSON no pasa la validación, el documento está duplicado o una referencia es
 * ambigua o no existe; 2 = uso incorrecto, configuración faltante o error de Sanity (también cuando falla la creación y el
 * borrador no existe).
 */
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { formatBytes, type ConvertImage, type ConvertedImage } from './draft-image'

export const EXIT = { OK: 0, INVALID: 1, ERROR: 2 } as const

export interface ReadClientConfig {
  projectId: string
  dataset: string
  token: string
  /** "raw" incluye los borradores, para detectar duplicados que todavía no se publicaron. */
  perspective: 'raw'
}

export interface WriteClientConfig {
  projectId: string
  dataset: string
  token: string
}

export interface ReadClient {
  fetch<T = unknown>(query: string, params?: Record<string, unknown>): Promise<T>
}

export interface WriteClient<TDoc> {
  assets: {
    upload(type: 'image', body: Buffer, options?: { filename?: string }): Promise<{ _id: string }>
  }
  create(document: TDoc): Promise<unknown>
  delete(id: string): Promise<unknown>
}

export interface CliDeps<TDoc> {
  env: Record<string, string | undefined>
  /** Una línea por llamada (como console.log). */
  stdout(line: string): void
  /** Una línea por llamada (como console.error). */
  stderr(line: string): void
  readClient(config: ReadClientConfig): ReadClient
  /** Solo se llama cuando de verdad se va a escribir. */
  writeClient(config: WriteClientConfig): WriteClient<TDoc>
  fileExists(file: string): boolean
  readFile(file: string): string
  /** Contenido del archivo; se lee una sola vez. */
  readBytes(file: string): Uint8Array
  /** Convierte la imagen a WebP (S32). En producción es `convertToWebp`; los tests inyectan una falsa. */
  convertImage: ConvertImage
  makeKey?: () => string
  makeId?: () => string
}

export class CliError extends Error {
  readonly code: number

  constructor(message: string, code: number = EXIT.ERROR) {
    super(message)
    this.code = code
  }
}

export const READ_VARIABLES = ['NEXT_PUBLIC_SANITY_PROJECT_ID', 'NEXT_PUBLIC_SANITY_DATASET', 'SANITY_API_READ_TOKEN']
export const WRITE_VARIABLES = ['SANITY_API_WRITE_TOKEN']
const TOKEN_VARIABLES = ['SANITY_API_READ_TOKEN', 'SANITY_API_WRITE_TOKEN']

// Sanity deduplica las subidas por contenido: subir un archivo ya conocido devuelve el asset que ya existía.
const ASSET_BY_HASH_QUERY = '*[_type == "sanity.imageAsset" && sha1hash == $sha1][0]._id'
const DRAFT_EXISTS_QUERY = '*[_id == $id][0]._id'
const ASSET_REFERENCES_QUERY = 'count(*[references($assetId)])'

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function defaultMakeKey(): string {
  return randomUUID().replaceAll('-', '').slice(0, 12)
}

/** Generadores de claves y de id, con los de producción por defecto. */
export function idGenerators(deps: Pick<CliDeps<unknown>, 'makeKey' | 'makeId'>): { makeKey: () => string; makeId: () => string } {
  return { makeKey: deps.makeKey ?? defaultMakeKey, makeId: deps.makeId ?? randomUUID }
}

/** Exige las variables de lectura y, si se va a escribir, también la de escritura (se piden juntas, antes de actuar). */
export function requireSanityEnv(deps: Pick<CliDeps<unknown>, 'env'>, { write }: { write: boolean }) {
  const names = write ? [...READ_VARIABLES, ...WRITE_VARIABLES] : READ_VARIABLES
  const missing = names.filter((name) => !deps.env[name])
  if (missing.length) throw new CliError(`Faltan variables en .env.local: ${missing.join(', ')}.`)
}

export function readClientFor(deps: Pick<CliDeps<unknown>, 'env' | 'readClient'>): ReadClient {
  return deps.readClient({
    projectId: deps.env.NEXT_PUBLIC_SANITY_PROJECT_ID as string,
    dataset: deps.env.NEXT_PUBLIC_SANITY_DATASET as string,
    token: deps.env.SANITY_API_READ_TOKEN as string,
    perspective: 'raw',
  })
}

export function writeClientFor<TDoc>(deps: CliDeps<TDoc>): WriteClient<TDoc> {
  return deps.writeClient({
    projectId: deps.env.NEXT_PUBLIC_SANITY_PROJECT_ID as string,
    dataset: deps.env.NEXT_PUBLIC_SANITY_DATASET as string,
    token: deps.env.SANITY_API_WRITE_TOKEN as string,
  })
}

/**
 * Ejecuta `run` y devuelve el código de salida; no llama a `process.exit` ni imprime fuera de `deps`.
 * Ningún token se imprime, ni siquiera dentro de un mensaje de error de Sanity: `run` recibe las `deps` ya filtradas.
 */
export async function runCli<TDoc>(deps: CliDeps<TDoc>, run: (safe: CliDeps<TDoc>) => Promise<void>): Promise<number> {
  const secrets = TOKEN_VARIABLES.map((name) => deps.env[name]).filter((value): value is string => !!value)
  const hide = (line: string) => secrets.reduce((text, secret) => text.replaceAll(secret, '[oculto]'), line)
  const safe: CliDeps<TDoc> = { ...deps, stdout: (line) => deps.stdout(hide(line)), stderr: (line) => deps.stderr(hide(line)) }

  try {
    await run(safe)
    return EXIT.OK
  } catch (error) {
    if (error instanceof CliError) {
      safe.stderr(error.message)
      return error.code
    }
    safe.stderr(`Error de Sanity: ${errorMessage(error)}`)
    return EXIT.ERROR
  }
}

/** Lee y parsea el JSON de entrada: no existe → 2; no es JSON → 1. */
export function readJsonInput(deps: Pick<CliDeps<unknown>, 'fileExists' | 'readFile'>, file: string): { jsonPath: string; raw: unknown } {
  const jsonPath = path.resolve(file)
  if (!deps.fileExists(jsonPath)) throw new CliError(`No existe el archivo ${file}.`)
  try {
    return { jsonPath, raw: JSON.parse(deps.readFile(jsonPath)) }
  } catch {
    throw new CliError(`${file} no es un JSON válido.`, EXIT.INVALID)
  }
}

/** Las rutas de imagen se resuelven respecto del JSON, para poder guardarlos juntos. Falta el archivo → 1. */
export function resolveImagePath(deps: Pick<CliDeps<unknown>, 'fileExists'>, jsonPath: string, imageRef: string): string {
  const imagePath = path.resolve(path.dirname(jsonPath), imageRef)
  if (!deps.fileExists(imagePath)) throw new CliError(`No existe la imagen ${imageRef}.`, EXIT.INVALID)
  return imagePath
}

/**
 * Lee y convierte una imagen, una sola vez y en memoria: un archivo que no se puede leer o convertir se rechaza como
 * entrada inválida. Los mismos bytes se hashean y se suben.
 */
export async function loadImage(deps: Pick<CliDeps<unknown>, 'readBytes' | 'convertImage'>, imagePath: string): Promise<ConvertedImage> {
  let bytes: Uint8Array
  try {
    bytes = deps.readBytes(imagePath)
  } catch (error) {
    throw new CliError(`No se pudo leer la imagen ${imagePath}: ${errorMessage(error)}`, EXIT.INVALID)
  }
  const filename = path.basename(imagePath)
  try {
    return await deps.convertImage(bytes, filename)
  } catch (error) {
    // Un .webp siempre se decodifica (S33): si falla, el archivo no es un WebP válido.
    const prefix = path.extname(filename).toLowerCase() === '.webp' ? 'La imagen WebP no es válida' : 'No se pudo convertir la imagen a WebP'
    throw new CliError(`${prefix}: ${errorMessage(error)}`, EXIT.INVALID)
  }
}

/** Línea de la prueba en seco con lo que se subiría. */
export function describeImage(image: ConvertedImage): string {
  if (!image.converted) return `Imagen: ${formatBytes(image.beforeBytes)} (ya es WebP; se sube sin cambios)`
  const quality = image.reason === 'metadata' ? 'WebP 80 %, sin metadatos' : 'WebP 80 %'
  return `Imagen: ${formatBytes(image.beforeBytes)} → ${formatBytes(image.afterBytes)} (${quality})`
}

interface UploadedAsset {
  assetId: string
  /** Sanity ya tenía esta imagen (mismo SHA-1) antes de la subida: nunca es nuestra para borrarla. */
  existedBefore: boolean
}

/**
 * Tras un fallo al crear con imágenes ya subidas, decide qué hacer con cada una. Orden: imagen previa → borrador
 * creado → referenciada por otro documento → borrar. Ante cualquier duda (una comprobación falla) no borra nada.
 */
async function cleanupImages(
  uploaded: UploadedAsset[],
  draftId: string,
  reader: ReadClient,
  writer: WriteClient<never>,
  deps: Pick<CliDeps<unknown>, 'stderr'>,
): Promise<'draft-created' | 'handled'> {
  // La misma imagen puede repetirse en la lista: Sanity devuelve el mismo asset y solo se trata una vez.
  const unique = uploaded.filter((asset, index) => uploaded.findIndex((other) => other.assetId === asset.assetId) === index)
  let draftExists: boolean | undefined

  for (const { assetId, existedBefore } of unique) {
    if (existedBefore) {
      deps.stderr(`La imagen (${assetId}) ya existía en Sanity; no se borró.`)
      continue
    }

    let referenced: boolean
    try {
      draftExists ??= !!(await reader.fetch<string | null>(DRAFT_EXISTS_QUERY, { id: draftId }))
      if (draftExists) return 'draft-created'
      referenced = (await reader.fetch<number>(ASSET_REFERENCES_QUERY, { assetId })) > 0
    } catch {
      deps.stderr(`No se pudo comprobar si la imagen subida (${assetId}) está en uso; no se borró.`)
      continue
    }
    if (referenced) {
      deps.stderr(`La imagen (${assetId}) la usa otro documento; no se borró.`)
      continue
    }

    try {
      await writer.delete(assetId)
      deps.stderr(`La imagen subida (${assetId}) se borró.`)
    } catch {
      deps.stderr(`No se pudo borrar la imagen subida (${assetId}); quedó sin usar en Sanity.`)
    }
  }
  return 'handled'
}

export interface CreateDraftOptions<TDoc> {
  deps: Pick<CliDeps<TDoc>, 'env' | 'stdout' | 'stderr'>
  reader: ReadClient
  writer: WriteClient<TDoc>
  /** Id del borrador (`drafts.<uuid>`); el enlace al Studio usa el id sin ese prefijo. */
  id: string
  /** Tipo del documento, para el enlace al Studio. */
  type: string
  /** Imágenes ya convertidas, en el orden en que las espera `build`. */
  images: ConvertedImage[]
  /** Arma el documento con el id del asset de cada imagen subida (mismo orden que `images`). */
  build(assetIds: string[]): TDoc
}

/**
 * Sube las imágenes, crea el borrador e imprime el resultado y el enlace al Studio. Si algo falla después de subir,
 * las imágenes recién subidas no quedan huérfanas, pero solo se borran si es seguro (mejor esfuerzo): una imagen que
 * Sanity ya tenía, o que usa otro documento, nunca se borra. Si el error llegó pero el borrador sí existe, lo avisa y
 * termina bien; en cualquier otro caso relanza el error.
 */
export async function createDraftWithImages<TDoc extends { _id: string; title: string }>(options: CreateDraftOptions<TDoc>): Promise<void> {
  const { deps, reader, writer, id, type, images, build } = options
  const baseId = id.replace(/^drafts\./, '')

  // Antes de subir: si Sanity ya tiene esta imagen (mismo SHA-1), nunca es nuestra para borrarla.
  const preexisting: boolean[] = []
  for (const image of images) {
    const sha1 = createHash('sha1').update(image.bytes).digest('hex')
    preexisting.push(!!(await reader.fetch<string | null>(ASSET_BY_HASH_QUERY, { sha1 })))
  }

  const siteUrl = deps.env.NEXT_PUBLIC_SITE_URL ?? 'https://tepexidigital.com.mx'
  const studioLink = `Revisalo y publicalo en: ${siteUrl}/studio/intent/edit/id=${baseId};type=${type}`

  const uploaded: UploadedAsset[] = []
  let doc: TDoc
  try {
    for (const [index, image] of images.entries()) {
      const asset = await writer.assets.upload('image', image.bytes, { filename: image.filename })
      uploaded.push({ assetId: asset._id, existedBefore: preexisting[index] })
    }
    doc = build(uploaded.map((asset) => asset.assetId))
    await writer.create(doc)
  } catch (error) {
    if (uploaded.length) {
      const outcome = await cleanupImages(uploaded, id, reader, writer, deps)
      if (outcome === 'draft-created') {
        deps.stderr('La creación devolvió un error, pero el borrador sí se creó.')
        deps.stdout(studioLink)
        return
      }
    }
    throw error
  }

  deps.stdout(`Borrador creado: ${doc.title} (${doc._id})`)
  deps.stdout(studioLink)
}

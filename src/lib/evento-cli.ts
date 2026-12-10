/**
 * Línea de comandos de `scripts/create-evento.mts`: crea un evento en Sanity como BORRADOR a partir de un JSON.
 * Nunca publica: se publica desde el Studio. Todo lo que toca el mundo exterior (clientes de Sanity, archivos,
 * salida, entorno) entra por `CliDeps`, así que se prueba con dependencias falsas y sin red.
 *
 * Variables (en `.env.local`): NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET y SANITY_API_READ_TOKEN
 * para leer (`--list-lugares`, lugares, duplicados, `--dry-run`). Una creación real exige además
 * SANITY_API_WRITE_TOKEN (rol Editor), que solo se usa para escribir.
 *
 * Códigos de salida: 0 = listo; 1 = el evento no pasa la validación, está duplicado o el lugar es ambiguo;
 * 2 = uso incorrecto, configuración faltante o error de Sanity (también cuando falla la creación y el borrador no existe).
 */
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import {
  buildEventoDocument,
  findDuplicateEventos,
  findLugar,
  parseEventoInput,
  type EventoDocument,
  type ExistingEvento,
  type LugarOption,
} from './evento-draft'
import { formatBytes, type ConvertImage, type ConvertedImage } from './evento-image'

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

export interface WriteClient {
  assets: {
    upload(type: 'image', body: Buffer, options?: { filename?: string }): Promise<{ _id: string }>
  }
  create(document: EventoDocument): Promise<unknown>
  delete(id: string): Promise<unknown>
}

export interface CliDeps {
  env: Record<string, string | undefined>
  /** Una línea por llamada (como console.log). */
  stdout(line: string): void
  /** Una línea por llamada (como console.error). */
  stderr(line: string): void
  readClient(config: ReadClientConfig): ReadClient
  /** Solo se llama cuando de verdad se va a escribir. */
  writeClient(config: WriteClientConfig): WriteClient
  fileExists(file: string): boolean
  readFile(file: string): string
  /** Contenido del archivo; se lee una sola vez. */
  readBytes(file: string): Uint8Array
  /** Convierte la imagen a WebP (S32). En producción es `convertToWebp`; los tests inyectan una falsa. */
  convertImage: ConvertImage
  makeKey?: () => string
  makeId?: () => string
}

const READ_VARIABLES = ['NEXT_PUBLIC_SANITY_PROJECT_ID', 'NEXT_PUBLIC_SANITY_DATASET', 'SANITY_API_READ_TOKEN']
const WRITE_VARIABLES = ['SANITY_API_WRITE_TOKEN']
const TOKEN_VARIABLES = ['SANITY_API_READ_TOKEN', 'SANITY_API_WRITE_TOKEN']

// Sin borradores ni versiones: un lugar a medio editar no es un destino válido para enlazar.
const LUGARES_QUERY =
  '*[_type == "lugar" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && defined(title)] | order(title asc) { _id, title }'
// Sanity deduplica las subidas por contenido: subir un archivo ya conocido devuelve el asset que ya existía.
const ASSET_BY_HASH_QUERY = '*[_type == "sanity.imageAsset" && sha1hash == $sha1][0]._id'
const DRAFT_EXISTS_QUERY = '*[_id == $id][0]._id'
const ASSET_REFERENCES_QUERY = 'count(*[references($assetId)])'
const EVENTOS_QUERY = '*[_type == "evento"] { _id, title, "slug": slug.current, date }'

class CliError extends Error {
  readonly code: number

  constructor(message: string, code: number = EXIT.ERROR) {
    super(message)
    this.code = code
  }
}

function usage(): never {
  throw new CliError([
    'Uso:',
    '  node scripts/create-evento.mts <evento.json> [--dry-run]',
    '  node scripts/create-evento.mts --list-lugares',
  ].join('\n'))
}

function requireEnv(deps: CliDeps, names: string[]) {
  const missing = names.filter((name) => !deps.env[name])
  if (missing.length) throw new CliError(`Faltan variables en .env.local: ${missing.join(', ')}.`)
}

function readClientFor(deps: CliDeps): ReadClient {
  return deps.readClient({
    projectId: deps.env.NEXT_PUBLIC_SANITY_PROJECT_ID as string,
    dataset: deps.env.NEXT_PUBLIC_SANITY_DATASET as string,
    token: deps.env.SANITY_API_READ_TOKEN as string,
    perspective: 'raw',
  })
}

async function listLugares(deps: CliDeps) {
  requireEnv(deps, READ_VARIABLES)
  const lugares = await readClientFor(deps).fetch<LugarOption[]>(LUGARES_QUERY)
  deps.stdout(lugares.map((lugar) => `- ${lugar.title}`).join('\n') || '(no hay lugares publicados)')
}

async function createEvento(file: string, dryRun: boolean, deps: CliDeps) {
  const makeKey = deps.makeKey ?? (() => randomUUID().replaceAll('-', '').slice(0, 12))
  const makeId = deps.makeId ?? randomUUID

  const jsonPath = path.resolve(file)
  if (!deps.fileExists(jsonPath)) throw new CliError(`No existe el archivo ${file}.`)

  let raw: unknown
  try {
    raw = JSON.parse(deps.readFile(jsonPath))
  } catch {
    throw new CliError(`${file} no es un JSON válido.`, EXIT.INVALID)
  }

  // Validación local primero: no hace falta red ni credenciales para rechazar un evento mal armado.
  const parsed = parseEventoInput(raw, { makeKey })
  if (!parsed.ok) {
    throw new CliError(`El evento no pasa la validación:\n${parsed.errors.map((e) => `  - ${e}`).join('\n')}`, EXIT.INVALID)
  }
  const { evento, warnings } = parsed

  // Las rutas de imagen se resuelven respecto del JSON, para poder guardarlos juntos.
  const imagePath = evento.image ? path.resolve(path.dirname(jsonPath), evento.image.path) : null
  if (imagePath && !deps.fileExists(imagePath)) {
    throw new CliError(`No existe la imagen ${evento.image?.path}.`, EXIT.INVALID)
  }

  // Todo lo necesario se pide junto, antes de leer o escribir: el token de escritura solo se exige para escribir.
  requireEnv(deps, dryRun ? READ_VARIABLES : [...READ_VARIABLES, ...WRITE_VARIABLES])
  // La imagen se lee y se convierte una sola vez y en memoria, antes de consultar a Sanity: un archivo que no se puede
  // convertir se rechaza como entrada inválida. Los mismos bytes se hashean y se suben.
  let image: ConvertedImage | undefined
  if (imagePath) {
    let bytes: Uint8Array
    try {
      bytes = deps.readBytes(imagePath)
    } catch (error) {
      throw new CliError(`No se pudo leer la imagen ${imagePath}: ${errorMessage(error)}`, EXIT.INVALID)
    }
    const filename = path.basename(imagePath)
    try {
      image = await deps.convertImage(bytes, filename)
    } catch (error) {
      // Un .webp siempre se decodifica (S33): si falla, el archivo no es un WebP válido.
      const prefix = path.extname(filename).toLowerCase() === '.webp' ? 'La imagen WebP no es válida' : 'No se pudo convertir la imagen a WebP'
      throw new CliError(`${prefix}: ${errorMessage(error)}`, EXIT.INVALID)
    }
  }

  const reader = readClientFor(deps)

  let lugarId: string | undefined
  let locationText: string | undefined
  if (evento.location && 'lugar' in evento.location) {
    const match = findLugar(await reader.fetch<LugarOption[]>(LUGARES_QUERY), evento.location.lugar)
    if (match.status === 'ambiguous') {
      throw new CliError([
        `"${evento.location.lugar}" coincide con más de un lugar o solo en parte:`,
        ...match.candidates.map((lugar) => `  - ${lugar.title}`),
        'Usá el nombre exacto en "location.lugar", o { "text": "..." } si no es ninguno de ellos.',
      ].join('\n'), EXIT.INVALID)
    }
    if (match.status === 'found') {
      lugarId = match.lugar._id
    } else {
      locationText = evento.location.lugar
      warnings.push(`"${evento.location.lugar}" no está en el directorio: se guardará como ubicación no registrada.`)
    }
  } else if (evento.location) {
    locationText = evento.location.text
  }

  // Este control no es atómico: dos cargas simultáneas pueden crear el mismo evento dos veces.
  const duplicates = findDuplicateEventos(await reader.fetch<ExistingEvento[]>(EVENTOS_QUERY), evento)
  if (duplicates.length) {
    throw new CliError([
      'Ya existe un evento que parece el mismo:',
      ...duplicates.map((item) => `  - ${item.title ?? '(sin título)'} (${item._id}, slug: ${item.slug ?? '-'}, fecha: ${item.date ?? 'semanal'})`),
      'Si es otro evento, cambiá el título o indicá un "slug" distinto.',
    ].join('\n'), EXIT.INVALID)
  }

  const baseId = makeId()
  const id = `drafts.${baseId}`

  for (const warning of warnings) deps.stderr(`Aviso: ${warning}`)

  if (dryRun) {
    const preview = buildEventoDocument(evento, {
      id,
      makeKey,
      imageAssetId: imagePath ? '(se sube al confirmar)' : undefined,
      lugarId,
      locationText,
    })
    deps.stdout('Prueba en seco: el evento es válido y no se escribió nada.')
    deps.stdout(JSON.stringify(preview, null, 2))
    if (image) deps.stdout(describeImage(image))
    return
  }

  const writer = deps.writeClient({
    projectId: deps.env.NEXT_PUBLIC_SANITY_PROJECT_ID as string,
    dataset: deps.env.NEXT_PUBLIC_SANITY_DATASET as string,
    token: deps.env.SANITY_API_WRITE_TOKEN as string,
  })

  // Antes de subir: si Sanity ya tiene esta imagen (mismo SHA-1), nunca es nuestra para borrarla.
  const sha1 = image ? createHash('sha1').update(image.bytes).digest('hex') : undefined
  const preexistingAssetId = sha1 ? await reader.fetch<string | null>(ASSET_BY_HASH_QUERY, { sha1 }) : null

  const siteUrl = deps.env.NEXT_PUBLIC_SITE_URL ?? 'https://tepexidigital.com.mx'
  const studioLink = `Revisalo y publicalo en: ${siteUrl}/studio/intent/edit/id=${baseId};type=evento`

  let imageAssetId: string | undefined
  let doc: EventoDocument
  try {
    if (image) {
      const asset = await writer.assets.upload('image', image.bytes, { filename: image.filename })
      imageAssetId = asset._id
    }
    doc = buildEventoDocument(evento, { id, makeKey, imageAssetId, lugarId, locationText })
    await writer.create(doc)
  } catch (error) {
    // Una imagen recién subida no debe quedar huérfana, pero solo se borra si es seguro (mejor esfuerzo).
    if (imageAssetId) {
      const outcome = await cleanupImage(imageAssetId, !!preexistingAssetId, id, reader, writer, deps)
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

/** Línea de la prueba en seco con lo que se subiría. */
function describeImage(image: ConvertedImage): string {
  if (!image.converted) return `Imagen: ${formatBytes(image.beforeBytes)} (ya es WebP; se sube sin cambios)`
  const quality = image.reason === 'metadata' ? 'WebP 80 %, sin metadatos' : 'WebP 80 %'
  return `Imagen: ${formatBytes(image.beforeBytes)} → ${formatBytes(image.afterBytes)} (${quality})`
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Tras un fallo al crear con la imagen ya subida, decide qué hacer con ella. Orden: imagen previa → borrador creado →
 * referenciada por otro documento → borrar. Ante cualquier duda (una comprobación falla) no borra nada.
 */
async function cleanupImage(
  assetId: string,
  existedBefore: boolean,
  draftId: string,
  reader: ReadClient,
  writer: WriteClient,
  deps: CliDeps,
): Promise<'draft-created' | 'handled'> {
  if (existedBefore) {
    deps.stderr(`La imagen (${assetId}) ya existía en Sanity; no se borró.`)
    return 'handled'
  }

  let referenced: boolean
  try {
    if (await reader.fetch<string | null>(DRAFT_EXISTS_QUERY, { id: draftId })) return 'draft-created'
    referenced = (await reader.fetch<number>(ASSET_REFERENCES_QUERY, { assetId })) > 0
  } catch {
    deps.stderr(`No se pudo comprobar si la imagen subida (${assetId}) está en uso; no se borró.`)
    return 'handled'
  }
  if (referenced) {
    deps.stderr(`La imagen (${assetId}) la usa otro documento; no se borró.`)
    return 'handled'
  }

  try {
    await writer.delete(assetId)
    deps.stderr(`La imagen subida (${assetId}) se borró.`)
  } catch {
    deps.stderr(`No se pudo borrar la imagen subida (${assetId}); quedó sin usar en Sanity.`)
  }
  return 'handled'
}

/** Ejecuta la CLI y devuelve el código de salida; no llama a `process.exit` ni imprime fuera de `deps`. */
export async function runEventoCli(args: string[], deps: CliDeps): Promise<number> {
  // Ningún token se imprime, ni siquiera dentro de un mensaje de error de Sanity.
  const secrets = TOKEN_VARIABLES.map((name) => deps.env[name]).filter((value): value is string => !!value)
  const hide = (line: string) => secrets.reduce((text, secret) => text.replaceAll(secret, '[oculto]'), line)
  const safe: CliDeps = { ...deps, stdout: (line) => deps.stdout(hide(line)), stderr: (line) => deps.stderr(hide(line)) }

  try {
    if (args.length === 1 && args[0] === '--list-lugares') {
      await listLugares(safe)
      return EXIT.OK
    }

    const dryRun = args.includes('--dry-run')
    const files = args.filter((arg) => arg !== '--dry-run')
    if (files.length !== 1 || files[0].startsWith('--')) usage()
    await createEvento(files[0], dryRun, safe)
    return EXIT.OK
  } catch (error) {
    if (error instanceof CliError) {
      safe.stderr(error.message)
      return error.code
    }
    safe.stderr(`Error de Sanity: ${error instanceof Error ? error.message : String(error)}`)
    return EXIT.ERROR
  }
}

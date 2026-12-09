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
 * 2 = uso incorrecto, configuración faltante o error de Sanity.
 */
import { randomUUID } from 'node:crypto'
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
  fetch<T = unknown>(query: string): Promise<T>
}

export interface WriteClient {
  assets: {
    upload(type: 'image', body: NodeJS.ReadableStream, options?: { filename?: string }): Promise<{ _id: string }>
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
  openImage(file: string): NodeJS.ReadableStream
  makeKey?: () => string
  makeId?: () => string
}

const READ_VARIABLES = ['NEXT_PUBLIC_SANITY_PROJECT_ID', 'NEXT_PUBLIC_SANITY_DATASET', 'SANITY_API_READ_TOKEN']
const WRITE_VARIABLES = ['SANITY_API_WRITE_TOKEN']
const TOKEN_VARIABLES = ['SANITY_API_READ_TOKEN', 'SANITY_API_WRITE_TOKEN']

// Sin borradores ni versiones: un lugar a medio editar no es un destino válido para enlazar.
const LUGARES_QUERY =
  '*[_type == "lugar" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && defined(title)] | order(title asc) { _id, title }'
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
    return
  }

  const writer = deps.writeClient({
    projectId: deps.env.NEXT_PUBLIC_SANITY_PROJECT_ID as string,
    dataset: deps.env.NEXT_PUBLIC_SANITY_DATASET as string,
    token: deps.env.SANITY_API_WRITE_TOKEN as string,
  })

  let imageAssetId: string | undefined
  let doc: EventoDocument
  try {
    if (imagePath) {
      const asset = await writer.assets.upload('image', deps.openImage(imagePath), { filename: path.basename(imagePath) })
      imageAssetId = asset._id
    }
    doc = buildEventoDocument(evento, { id, makeKey, imageAssetId, lugarId, locationText })
    await writer.create(doc)
  } catch (error) {
    // Si la imagen ya se subió, no debe quedar huérfana (mejor esfuerzo) y se dice qué pasó con ella.
    if (imageAssetId) {
      try {
        await writer.delete(imageAssetId)
        deps.stderr(`La imagen subida (${imageAssetId}) se borró.`)
      } catch {
        deps.stderr(`La imagen subida (${imageAssetId}) quedó en Sanity; borrala desde el Studio.`)
      }
    }
    throw error
  }

  const siteUrl = deps.env.NEXT_PUBLIC_SITE_URL ?? 'https://tepexidigital.com.mx'
  deps.stdout(`Borrador creado: ${doc.title} (${doc._id})`)
  deps.stdout(`Revisalo y publicalo en: ${siteUrl}/studio/intent/edit/id=${baseId};type=evento`)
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

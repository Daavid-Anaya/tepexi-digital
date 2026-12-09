/**
 * Script: create-evento.mts
 * Crea un evento en Sanity como BORRADOR a partir de un JSON. Nunca publica: se publica desde el Studio.
 *
 * Uso:
 *   node scripts/create-evento.mts <evento.json> [--dry-run]
 *   node scripts/create-evento.mts --list-lugares
 *
 * Requiere en .env.local: NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET y
 * SANITY_API_WRITE_TOKEN (token con rol Editor, distinto del de lectura).
 *
 * Códigos de salida: 0 = listo; 1 = el evento no pasa la validación, está duplicado o el lugar es ambiguo;
 * 2 = uso incorrecto, configuración faltante o error de Sanity.
 */

import { createClient, type SanityClient } from '@sanity/client'
import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Node ejecuta TypeScript de forma nativa, pero exige extensiones en los imports relativos.
// Los módulos de src/lib las omiten (convención de Next), así que se completan con ".ts".
// Además se declaran como ESM: package.json no tiene "type": "module" y Node avisaría al reinterpretarlos.
registerHooks({
  resolve(specifier, context, nextResolve) {
    let result
    try {
      result = nextResolve(specifier, context)
    } catch (error) {
      if (!specifier.startsWith('.') || path.extname(specifier)) throw error
      result = nextResolve(`${specifier}.ts`, context)
    }
    return result.url.endsWith('.ts') && !result.url.includes('/node_modules/')
      ? { ...result, format: 'module-typescript' }
      : result
  },
})

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const draftModule = new URL('../src/lib/evento-draft.ts', import.meta.url).href
const {
  buildEventoDocument,
  findDuplicateEventos,
  findLugar,
  parseEventoInput,
}: typeof import('../src/lib/evento-draft') = await import(draftModule)

const EXIT = { OK: 0, INVALID: 1, ERROR: 2 } as const
const makeKey = () => randomUUID().replaceAll('-', '').slice(0, 12)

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

function sanityClient(): SanityClient {
  const envPath = path.join(ROOT, '.env.local')
  if (existsSync(envPath)) process.loadEnvFile(envPath)

  const missing = ['NEXT_PUBLIC_SANITY_PROJECT_ID', 'NEXT_PUBLIC_SANITY_DATASET', 'SANITY_API_WRITE_TOKEN']
    .filter((name) => !process.env[name])
  if (missing.length) {
    throw new CliError(`Faltan variables en .env.local: ${missing.join(', ')}.`)
  }

  return createClient({
    projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,
    dataset: process.env.NEXT_PUBLIC_SANITY_DATASET,
    token: process.env.SANITY_API_WRITE_TOKEN,
    apiVersion: '2025-03-01',
    useCdn: false,
    // "raw" incluye los borradores, para detectar duplicados que todavía no se publicaron.
    perspective: 'raw',
  })
}

async function fetchLugares(client: SanityClient) {
  return client.fetch<{ _id: string; title: string }[]>(
    '*[_type == "lugar" && !(_id in path("drafts.**")) && defined(title)] | order(title asc) { _id, title }',
  )
}

async function listLugares() {
  const lugares = await fetchLugares(sanityClient())
  console.log(lugares.map((lugar) => `- ${lugar.title}`).join('\n') || '(no hay lugares publicados)')
}

async function createEvento(file: string, dryRun: boolean) {
  const jsonPath = path.resolve(file)
  if (!existsSync(jsonPath)) throw new CliError(`No existe el archivo ${file}.`)

  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(jsonPath, 'utf-8'))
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
  if (imagePath && !existsSync(imagePath)) {
    throw new CliError(`No existe la imagen ${evento.image?.path}.`, EXIT.INVALID)
  }

  const client = sanityClient()

  let lugarId: string | undefined
  let locationText: string | undefined
  if (evento.location && 'lugar' in evento.location) {
    const match = findLugar(await fetchLugares(client), evento.location.lugar)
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

  const existing = await client.fetch<{ _id: string; title: string | null; slug: string | null; date: string | null }[]>(
    '*[_type == "evento"] { _id, title, "slug": slug.current, date }',
  )
  const duplicates = findDuplicateEventos(existing, evento)
  if (duplicates.length) {
    throw new CliError([
      'Ya existe un evento que parece el mismo:',
      ...duplicates.map((item) => `  - ${item.title ?? '(sin título)'} (${item._id}, slug: ${item.slug ?? '-'}, fecha: ${item.date ?? 'semanal'})`),
      'Si es otro evento, cambiá el título o indicá un "slug" distinto.',
    ].join('\n'), EXIT.INVALID)
  }

  const baseId = randomUUID()
  const preview = buildEventoDocument(evento, {
    id: `drafts.${baseId}`,
    makeKey,
    imageAssetId: imagePath ? '(se sube al confirmar)' : undefined,
    lugarId,
    locationText,
  })

  for (const warning of warnings) console.warn(`Aviso: ${warning}`)

  if (dryRun) {
    console.log('Prueba en seco: el evento es válido y no se escribió nada.')
    console.log(JSON.stringify(preview, null, 2))
    return
  }

  let imageAssetId: string | undefined
  if (imagePath) {
    const asset = await client.assets.upload('image', createReadStream(imagePath), { filename: path.basename(imagePath) })
    imageAssetId = asset._id
  }

  const doc = buildEventoDocument(evento, { id: `drafts.${baseId}`, makeKey, imageAssetId, lugarId, locationText })
  await client.create(doc)

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://tepexidigital.com.mx'
  console.log(`Borrador creado: ${doc.title} (${doc._id})`)
  console.log(`Revisalo y publicalo en: ${siteUrl}/studio/intent/edit/id=${baseId};type=evento`)
}

async function main(args: string[]) {
  if (args.length === 1 && args[0] === '--list-lugares') return listLugares()

  const dryRun = args.includes('--dry-run')
  const files = args.filter((arg) => arg !== '--dry-run')
  if (files.length !== 1 || files[0].startsWith('--')) usage()
  return createEvento(files[0], dryRun)
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  if (error instanceof CliError) {
    console.error(error.message)
    process.exit(error.code)
  }
  console.error(`Error de Sanity: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(EXIT.ERROR)
}

/**
 * Línea de comandos de `scripts/create-evento.mts`: crea un evento en Sanity como BORRADOR a partir de un JSON.
 * Nunca publica: se publica desde el Studio. Todo lo que toca el mundo exterior (clientes de Sanity, archivos,
 * salida, entorno) entra por `CliDeps`, así que se prueba con dependencias falsas y sin red.
 *
 * Las piezas que no son de eventos (clientes, variables, subida de imágenes, limpieza, códigos de salida) viven en
 * `draft-cli.ts`.
 *
 * Variables (en `.env.local`): NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET y SANITY_API_READ_TOKEN
 * para leer (`--list-lugares`, lugares, duplicados, `--dry-run`). Una creación real exige además
 * SANITY_API_WRITE_TOKEN (rol Editor), que solo se usa para escribir.
 *
 * Códigos de salida: 0 = listo; 1 = el evento no pasa la validación, está duplicado o el lugar es ambiguo;
 * 2 = uso incorrecto, configuración faltante o error de Sanity (también cuando falla la creación y el borrador no existe).
 */
import {
  CliError,
  EXIT,
  createDraftWithImages,
  describeImage,
  idGenerators,
  loadImage,
  readClientFor,
  readJsonInput,
  requireSanityEnv,
  resolveImagePath,
  runCli,
  writeClientFor,
  type CliDeps as DraftCliDeps,
} from './draft-cli'
import type { ConvertedImage } from './draft-image'
import {
  buildEventoDocument,
  findDuplicateEventos,
  findLugar,
  parseEventoInput,
  type EventoDocument,
  type ExistingEvento,
  type LugarOption,
} from './evento-draft'

export type CliDeps = DraftCliDeps<EventoDocument>

// Sin borradores ni versiones: un lugar a medio editar no es un destino válido para enlazar.
const LUGARES_QUERY =
  '*[_type == "lugar" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && defined(title)] | order(title asc) { _id, title }'
const EVENTOS_QUERY = '*[_type == "evento"] { _id, title, "slug": slug.current, date }'

function usage(): never {
  throw new CliError([
    'Uso:',
    '  node scripts/create-evento.mts <evento.json> [--dry-run]',
    '  node scripts/create-evento.mts --list-lugares',
  ].join('\n'))
}

async function listLugares(deps: CliDeps) {
  requireSanityEnv(deps, { write: false })
  const lugares = await readClientFor(deps).fetch<LugarOption[]>(LUGARES_QUERY)
  deps.stdout(lugares.map((lugar) => `- ${lugar.title}`).join('\n') || '(no hay lugares publicados)')
}

async function createEvento(file: string, dryRun: boolean, deps: CliDeps) {
  const { makeKey, makeId } = idGenerators(deps)

  const { jsonPath, raw } = readJsonInput(deps, file)

  // Validación local primero: no hace falta red ni credenciales para rechazar un evento mal armado.
  const parsed = parseEventoInput(raw, { makeKey })
  if (!parsed.ok) {
    throw new CliError(`El evento no pasa la validación:\n${parsed.errors.map((e) => `  - ${e}`).join('\n')}`, EXIT.INVALID)
  }
  const { evento, warnings } = parsed

  const imagePath = evento.image ? resolveImagePath(deps, jsonPath, evento.image.path) : null

  // Todo lo necesario se pide junto, antes de leer o escribir: el token de escritura solo se exige para escribir.
  requireSanityEnv(deps, { write: !dryRun })
  // La imagen se lee y se convierte antes de consultar a Sanity: un archivo que no se puede convertir se rechaza
  // como entrada inválida.
  const image: ConvertedImage | undefined = imagePath ? await loadImage(deps, imagePath) : undefined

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

  const id = `drafts.${makeId()}`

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

  await createDraftWithImages({
    deps,
    reader,
    writer: writeClientFor(deps),
    id,
    type: 'evento',
    images: image ? [image] : [],
    build: ([imageAssetId]) => buildEventoDocument(evento, { id, makeKey, imageAssetId, lugarId, locationText }),
  })
}

/** Ejecuta la CLI y devuelve el código de salida; no llama a `process.exit` ni imprime fuera de `deps`. */
export function runEventoCli(args: string[], deps: CliDeps): Promise<number> {
  return runCli(deps, async (safe) => {
    if (args.length === 1 && args[0] === '--list-lugares') {
      await listLugares(safe)
      return
    }

    const dryRun = args.includes('--dry-run')
    const files = args.filter((arg) => arg !== '--dry-run')
    if (files.length !== 1 || files[0].startsWith('--')) usage()
    await createEvento(files[0], dryRun, safe)
  })
}

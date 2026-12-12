/**
 * Línea de comandos de `scripts/create-platillo.mts`: crea un platillo (`gastronomia`) en Sanity como BORRADOR a
 * partir de un JSON. Nunca publica: se publica desde el Studio. Todo lo que toca el mundo exterior (clientes de
 * Sanity, archivos, salida, entorno) entra por `CliDeps`, así que se prueba con dependencias falsas y sin red.
 *
 * Es la contraparte de `evento-cli.ts`. Las piezas que no son de platillos (clientes, variables, subida de
 * imágenes, limpieza, códigos de salida) viven en `draft-cli.ts`; la validación y el documento, en `platillo-draft.ts`.
 *
 * Variables (en `.env.local`): NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET y SANITY_API_READ_TOKEN
 * para leer (`--list-categorias`, categorías, duplicados, `--dry-run`). Una creación real exige además
 * SANITY_API_WRITE_TOKEN (rol Editor), que solo se usa para escribir.
 *
 * Códigos de salida: 0 = listo; 1 = el platillo no pasa la validación, está duplicado o la categoría no existe o es
 * ambigua; 2 = uso incorrecto, configuración faltante o error de Sanity (también cuando falla la creación y el
 * borrador no existe).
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
import { findByTitle } from './draft-text'
import {
  buildPlatilloDocument,
  findDuplicatePlatillos,
  listPlatilloImages,
  parsePlatilloInput,
  type ExistingPlatillo,
  type PlatilloDocument,
} from './platillo-draft'

export type CliDeps = DraftCliDeps<PlatilloDocument>

interface CategoriaOption {
  _id: string
  /** El nombre de la categoría (`name`), con la forma que espera `findByTitle`. */
  title: string
}

// Solo las categorías publicadas de gastronomía: sin borradores ni versiones (no son un destino válido para enlazar)
// y con nombre. El campo `name` se expone como `title` para reutilizar la búsqueda por título.
const CATEGORIAS_QUERY =
  '*[_type == "categoria" && type == "gastronomia" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && defined(name)] | order(name asc) { _id, "title": name }'
const PLATILLOS_QUERY = '*[_type == "gastronomia"] { _id, title, "slug": slug.current }'

const NO_CATEGORIAS = '(no hay categorías de gastronomía publicadas)'

function usage(): never {
  throw new CliError([
    'Uso:',
    '  node scripts/create-platillo.mts <platillo.json> [--dry-run]',
    '  node scripts/create-platillo.mts --list-categorias',
  ].join('\n'))
}

async function listCategorias(deps: CliDeps) {
  requireSanityEnv(deps, { write: false })
  const categorias = await readClientFor(deps).fetch<CategoriaOption[]>(CATEGORIAS_QUERY)
  deps.stdout(categorias.map((categoria) => `- ${categoria.title}`).join('\n') || NO_CATEGORIAS)
}

async function createPlatillo(file: string, dryRun: boolean, deps: CliDeps) {
  const { makeKey, makeId } = idGenerators(deps)

  const { jsonPath, raw } = readJsonInput(deps, file)

  // Validación local primero: no hace falta red ni credenciales para rechazar un platillo mal armado.
  const parsed = parsePlatilloInput(raw, { makeKey })
  if (!parsed.ok) {
    throw new CliError(`El platillo no pasa la validación:\n${parsed.errors.map((e) => `  - ${e}`).join('\n')}`, EXIT.INVALID)
  }
  const { platillo, warnings } = parsed

  // Cada archivo se resuelve (y se lee) una sola vez, aunque varias partes del platillo lo usen.
  // Dos rutas escritas distinto ("./a.jpg" y "a.jpg") que llevan al mismo archivo cuentan como una sola imagen.
  const imageRefs = listPlatilloImages(platillo)
  // `uploads` tiene un elemento por archivo distinto: su ruta resuelta y la primera ruta del JSON que lo nombró.
  // `uploadIndexByRef` dice, para cada ruta del JSON, qué elemento de `uploads` le corresponde; se llena para todas
  // las rutas en este mismo bucle, así que más abajo nunca falta una.
  const uploads: { path: string; firstRef: string }[] = []
  const uploadIndexByPath = new Map<string, number>()
  const uploadIndexByRef = new Map<string, number>()
  for (const ref of imageRefs) {
    const imagePath = resolveImagePath(deps, jsonPath, ref)
    let index = uploadIndexByPath.get(imagePath)
    if (index === undefined) {
      index = uploads.length
      uploads.push({ path: imagePath, firstRef: ref })
      uploadIndexByPath.set(imagePath, index)
    }
    uploadIndexByRef.set(ref, index)
  }

  // Todo lo necesario se pide junto, antes de leer o escribir: el token de escritura solo se exige para escribir.
  requireSanityEnv(deps, { write: !dryRun })
  // Las imágenes se leen y se convierten antes de consultar a Sanity: un archivo que no se puede convertir se
  // rechaza como entrada inválida.
  const images: ConvertedImage[] = []
  for (const upload of uploads) images.push(await loadImage(deps, upload.path))

  const reader = readClientFor(deps)

  const categorias = await reader.fetch<CategoriaOption[]>(CATEGORIAS_QUERY)
  const match = findByTitle(categorias, platillo.category)
  if (match.status === 'ambiguous') {
    throw new CliError([
      `"${platillo.category}" coincide con más de una categoría de gastronomía o solo en parte:`,
      ...match.candidates.map((categoria) => `  - ${categoria.title}`),
      'Usá el nombre exacto en "category".',
    ].join('\n'), EXIT.INVALID)
  }
  if (match.status === 'missing') {
    throw new CliError([
      `"${platillo.category}" no es una categoría de gastronomía publicada. Categorías disponibles:`,
      ...(categorias.length ? categorias.map((categoria) => `  - ${categoria.title}`) : [`  ${NO_CATEGORIAS}`]),
      'Usá el nombre exacto en "category"; si falta, creala antes en el Studio.',
    ].join('\n'), EXIT.INVALID)
  }
  const categoryId = match.match._id

  // Este control no es atómico: dos cargas simultáneas pueden crear el mismo platillo dos veces.
  const duplicates = findDuplicatePlatillos(await reader.fetch<ExistingPlatillo[]>(PLATILLOS_QUERY), platillo)
  if (duplicates.length) {
    throw new CliError([
      'Ya existe un platillo que parece el mismo:',
      ...duplicates.map((item) => `  - ${item.title ?? '(sin título)'} (${item._id}, slug: ${item.slug ?? '-'})`),
      'Si es otro platillo, cambiá el título o indicá un "slug" distinto.',
    ].join('\n'), EXIT.INVALID)
  }

  const id = `drafts.${makeId()}`

  for (const warning of warnings) deps.stderr(`Aviso: ${warning}`)

  if (dryRun) {
    const placeholder = '(se sube al confirmar)'
    const preview = buildPlatilloDocument(platillo, {
      id,
      makeKey,
      categoryId,
      imageAssetIds: Object.fromEntries(imageRefs.map((ref) => [ref, placeholder])),
    })
    deps.stdout('Prueba en seco: el platillo es válido y no se escribió nada.')
    deps.stdout(JSON.stringify(preview, null, 2))
    for (const [index, image] of images.entries()) {
      deps.stdout(`${describeImage(image)} — ${uploads[index].firstRef}`)
    }
    return
  }

  await createDraftWithImages({
    deps,
    reader,
    writer: writeClientFor(deps),
    id,
    type: 'gastronomia',
    images,
    build: (assetIds) =>
      buildPlatilloDocument(platillo, {
        id,
        makeKey,
        categoryId,
        imageAssetIds: Object.fromEntries([...uploadIndexByRef].map(([ref, index]) => [ref, assetIds[index]])),
      }),
  })
}

/** Ejecuta la CLI y devuelve el código de salida; no llama a `process.exit` ni imprime fuera de `deps`. */
export function runPlatilloCli(args: string[], deps: CliDeps): Promise<number> {
  return runCli(deps, async (safe) => {
    if (args.length === 1 && args[0] === '--list-categorias') {
      await listCategorias(safe)
      return
    }

    const dryRun = args.includes('--dry-run')
    const files = args.filter((arg) => arg !== '--dry-run')
    if (files.length !== 1 || files[0].startsWith('--')) usage()
    await createPlatillo(files[0], dryRun, safe)
  })
}

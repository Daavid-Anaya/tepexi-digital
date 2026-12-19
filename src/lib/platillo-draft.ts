/**
 * Lógica pura para crear platillos (`gastronomia`) como borrador en Sanity a partir de un JSON.
 * La usa `scripts/create-platillo.mts` (vía `platillo-cli.ts`); no hace red ni lee archivos para poder probarse aislada.
 * Es la contraparte de `evento-draft.ts` y comparte con él las primitivas de `draft-input.ts` y `draft-text.ts`.
 */
import { markdownToPortableText, type PortableBlock } from './draft-markdown'
import { IMAGE_EXTENSIONS, SLUG_PATTERN, isRecord, nonEmptyString, present, unknownKeys } from './draft-input'
import { normalizeName, slugify, type MakeKey } from './draft-text'
import { DISH_TYPES, isDishType, type DishType, type Season } from './gastronomia'

export const INGREDIENT_ICONS = ['utensils', 'flame', 'leaf', 'grain'] as const
export type IngredientIcon = (typeof INGREDIENT_ICONS)[number]

export const PRICE_RANGES = ['$', '$$', '$$$'] as const
export type PriceRange = (typeof PRICE_RANGES)[number]

export const DIFFICULTIES = ['facil', 'medio', 'avanzado'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]

/** Rango de enteros positivos; sin `max` cuando no hay rango (o cuando `max` es igual a `min`). */
export interface PlatilloRange {
  min: number
  max?: number
}

export interface PlatilloImage {
  path: string
  alt: string
}

export interface PlatilloGalleryImage {
  path: string
  alt?: string
  decorative: boolean
}

export interface PlatilloIngredient {
  name: string
  description?: string
  icon?: IngredientIcon
  image?: PlatilloImage
}

export interface PlatilloStep {
  title: string
  description: string
  durationMinutes?: number
}

export interface PlatilloDraft {
  title: string
  slug: string
  /** Nombre de la categoría: el script lo resuelve a una referencia `categoria`. */
  category: string
  introduction?: string
  description?: string
  images: PlatilloGalleryImage[]
  descriptionImage?: PlatilloImage
  keyIngredients: PlatilloIngredient[]
  preparationSteps: PlatilloStep[]
  dishType: DishType[]
  priceRange?: PriceRange
  difficulty?: Difficulty
  origin?: string
  preparationTime?: PlatilloRange
  servings?: PlatilloRange
  season?: Season
  quote?: { text: string; author: string }
  seo?: { metaTitle?: string; metaDescription?: string; ogImageAlt?: string }
}

export type ParseResult =
  | { ok: true; platillo: PlatilloDraft; warnings: string[] }
  | { ok: false; errors: string[] }

interface ParseOptions {
  makeKey: MakeKey
}

const TOP_LEVEL_KEYS = [
  'title',
  'slug',
  'category',
  'introduction',
  'description',
  'images',
  'descriptionImage',
  'keyIngredients',
  'preparationSteps',
  'dishType',
  'priceRange',
  'difficulty',
  'origin',
  'preparationTime',
  'servings',
  'season',
  'quote',
  'seo',
]
const GALLERY_KEYS = ['path', 'alt', 'decorative']
const IMAGE_KEYS = ['path', 'alt']
const INGREDIENT_KEYS = ['name', 'description', 'icon', 'image']
const STEP_KEYS = ['title', 'description', 'durationMinutes']
const RANGE_KEYS = ['min', 'max']
const SEASON_KEYS = ['allYear', 'startMonth', 'endMonth']
const QUOTE_KEYS = ['text', 'author']
const SEO_KEYS = ['metaTitle', 'metaDescription', 'ogImageAlt']
/** Largo máximo de título y descripción SEO: espeja los avisos (`warning`) del Studio en `src/sanity/schemas/gastronomia.ts`. */
// 125: el largo que muestran completo las vistas previas al compartir (igual que el aviso del Studio).
const SEO_LIMITS = { metaTitle: 60, metaDescription: 125 } as const
/** Tarjetas de la cuadrícula de ingredientes: espeja el diseño de `src/components/gastronomia/KeyIngredientsBento.tsx`. */
const GRID_CARDS = 5
/** Posición (desde 1) de la tarjeta de tipo imagen en esa cuadrícula: la 4.ª usa la imagen del ingrediente. */
const IMAGE_CARD = 4
/** Largo máximo del slug: espeja `slug.options.maxLength` del schema de gastronomía (`slugify` también recorta a 96). */
const SLUG_MAX_LENGTH = 96

const PATH_REQUIRED = 'es obligatorio (ruta del archivo)'
const PATH_EXTENSION = 'debe ser .jpg, .jpeg, .png o .webp'

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
}

function isMonth(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12
}

function checkPath(source: Record<string, unknown>, at: string, errors: string[]): string | null {
  const path = nonEmptyString(source.path)
  if (!path) errors.push(`"${at}.path" ${PATH_REQUIRED}.`)
  else if (!IMAGE_EXTENSIONS.test(path)) errors.push(`"${at}.path" ${PATH_EXTENSION}.`)
  return path && IMAGE_EXTENSIONS.test(path) ? path : null
}

/** Imagen con `path` y `alt` obligatorios (imagen de descripción e imagen de ingrediente). */
function parseImage(value: unknown, at: string, errors: string[]): PlatilloImage | undefined {
  if (!isRecord(value)) {
    errors.push(`"${at}" debe ser un objeto con "path" y "alt".`)
    return undefined
  }
  errors.push(...unknownKeys(value, IMAGE_KEYS, `${at}.`))
  const path = checkPath(value, at, errors)
  const alt = nonEmptyString(value.alt)
  if (!alt) errors.push(`"${at}.alt" es obligatorio (texto alternativo).`)
  return path && alt ? { path, alt } : undefined
}

function parseGallery(value: unknown, errors: string[]): PlatilloGalleryImage[] {
  if (!Array.isArray(value)) {
    errors.push('"images" debe ser una lista.')
    return []
  }
  const images: PlatilloGalleryImage[] = []
  value.forEach((item, index) => {
    const at = `images[${index}]`
    if (!isRecord(item)) {
      errors.push(`"${at}" debe ser un objeto.`)
      return
    }
    errors.push(...unknownKeys(item, GALLERY_KEYS, `${at}.`))
    const path = checkPath(item, at, errors)

    let decorative = false
    let valid = true
    if (present(item, 'decorative')) {
      if (typeof item.decorative === 'boolean') decorative = item.decorative
      else {
        errors.push(`"${at}.decorative" debe ser true o false.`)
        valid = false
      }
    }

    let alt: string | undefined
    if (present(item, 'alt') && typeof item.alt !== 'string') {
      errors.push(`"${at}.alt" debe ser texto.`)
      valid = false
    } else {
      alt = nonEmptyString(item.alt) ?? undefined
      if (!alt && !decorative && valid) {
        errors.push(`"${at}" necesita "alt" (texto alternativo) o "decorative": true.`)
        valid = false
      }
    }

    if (path && valid) images.push({ path, ...(alt ? { alt } : {}), decorative })
  })
  return images
}

function parseIngredients(value: unknown, errors: string[]): PlatilloIngredient[] {
  if (!Array.isArray(value)) {
    errors.push('"keyIngredients" debe ser una lista.')
    return []
  }
  const ingredients: PlatilloIngredient[] = []
  value.forEach((item, index) => {
    const at = `keyIngredients[${index}]`
    if (!isRecord(item)) {
      errors.push(`"${at}" debe ser un objeto.`)
      return
    }
    errors.push(...unknownKeys(item, INGREDIENT_KEYS, `${at}.`))
    const name = nonEmptyString(item.name)
    if (!name) errors.push(`"${at}.name" es obligatorio.`)

    let description: string | undefined
    if (present(item, 'description')) {
      description = nonEmptyString(item.description) ?? undefined
      if (!description) errors.push(`"${at}.description" debe ser texto.`)
    }

    let icon: IngredientIcon | undefined
    if (present(item, 'icon')) {
      const found = INGREDIENT_ICONS.find((candidate) => candidate === item.icon)
      if (found) icon = found
      else errors.push(`"${at}.icon" debe ser uno de: ${INGREDIENT_ICONS.join(', ')}.`)
    }

    const image = present(item, 'image') ? parseImage(item.image, `${at}.image`, errors) : undefined
    if (name) {
      ingredients.push({
        name,
        ...(description ? { description } : {}),
        ...(icon ? { icon } : {}),
        ...(image ? { image } : {}),
      })
    }
  })
  return ingredients
}

function parseSteps(value: unknown, errors: string[]): PlatilloStep[] {
  if (!Array.isArray(value)) {
    errors.push('"preparationSteps" debe ser una lista.')
    return []
  }
  const steps: PlatilloStep[] = []
  value.forEach((item, index) => {
    const at = `preparationSteps[${index}]`
    if (!isRecord(item)) {
      errors.push(`"${at}" debe ser un objeto.`)
      return
    }
    errors.push(...unknownKeys(item, STEP_KEYS, `${at}.`))
    const title = nonEmptyString(item.title)
    const description = nonEmptyString(item.description)
    if (!title) errors.push(`"${at}.title" es obligatorio.`)
    if (!description) errors.push(`"${at}.description" es obligatorio.`)

    let durationMinutes: number | undefined
    let validDuration = true
    if (present(item, 'durationMinutes')) {
      if (isPositiveInteger(item.durationMinutes)) durationMinutes = item.durationMinutes
      else {
        errors.push(`"${at}.durationMinutes" debe ser un entero positivo (minutos).`)
        validDuration = false
      }
    }
    if (title && description && validDuration) {
      steps.push({ title, description, ...(durationMinutes ? { durationMinutes } : {}) })
    }
  })
  return steps
}

function parseDishTypes(value: unknown, errors: string[]): DishType[] {
  if (!Array.isArray(value)) {
    errors.push('"dishType" debe ser una lista.')
    return []
  }
  const unknown = value.filter((item) => !isDishType(item)).map(String)
  if (unknown.length) {
    const valid = DISH_TYPES.map((type) => type.value).join(', ')
    errors.push(`"dishType" tiene valores desconocidos: ${[...new Set(unknown)].join(', ')}. Valores válidos: ${valid}.`)
    return []
  }
  return [...new Set(value as DishType[])]
}

function parseRange(value: unknown, at: string, errors: string[]): PlatilloRange | undefined {
  if (!isRecord(value)) {
    errors.push(`"${at}" debe ser un objeto { "min", "max" }.`)
    return undefined
  }
  errors.push(...unknownKeys(value, RANGE_KEYS, `${at}.`))

  let min: number | undefined
  if (!present(value, 'min')) errors.push(`Falta "${at}.min".`)
  else if (!isPositiveInteger(value.min)) errors.push(`"${at}.min" debe ser un entero positivo.`)
  else min = value.min

  let max: number | undefined
  let validMax = true
  if (present(value, 'max')) {
    if (!isPositiveInteger(value.max)) {
      errors.push(`"${at}.max" debe ser un entero positivo.`)
      validMax = false
    } else if (min !== undefined && value.max < min) {
      errors.push(`"${at}.max" no puede ser menor que "min".`)
      validMax = false
    } else {
      max = value.max
    }
  }

  if (min === undefined || !validMax) return undefined
  return max !== undefined && max > min ? { min, max } : { min }
}

function parseSeason(value: unknown, errors: string[]): Season | undefined {
  if (!isRecord(value)) {
    errors.push('"season" debe ser { "allYear": true } o { "startMonth", "endMonth" }.')
    return undefined
  }
  errors.push(...unknownKeys(value, SEASON_KEYS, 'season.'))
  if (present(value, 'allYear') && typeof value.allYear !== 'boolean') {
    errors.push('"season.allYear" debe ser true o false.')
    return undefined
  }

  const hasStart = present(value, 'startMonth')
  const hasEnd = present(value, 'endMonth')
  if (value.allYear === true) {
    if (hasStart || hasEnd) {
      errors.push('"season" no puede combinar "allYear" con "startMonth" o "endMonth".')
      return undefined
    }
    return { allYear: true }
  }
  if (!hasStart && !hasEnd) {
    errors.push('"season" necesita "allYear": true o "startMonth" y "endMonth".')
    return undefined
  }

  let valid = true
  for (const key of ['startMonth', 'endMonth'] as const) {
    if (!present(value, key)) {
      errors.push(`Falta "season.${key}".`)
      valid = false
    } else if (!isMonth(value[key])) {
      errors.push(`"season.${key}" debe ser un entero de 1 a 12.`)
      valid = false
    }
  }
  return valid ? { allYear: false, startMonth: value.startMonth as number, endMonth: value.endMonth as number } : undefined
}

function parseQuote(value: unknown, errors: string[]): PlatilloDraft['quote'] {
  if (!isRecord(value)) {
    errors.push('"quote" debe ser un objeto { "text", "author" }.')
    return undefined
  }
  errors.push(...unknownKeys(value, QUOTE_KEYS, 'quote.'))
  const text = nonEmptyString(value.text)
  const author = nonEmptyString(value.author)
  if (!text) errors.push('"quote.text" es obligatorio.')
  if (!author) errors.push('"quote.author" es obligatorio.')
  return text && author ? { text, author } : undefined
}

function parseSeo(value: unknown, hasGallery: boolean, errors: string[], warnings: string[]): PlatilloDraft['seo'] {
  if (!isRecord(value)) {
    errors.push('"seo" debe ser un objeto.')
    return undefined
  }
  errors.push(...unknownKeys(value, SEO_KEYS, 'seo.'))
  const seo: NonNullable<PlatilloDraft['seo']> = {}
  for (const key of SEO_KEYS as (keyof NonNullable<PlatilloDraft['seo']>)[]) {
    if (!present(value, key)) continue
    const text = nonEmptyString(value[key])
    if (!text) {
      errors.push(`"seo.${key}" debe ser texto.`)
      continue
    }
    if (key === 'ogImageAlt' && !hasGallery) {
      errors.push('"seo.ogImageAlt" necesita al menos una imagen en "images": es el texto alternativo de la imagen para redes.')
      continue
    }
    seo[key] = text
    if (key !== 'ogImageAlt' && text.length > SEO_LIMITS[key]) {
      warnings.push(`seo.${key} tiene ${text.length} caracteres; se recomiendan ${SEO_LIMITS[key]} como máximo.`)
    }
  }
  return Object.keys(seo).length ? seo : undefined
}

function parseMarkdownField(raw: Record<string, unknown>, field: 'introduction' | 'description', makeKey: MakeKey, errors: string[]): string | undefined {
  if (!present(raw, field)) return undefined
  const text = nonEmptyString(raw[field])
  if (!text) {
    errors.push(`"${field}" debe ser texto.`)
    return undefined
  }
  // Solo valida: el resultado se descarta y las claves reales se generan al armar el documento.
  const converted = markdownToPortableText(text, makeKey)
  if (!converted.ok) errors.push(...converted.errors.map((error) => `"${field}": ${error}`))
  return text
}

/** Valida y normaliza el JSON de entrada. Junta todos los errores para corregirlos de una vez. */
export function parsePlatilloInput(raw: unknown, { makeKey }: ParseOptions): ParseResult {
  if (!isRecord(raw)) return { ok: false, errors: ['El platillo debe ser un objeto JSON.'] }

  const errors = unknownKeys(raw, TOP_LEVEL_KEYS)
  const warnings: string[] = []
  const seoWarnings: string[] = []

  const title = nonEmptyString(raw.title)?.replace(/\s+/g, ' ') ?? null
  if (!title) errors.push('Falta "title".')

  let slug = title ? slugify(title) : ''
  if (present(raw, 'slug')) {
    const custom = typeof raw.slug === 'string' ? raw.slug.trim() : ''
    if (!SLUG_PATTERN.test(custom) || custom.length > SLUG_MAX_LENGTH) {
      errors.push('"slug" solo admite minúsculas, números y guiones (ej. mole-de-caderas).')
    } else {
      slug = custom
    }
  }
  if (title && !slug) errors.push('El título no genera un slug válido; indicá "slug".')

  let category: string | null = null
  if (!present(raw, 'category') || raw.category === '') errors.push('Falta "category" (nombre de la categoría).')
  else {
    category = nonEmptyString(raw.category)
    if (!category) errors.push('"category" debe ser el nombre de la categoría (texto).')
  }

  const introduction = parseMarkdownField(raw, 'introduction', makeKey, errors)
  const description = parseMarkdownField(raw, 'description', makeKey, errors)

  const images = present(raw, 'images') ? parseGallery(raw.images, errors) : []
  const descriptionImage = present(raw, 'descriptionImage') ? parseImage(raw.descriptionImage, 'descriptionImage', errors) : undefined
  const keyIngredients = present(raw, 'keyIngredients') ? parseIngredients(raw.keyIngredients, errors) : []
  const preparationSteps = present(raw, 'preparationSteps') ? parseSteps(raw.preparationSteps, errors) : []
  const dishType = present(raw, 'dishType') ? parseDishTypes(raw.dishType, errors) : []

  let priceRange: PriceRange | undefined
  if (present(raw, 'priceRange')) {
    priceRange = PRICE_RANGES.find((candidate) => candidate === raw.priceRange)
    if (!priceRange) errors.push('"priceRange" debe ser "$", "$$" o "$$$".')
  }
  let difficulty: Difficulty | undefined
  if (present(raw, 'difficulty')) {
    difficulty = DIFFICULTIES.find((candidate) => candidate === raw.difficulty)
    if (!difficulty) errors.push('"difficulty" debe ser "facil", "medio" o "avanzado".')
  }
  let origin: string | undefined
  if (present(raw, 'origin')) {
    origin = nonEmptyString(raw.origin) ?? undefined
    if (!origin) errors.push('"origin" debe ser texto.')
  }

  const preparationTime = present(raw, 'preparationTime') ? parseRange(raw.preparationTime, 'preparationTime', errors) : undefined
  const servings = present(raw, 'servings') ? parseRange(raw.servings, 'servings', errors) : undefined
  const season = present(raw, 'season') ? parseSeason(raw.season, errors) : undefined
  const quote = present(raw, 'quote') ? parseQuote(raw.quote, errors) : undefined
  const seo = present(raw, 'seo')
    ? parseSeo(raw.seo, Array.isArray(raw.images) && raw.images.length > 0, errors, seoWarnings)
    : undefined

  if (errors.length || !title || !category) return { ok: false, errors }

  if (!images.length) warnings.push('Sin imágenes: la galería del platillo quedará vacía.')
  if (keyIngredients.length !== GRID_CARDS) {
    const count = keyIngredients.length
    warnings.push(
      `Hay ${count} ${count === 1 ? 'ingrediente clave' : 'ingredientes clave'}; la cuadrícula de la página espera ${GRID_CARDS} tarjetas.`,
    )
  }
  const imageCard = keyIngredients[IMAGE_CARD - 1]
  if (imageCard && !imageCard.image) {
    warnings.push(`El ingrediente ${IMAGE_CARD} ("${imageCard.name}") no tiene imagen; la tarjeta ${IMAGE_CARD} de la cuadrícula es de tipo imagen.`)
  }
  warnings.push(...seoWarnings)
  if (images[0] && !images[0].alt && !seo?.ogImageAlt) {
    warnings.push('La primera imagen es decorativa y no hay "seo.ogImageAlt": no se generará la imagen para redes.')
  }

  return {
    ok: true,
    warnings,
    platillo: {
      title,
      slug,
      category,
      ...(introduction ? { introduction } : {}),
      ...(description ? { description } : {}),
      images,
      ...(descriptionImage ? { descriptionImage } : {}),
      keyIngredients,
      preparationSteps,
      dishType,
      ...(priceRange ? { priceRange } : {}),
      ...(difficulty ? { difficulty } : {}),
      ...(origin ? { origin } : {}),
      ...(preparationTime ? { preparationTime } : {}),
      ...(servings ? { servings } : {}),
      ...(season ? { season } : {}),
      ...(quote ? { quote } : {}),
      ...(seo ? { seo } : {}),
    },
  }
}

/**
 * Rutas de todas las imágenes del platillo, sin repetir y en orden estable: galería, imagen de descripción e
 * imágenes de ingredientes. El script sube cada archivo una sola vez.
 */
export function listPlatilloImages(platillo: PlatilloDraft): string[] {
  const paths = [
    ...platillo.images.map((image) => image.path),
    ...(platillo.descriptionImage ? [platillo.descriptionImage.path] : []),
    ...platillo.keyIngredients.flatMap((ingredient) => (ingredient.image ? [ingredient.image.path] : [])),
  ]
  return [...new Set(paths)]
}

export interface ExistingPlatillo {
  _id: string
  title: string | null
  slug: string | null
}

/** Mismo slug, o mismo título sin importar acentos, mayúsculas ni espacios repetidos. */
export function findDuplicatePlatillos<T extends ExistingPlatillo>(existing: T[], platillo: PlatilloDraft): T[] {
  const title = normalizeName(platillo.title)
  return existing.filter((item) => item.slug === platillo.slug || (!!item.title && normalizeName(item.title) === title))
}

interface BuildOptions {
  id: string
  makeKey: MakeKey
  categoryId: string
  /** `path` de cada imagen → id del asset subido (o un marcador en la prueba en seco). */
  imageAssetIds: Record<string, string>
}

interface Reference {
  _type: 'reference'
  _ref: string
}

interface ImageValue {
  _type: 'image'
  asset: Reference
  alt: string
}

export interface PlatilloDocument {
  _id: string
  _type: 'gastronomia'
  title: string
  slug: { _type: 'slug'; current: string }
  category: Reference
  introduction?: PortableBlock[]
  description?: PortableBlock[]
  images?: { _type: 'image'; _key: string; asset: Reference; alt?: string; isDecorative: boolean }[]
  descriptionImage?: ImageValue
  keyIngredients?: { _key: string; name: string; description?: string; icon?: IngredientIcon; image?: ImageValue }[]
  preparationSteps?: { _key: string; title: string; description: string; duration?: number }[]
  dishType?: DishType[]
  priceRange?: PriceRange
  difficulty?: Difficulty
  origin?: string
  preparationTime?: PlatilloRange
  servings?: PlatilloRange
  season?: Season
  quote?: { text: string; author: string }
  seo?: { metaTitle?: string; metaDescription?: string; ogImage?: ImageValue }
}

/** Arma el documento de Sanity. Solo acepta ids de borrador: este flujo nunca publica. */
export function buildPlatilloDocument(platillo: PlatilloDraft, options: BuildOptions): PlatilloDocument {
  if (!options.id.startsWith('drafts.')) throw new Error('El id debe empezar con "drafts."')

  const assetRef = (path: string): Reference => {
    const id = options.imageAssetIds[path]
    if (!id) throw new Error(`Falta el asset de la imagen "${path}".`)
    return { _type: 'reference', _ref: id }
  }
  const toBlocks = (field: 'introduction' | 'description'): PortableBlock[] | undefined => {
    const text = platillo[field]
    if (!text) return undefined
    const converted = markdownToPortableText(text, options.makeKey)
    if (!converted.ok) throw new Error(`"${field}" no es válido:\n${converted.errors.join('\n')}`)
    return converted.blocks
  }

  const introduction = toBlocks('introduction')
  const description = toBlocks('description')

  const images = platillo.images.map((image) => ({
    _type: 'image' as const,
    _key: options.makeKey(),
    asset: assetRef(image.path),
    ...(image.alt ? { alt: image.alt } : {}),
    isDecorative: image.decorative,
  }))

  const descriptionImage = platillo.descriptionImage
    ? { _type: 'image' as const, asset: assetRef(platillo.descriptionImage.path), alt: platillo.descriptionImage.alt }
    : undefined

  const keyIngredients = platillo.keyIngredients.map((ingredient) => ({
    _key: options.makeKey(),
    name: ingredient.name,
    ...(ingredient.description ? { description: ingredient.description } : {}),
    ...(ingredient.icon ? { icon: ingredient.icon } : {}),
    ...(ingredient.image
      ? { image: { _type: 'image' as const, asset: assetRef(ingredient.image.path), alt: ingredient.image.alt } }
      : {}),
  }))

  const preparationSteps = platillo.preparationSteps.map((step) => ({
    _key: options.makeKey(),
    title: step.title,
    description: step.description,
    ...(step.durationMinutes ? { duration: step.durationMinutes } : {}),
  }))

  // La imagen para redes es el mismo asset que la primera imagen de la galería: no hay una segunda subida.
  const { ogImageAlt, ...seoFields } = platillo.seo ?? {}
  const first = images[0]
  const ogAlt = ogImageAlt ?? first?.alt
  const seo = {
    ...seoFields,
    ...(first && ogAlt ? { ogImage: { _type: 'image' as const, asset: first.asset, alt: ogAlt } } : {}),
  }

  return {
    _id: options.id,
    _type: 'gastronomia',
    title: platillo.title,
    slug: { _type: 'slug', current: platillo.slug },
    category: { _type: 'reference', _ref: options.categoryId },
    ...(introduction ? { introduction } : {}),
    ...(description ? { description } : {}),
    ...(images.length ? { images } : {}),
    ...(descriptionImage ? { descriptionImage } : {}),
    ...(keyIngredients.length ? { keyIngredients } : {}),
    ...(preparationSteps.length ? { preparationSteps } : {}),
    ...(platillo.dishType.length ? { dishType: platillo.dishType } : {}),
    ...(platillo.priceRange ? { priceRange: platillo.priceRange } : {}),
    ...(platillo.difficulty ? { difficulty: platillo.difficulty } : {}),
    ...(platillo.origin ? { origin: platillo.origin } : {}),
    ...(platillo.preparationTime ? { preparationTime: platillo.preparationTime } : {}),
    ...(platillo.servings ? { servings: platillo.servings } : {}),
    ...(platillo.season ? { season: platillo.season } : {}),
    ...(platillo.quote ? { quote: platillo.quote } : {}),
    ...(Object.keys(seo).length ? { seo } : {}),
  }
}

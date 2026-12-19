import type { Metadata } from 'next'
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, SITE_URL } from '@/lib/constants'

interface SlugEntityForMeta {
  ogImageAlt?: string | null
  ogImageUrl?: string | null
  primaryImageAlt?: string | null
  primaryImageUrl?: string | null
  title?: string | null
  seo?: {
    metaTitle?: string | null
    metaDescription?: string | null
    ogImageUrl?: string | null
    ogImageAlt?: string | null
  } | null
}

/** Largo máximo de un título para que Google y las vistas previas al compartir no lo recorten. */
export const SOCIAL_TITLE_MAX = 60
/** Largo máximo de una descripción para que las vistas previas la muestren completa, sobre todo en móvil. */
export const SOCIAL_DESCRIPTION_MAX = 125

export interface StaticMetadataOptions {
  description: string
  path: string
  title: string
  /** Muestra el título tal cual, sin la plantilla `| siteName` del layout raíz. */
  absoluteTitle?: boolean
}

export interface SiteMetadataDefaults {
  siteName: string
  seoDefaults?: {
    ogImageUrl?: string | null
    ogImageAlt?: string | null
  } | null
}

interface SlugMetadataOptions {
  globalOgImage?: {
    alt?: string | null
    url?: string | null
  } | null
  /** Nombre del sitio para `og:site_name`; se omite si no se pasa. */
  siteName?: string | null
}

const FALLBACK_PLACE = 'en Tepexi de Rodríguez, Puebla.'

function charLength(text: string): number {
  return [...text].length
}

/** Recorta el texto en el último espacio que entra en `max` caracteres, sin cortar palabras. */
function truncateAtWord(text: string, max: number): string {
  const chars = [...text]
  if (chars.length <= max) return text
  const cut = chars.slice(0, max + 1).join('')
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : chars.slice(0, max).join('')).replace(/[\s,.;:—-]+$/, '')
}

/**
 * Descripción de respaldo para un detalle sin `metaDescription`: la frase completa si entra en
 * SOCIAL_DESCRIPTION_MAX; si no, «{título} en Tepexi de Rodríguez, Puebla.», recortando el título si hace falta.
 */
function resolveFallbackDescription(pathPrefix: string, title: string): string {
  const contextual = contextualDescription(pathPrefix, title)
  if (charLength(contextual) <= SOCIAL_DESCRIPTION_MAX) return contextual

  // Si el título ya nombra el municipio, no se repite: «Mercado Municipal de Tepexi de Rodríguez, Puebla.»
  const short = title.includes('Tepexi de Rodríguez') ? `${title}, Puebla.` : `${title} ${FALLBACK_PLACE}`
  if (charLength(short) <= SOCIAL_DESCRIPTION_MAX) return short

  // Lugar para el título: el máximo menos «… » y la frase del lugar.
  const room = SOCIAL_DESCRIPTION_MAX - charLength(FALLBACK_PLACE) - 2
  return `${truncateAtWord(title, room)}… ${FALLBACK_PLACE}`
}

function contextualDescription(pathPrefix: string, title: string): string {
  switch (pathPrefix) {
    case 'agenda':
      return `${title} en la agenda de Tepexi de Rodríguez, Puebla: fecha, lugar y detalles para planear tu visita.`
    case 'lugares':
      return `${title}, atractivo turístico de Tepexi de Rodríguez, Puebla: ubicación, recomendaciones y cómo visitarlo.`
    case 'gastronomia':
      return `${title}, gastronomía típica de Tepexi de Rodríguez, Puebla: origen, sabores y recomendaciones.`
    case 'servicios':
      return `${title}, servicio para tu visita a Tepexi de Rodríguez, Puebla: ubicación, horarios y datos prácticos.`
    default:
      return `${title} ${FALLBACK_PLACE}`
  }
}

function resolveImage(
  entity: SlugEntityForMeta,
  options?: SlugMetadataOptions,
): { alt: string; url: string } | null {
  const url = entity.seo?.ogImageUrl ?? entity.ogImageUrl ?? entity.primaryImageUrl ?? options?.globalOgImage?.url ?? null
  if (!url) return null

  return {
    url,
    alt:
      entity.seo?.ogImageAlt ??
      entity.ogImageAlt ??
      entity.primaryImageAlt ??
      options?.globalOgImage?.alt ??
      entity.title ??
      'Tepexi Digital',
  }
}

/**
 * Arma los metadatos de una página fija con su propia tarjeta de Open Graph y de Twitter.
 * Next.js reemplaza completos los objetos `openGraph` y `twitter` del layout raíz,
 * por eso acá se repiten el nombre del sitio, el idioma y la imagen por defecto.
 */
export function buildStaticPageMetadata(
  { title, description, path, absoluteTitle = false }: StaticMetadataOptions,
  site: SiteMetadataDefaults,
): Metadata {
  const socialTitle = absoluteTitle ? title : `${title} | ${site.siteName}`
  const imageUrl = site.seoDefaults?.ogImageUrl ?? null
  const imageAlt = site.seoDefaults?.ogImageAlt ?? site.siteName

  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: socialTitle,
      description,
      url: `${SITE_URL}${path}`,
      siteName: site.siteName,
      locale: 'es_MX',
      type: 'website',
      ...(imageUrl && {
        images: [{ url: imageUrl, width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: imageAlt }],
      }),
    },
    twitter: {
      card: imageUrl ? 'summary_large_image' : 'summary',
      title: socialTitle,
      description,
      ...(imageUrl && { images: [{ url: imageUrl, alt: imageAlt }] }),
    },
  }
}

/**
 * Construye Metadata consistente para cualquier página de detalle/slug.
 */
export function buildSlugMetadata(
  slug: string,
  pathPrefix: string,
  entity: SlugEntityForMeta | null,
  fallbackTitle: string,
  options?: SlugMetadataOptions,
): Metadata {
  if (!entity) return { title: `${fallbackTitle} no encontrado` }

  const metaTitle = entity.seo?.metaTitle ?? null
  const title = metaTitle ?? entity.title ?? fallbackTitle
  const description = entity.seo?.metaDescription ?? resolveFallbackDescription(pathPrefix, entity.title ?? fallbackTitle)
  const canonicalPath = `/${pathPrefix}/${slug}`
  const absoluteUrl = `${SITE_URL}${canonicalPath}`
  const image = resolveImage(entity, options)

  return {
    // El metaTitle de Sanity ya está escrito para los buscadores: no se le agrega la plantilla `| siteName`.
    title: metaTitle ? { absolute: metaTitle } : title,
    description,
    alternates: { canonical: canonicalPath },
    openGraph: {
      title,
      description,
      url: absoluteUrl,
      ...(options?.siteName && { siteName: options.siteName }),
      locale: 'es_MX',
      type: 'website',
      ...(image && {
        images: [{ url: image.url, width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: image.alt }],
      }),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(image && {
        images: [{ url: image.url, alt: image.alt }],
      }),
    },
  }
}

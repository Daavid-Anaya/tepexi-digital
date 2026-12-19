import { describe, expect, it } from 'vitest'
import {
  buildSlugMetadata,
  buildStaticPageMetadata,
  SOCIAL_DESCRIPTION_MAX,
  SOCIAL_TITLE_MAX,
} from '@/lib/metadata'
import { STATIC_PAGE_SEO } from '@/lib/static-page-seo'
import { buildBreadcrumbJsonLd, buildEventJsonLd, buildTouristAttractionJsonLd } from '@/lib/structured-data'

describe('metadata helpers', () => {
  it('uses SEO OG image first, then entity image, then global image fallback', () => {
    const withSeoImage = buildSlugMetadata(
      'feria-de-tepexi',
      'agenda',
      {
        title: 'Feria de Tepexi',
        seo: {
          metaTitle: null,
          metaDescription: null,
          ogImageUrl: 'https://cdn.example.com/seo-image.jpg',
          ogImageAlt: 'SEO image alt',
        },
        primaryImageUrl: 'https://cdn.example.com/entity-image.jpg',
        primaryImageAlt: 'Entity image alt',
      },
      'Evento',
      {
        globalOgImage: {
          url: 'https://cdn.example.com/default-og.jpg',
          alt: 'Default og alt',
        },
      },
    )

    const withEntityImage = buildSlugMetadata(
      'feria-de-tepexi',
      'agenda',
      {
        title: 'Feria de Tepexi',
        seo: {
          metaTitle: null,
          metaDescription: null,
          ogImageUrl: null,
          ogImageAlt: null,
        },
        primaryImageUrl: 'https://cdn.example.com/entity-image.jpg',
        primaryImageAlt: 'Entity image alt',
      },
      'Evento',
      {
        globalOgImage: {
          url: 'https://cdn.example.com/default-og.jpg',
          alt: 'Default og alt',
        },
      },
    )

    const withGlobalImage = buildSlugMetadata(
      'feria-de-tepexi',
      'agenda',
      {
        title: 'Feria de Tepexi',
        seo: {
          metaTitle: null,
          metaDescription: null,
          ogImageUrl: null,
          ogImageAlt: null,
        },
        primaryImageUrl: null,
        primaryImageAlt: null,
      },
      'Evento',
      {
        globalOgImage: {
          url: 'https://cdn.example.com/default-og.jpg',
          alt: 'Default og alt',
        },
      },
    )

    expect(withSeoImage.openGraph?.images).toEqual([
      {
        url: 'https://cdn.example.com/seo-image.jpg',
        width: 1200,
        height: 630,
        alt: 'SEO image alt',
      },
    ])
    expect(withEntityImage.openGraph?.images).toEqual([
      {
        url: 'https://cdn.example.com/entity-image.jpg',
        width: 1200,
        height: 630,
        alt: 'Entity image alt',
      },
    ])
    expect(withGlobalImage.openGraph?.images).toEqual([
      {
        url: 'https://cdn.example.com/default-og.jpg',
        width: 1200,
        height: 630,
        alt: 'Default og alt',
      },
    ])
  })

  it('supports legacy top-level Open Graph image fields for existing detail pages', () => {
    const metadata = buildSlugMetadata(
      'feria-de-tepexi',
      'agenda',
      {
        title: 'Feria de Tepexi',
        ogImageUrl: 'https://cdn.example.com/top-level-og.jpg',
        ogImageAlt: 'Top-level OG alt',
        seo: null,
        primaryImageUrl: 'https://cdn.example.com/entity-image.jpg',
        primaryImageAlt: 'Entity image alt',
      },
      'Evento',
    )

    expect(metadata.openGraph?.images).toEqual([
      {
        url: 'https://cdn.example.com/top-level-og.jpg',
        width: 1200,
        height: 630,
        alt: 'Top-level OG alt',
      },
    ])
    expect((metadata.twitter as { images?: Array<{ url: string; alt: string }> } | undefined)?.images).toEqual([
      { url: 'https://cdn.example.com/top-level-og.jpg', alt: 'Top-level OG alt' },
    ])
  })

  it.each([
    ['lugares', 'Lugar turístico'],
    ['gastronomia', 'Gastronomía'],
  ])('uses the primary image on %s detail pages when the SEO Open Graph image is null', (pathPrefix, fallbackTitle) => {
    const primaryUrl = 'https://cdn.example.com/primary.jpg?w=1200&q=80&auto=format&fit=max'
    const metadata = buildSlugMetadata(
      'detalle',
      pathPrefix,
      {
        title: 'Detalle',
        seo: { metaTitle: null, metaDescription: null, ogImageUrl: null, ogImageAlt: null },
        primaryImageUrl: primaryUrl,
        primaryImageAlt: 'Primary alt',
      },
      fallbackTitle,
    )

    expect(metadata.openGraph?.images).toEqual([{ url: primaryUrl, width: 1200, height: 630, alt: 'Primary alt' }])
  })

  it('uses the SEO Open Graph image URL as given, without appending a query string', () => {
    const ogUrl = 'https://cdn.example.com/og.jpg?w=1200&h=630&fit=crop&crop=center&fm=jpg&q=80'
    const metadata = buildSlugMetadata(
      'detalle',
      'lugares',
      {
        title: 'Detalle',
        seo: { metaTitle: null, metaDescription: null, ogImageUrl: ogUrl, ogImageAlt: 'OG alt' },
        primaryImageUrl: 'https://cdn.example.com/primary.jpg',
        primaryImageAlt: 'Primary alt',
      },
      'Lugar turístico',
    )

    expect(metadata.openGraph?.images).toEqual([{ url: ogUrl, width: 1200, height: 630, alt: 'OG alt' }])
    expect((metadata.twitter as { images?: Array<{ url: string; alt: string }> } | undefined)?.images).toEqual([
      { url: ogUrl, alt: 'OG alt' },
    ])
  })

  it('creates contextual fallback descriptions and twitter metadata', () => {
    const metadata = buildSlugMetadata(
      'huellas-de-dinosaurio',
      'lugares',
      {
        title: 'Huellas de Dinosaurio',
        seo: null,
        primaryImageUrl: null,
        primaryImageAlt: null,
      },
      'Lugar turístico',
    )

    expect(metadata.description).toContain('Tepexi de Rodríguez, Puebla')
    expect((metadata.twitter as { card?: string } | undefined)?.card).toBe('summary')
    expect(metadata.alternates?.canonical).toBe('/lugares/huellas-de-dinosaurio')
  })
})

const PRODUCTION_SITE = {
  siteName: 'Tepexi de Rodríguez Digital',
  seoDefaults: {
    ogImageUrl: 'https://cdn.example.com/default-og.jpg',
    ogImageAlt: 'Default og alt',
  },
}

describe('static page metadata', () => {
  it('gives each fixed page its own Open Graph and Twitter card with the site image', () => {
    const metadata = buildStaticPageMetadata(STATIC_PAGE_SEO.lugares, PRODUCTION_SITE)

    expect(metadata.title).toBe('Lugares Turísticos')
    expect(metadata.alternates?.canonical).toBe('/lugares')
    expect(metadata.openGraph).toEqual({
      title: 'Lugares Turísticos | Tepexi de Rodríguez Digital',
      description: STATIC_PAGE_SEO.lugares.description,
      url: 'https://tepexidigital.com.mx/lugares',
      siteName: 'Tepexi de Rodríguez Digital',
      locale: 'es_MX',
      type: 'website',
      images: [{ url: 'https://cdn.example.com/default-og.jpg', width: 1200, height: 630, alt: 'Default og alt' }],
    })
    expect(metadata.twitter).toEqual({
      card: 'summary_large_image',
      title: 'Lugares Turísticos | Tepexi de Rodríguez Digital',
      description: STATIC_PAGE_SEO.lugares.description,
      images: [{ url: 'https://cdn.example.com/default-og.jpg', alt: 'Default og alt' }],
    })
  })

  it('uses an absolute title on the home page so the site name is not appended twice', () => {
    const metadata = buildStaticPageMetadata(STATIC_PAGE_SEO.home, PRODUCTION_SITE)

    expect(metadata.title).toEqual({ absolute: 'Tepexi de Rodríguez — Turismo, Cultura y Gastronomía' })
    expect(metadata.openGraph?.title).toBe('Tepexi de Rodríguez — Turismo, Cultura y Gastronomía')
    expect(metadata.alternates?.canonical).toBe('/')
  })

  it('falls back to a summary card without images when the site has no default image', () => {
    const metadata = buildStaticPageMetadata(STATIC_PAGE_SEO.mapa, { siteName: 'Tepexi Digital', seoDefaults: null })

    expect(metadata.openGraph?.images).toBeUndefined()
    expect((metadata.twitter as { card?: string } | undefined)?.card).toBe('summary')
  })

  it.each(Object.entries(STATIC_PAGE_SEO))(
    'keeps the %s title and description within the social preview limits',
    (_page, seo) => {
      const metadata = buildStaticPageMetadata(seo, PRODUCTION_SITE)
      const ogTitle = String(metadata.openGraph?.title)

      expect(ogTitle.length).toBeLessThanOrEqual(SOCIAL_TITLE_MAX)
      expect(seo.description.length).toBeLessThanOrEqual(SOCIAL_DESCRIPTION_MAX)
      expect(metadata.openGraph?.description).toBe(seo.description)
    },
  )
})

describe('slug metadata titles', () => {
  it('uses the Sanity metaTitle as an absolute title so the template suffix is not added', () => {
    const metadata = buildSlugMetadata(
      'cantera-tlayua',
      'lugares',
      { title: 'Cantera Tlayua', seo: { metaTitle: 'Cantera Tlayua: fósiles en Tepexi', metaDescription: null } },
      'Lugar turístico',
    )

    expect(metadata.title).toEqual({ absolute: 'Cantera Tlayua: fósiles en Tepexi' })
    expect(metadata.openGraph?.title).toBe('Cantera Tlayua: fósiles en Tepexi')
    expect((metadata.twitter as { title?: string } | undefined)?.title).toBe('Cantera Tlayua: fósiles en Tepexi')
  })

  it('keeps the templated title when the entity has no metaTitle', () => {
    const metadata = buildSlugMetadata(
      'cantera-tlayua',
      'lugares',
      { title: 'Cantera Tlayua', seo: null },
      'Lugar turístico',
    )

    expect(metadata.title).toBe('Cantera Tlayua')
    expect(metadata.openGraph?.title).toBe('Cantera Tlayua')
  })
})

describe('slug metadata social card', () => {
  it('adds the site name, locale and type to the detail Open Graph card', () => {
    const metadata = buildSlugMetadata(
      'cantera-tlayua',
      'lugares',
      { title: 'Cantera Tlayúa', seo: null },
      'Lugar turístico',
      { siteName: 'Tepexi de Rodríguez Digital' },
    )

    expect(metadata.openGraph).toMatchObject({
      siteName: 'Tepexi de Rodríguez Digital',
      locale: 'es_MX',
      type: 'website',
      url: 'https://tepexidigital.com.mx/lugares/cantera-tlayua',
    })
  })

  it('omits the site name when the caller does not pass one', () => {
    const metadata = buildSlugMetadata('cantera-tlayua', 'lugares', { title: 'Cantera Tlayúa', seo: null }, 'Lugar turístico')

    expect(metadata.openGraph).not.toHaveProperty('siteName')
    expect(metadata.openGraph).toMatchObject({ locale: 'es_MX', type: 'website' })
  })
})

describe('slug metadata fallback descriptions', () => {
  const LONG_TITLE = 'Ex Convento Dominico del Siglo XVI y Parroquia de Santo Domingo de Guzmán en el Centro Histórico'

  it.each(['agenda', 'lugares', 'gastronomia', 'servicios', 'otro'])(
    'keeps the %s fallback description within the social preview limit for a long title',
    (pathPrefix) => {
      const metadata = buildSlugMetadata('detalle', pathPrefix, { title: LONG_TITLE, seo: null }, 'Detalle')
      const description = String(metadata.description)

      expect([...description].length).toBeLessThanOrEqual(SOCIAL_DESCRIPTION_MAX)
      expect(description).toContain('Tepexi')
      expect(metadata.openGraph?.description).toBe(description)
    },
  )

  it('keeps the full contextual sentence when the title is short', () => {
    const metadata = buildSlugMetadata('cantera-tlayua', 'lugares', { title: 'Cantera Tlayúa', seo: null }, 'Lugar turístico')

    expect(metadata.description).toBe(
      'Cantera Tlayúa, atractivo turístico de Tepexi de Rodríguez, Puebla: ubicación, recomendaciones y cómo visitarlo.',
    )
  })

  it('does not repeat the town when the long title already names it', () => {
    const metadata = buildSlugMetadata(
      'mercado',
      'lugares',
      { title: 'Mercado Municipal de Tepexi de Rodríguez', seo: null },
      'Lugar turístico',
    )

    expect(metadata.description).toBe('Mercado Municipal de Tepexi de Rodríguez, Puebla.')
  })

  it('keeps the Sanity metaDescription untouched', () => {
    const metaDescription = 'y'.repeat(140)
    const metadata = buildSlugMetadata('detalle', 'lugares', { title: LONG_TITLE, seo: { metaDescription } }, 'Detalle')

    expect(metadata.description).toBe(metaDescription)
  })
})

describe('structured data helpers', () => {
  it('creates breadcrumb item urls using the current path for the last crumb', () => {
    const jsonLd = buildBreadcrumbJsonLd(
      [
        { label: 'Inicio', href: '/' },
        { label: 'Agenda', href: '/agenda' },
        { label: 'Feria de Tepexi' },
      ],
      '/agenda/feria-de-tepexi',
    )

    expect(jsonLd.itemListElement[2]).toEqual({
      '@type': 'ListItem',
      position: 3,
      name: 'Feria de Tepexi',
      item: 'https://tepexidigital.com.mx/agenda/feria-de-tepexi',
    })
  })

  it('creates event and tourist attraction structured data with local URLs', () => {
    const eventJsonLd = buildEventJsonLd(
      {
        _id: 'evento-1',
        title: 'Feria de Tepexi',
        slug: { current: 'feria-de-tepexi' },
        description: null,
        imageUrl: 'https://cdn.example.com/event.jpg',
        imageAlt: 'Feria banner',
        date: '2026-04-15T18:00:00.000Z',
        endDate: '2026-04-20T23:00:00.000Z',
        location: {
          _id: 'lugar-1',
          title: 'Centro de Tepexi',
          slug: { current: 'centro-de-tepexi' },
          coordinates: { lat: 18.58, lng: -97.92 },
          address: 'Centro, Tepexi de Rodríguez, Puebla',
        },
        locationText: null,
        isFeatured: true,
        seo: null,
      },
      { canonicalPath: '/agenda/feria-de-tepexi' },
    )

    const attractionJsonLd = buildTouristAttractionJsonLd(
      {
        _id: 'lugar-1',
        title: 'Huellas de Dinosaurio',
        slug: { current: 'huellas-de-dinosaurio' },
        category: 'Paleontología',
        categoryColor: '#00838F',
        description: null,
        images: [],
        coordinates: { lat: 18.58, lng: -97.92 },
        address: 'Tepexi de Rodríguez, Puebla',
        schedule: '09:00-17:00',
        cost: 'Gratuito',
        recommendations: null,
        seo: null,
      },
      {
        canonicalPath: '/lugares/huellas-de-dinosaurio',
        primaryImage: {
          url: 'https://cdn.example.com/place.jpg',
          alt: 'Huellas fósiles',
        },
      },
    )

    expect(eventJsonLd?.url).toBe('https://tepexidigital.com.mx/agenda/feria-de-tepexi')
    expect(attractionJsonLd.url).toBe('https://tepexidigital.com.mx/lugares/huellas-de-dinosaurio')
    expect(attractionJsonLd.isAccessibleForFree).toBe(true)
  })
})

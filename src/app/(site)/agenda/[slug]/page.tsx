import type { Metadata } from 'next'
import Link from 'next/link'
import Image from 'next/image'
import { PortableText } from '@portabletext/react'
import { notFound } from 'next/navigation'
import { JsonLd } from '@/components/seo/JsonLd'
import { getEventoBySlug, getSettings } from '@/lib/data'

import { Container } from '@/components/ui/Container'
import { Badge } from '@/components/ui/Badge'
import { MapPin, Calendar, CalendarDays, Clock, Map } from 'lucide-react'
import DynamicLeafletMap from '@/components/map/DynamicLeafletMap'
import { PageHero, PageHeroBackLink, PageHeroBreadcrumb } from '@/components/ui/PageHero'
import { HERO_FALLBACKS } from '@/lib/constants'
import { fetchStaticSlugs } from '@/lib/sanity-params'
import { buildSlugMetadata } from '@/lib/metadata'
import { makeDescriptionComponents } from '@/lib/portable-text-components'
import { buildEventJsonLd } from '@/lib/structured-data'
import { DEFAULT_EVENT_TIMEZONE, formatEventDate } from '@/lib/event-schedule'

function formatDateFull(dateString: string | null, timezone: string) {
  return dateString ? formatEventDate(dateString, timezone) : 'Sin próximas sesiones'
}

function formatDateShort(dateString: string | null, timeZone: string) {
  if (!dateString) return { day: '—', month: '', year: '' }
  const date = new Date(dateString)
  return {
    day: date.toLocaleDateString('es-MX', { timeZone, day: '2-digit' }),
    month: date.toLocaleDateString('es-MX', { timeZone, month: 'short' }).toUpperCase(),
    year: date.toLocaleDateString('es-MX', { timeZone, year: 'numeric' }),
  }
}

interface Props {
  params: Promise<{ slug: string }>
}

export const generateStaticParams = () => fetchStaticSlugs('evento')

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const [evento, settings] = await Promise.all([getEventoBySlug(slug), getSettings()])

  return buildSlugMetadata(slug, 'agenda', evento ? {
    ...evento,
    primaryImageUrl: evento.imageUrl ?? null,
    primaryImageAlt: evento.imageAlt ?? evento.title,
  } : null, 'Evento', {
    siteName: settings.siteName,
    globalOgImage: settings.seoDefaults
      ? {
          url: settings.seoDefaults.ogImageUrl,
          alt: settings.seoDefaults.ogImageAlt ?? settings.siteName,
        }
      : null,
  })
}

const descriptionComponents = makeDescriptionComponents('secondary')

export default async function EventoDetailPage({ params }: Props) {
  const { slug } = await params
  const evento = await getEventoBySlug(slug)

  if (!evento) notFound()

  const timezone = evento.timezone ?? DEFAULT_EVENT_TIMEZONE
  const formatted = formatDateShort(evento.date, timezone)
  const statusLabel = evento.scheduleStatus === 'closed' ? 'Finalizado manualmente'
    : evento.scheduleStatus === 'ended' ? 'Finalizado'
      : evento.scheduleStatus === 'ongoing' ? 'En curso'
        : evento.isRecurring ? 'Próxima sesión' : 'Próximo evento'
  const canonicalPath = `/agenda/${slug}`
  const locationLabel = evento.location?.title ?? evento.locationText
  const locationCoords = evento.location?.coordinates ?? null
  const eventJsonLd = buildEventJsonLd(evento, { canonicalPath })

  const markers = locationCoords
    ? [
        {
          id: evento._id,
          title: evento.title ?? '',
          slug: evento.slug?.current ?? slug,
          sourceType: 'lugar' as const,
          coordinates: { lat: locationCoords.lat, lng: locationCoords.lng },
          category: 'Evento',
          categoryColor: '#2E7D32',
          type: 'lugar' as const,
        },
      ]
    : []

  return (
    <>
      {eventJsonLd && <JsonLd data={eventJsonLd} />}
      {/* Banner hero — acento verde/calendario */}
      <PageHero imageUrl={HERO_FALLBACKS.agenda} size="compact">
        <PageHeroBreadcrumb
          items={[
            { label: 'Inicio', href: '/' },
            { label: 'Agenda', href: '/agenda' },
            { label: evento.title },
          ]}
          currentPath={canonicalPath}
        />
        <PageHeroBackLink href="/agenda" label="Volver a Agenda" />

        <div className="flex flex-col sm:flex-row sm:items-start gap-4 sm:gap-6">
          {/* Recuadro de fecha */}
          <div className="flex-shrink-0 flex flex-col items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/15 backdrop-blur-sm text-white text-center">
            <span className="text-2xl sm:text-3xl font-bold leading-none tabular-nums">{formatted.day}</span>
            <span className="text-[10px] uppercase tracking-wider mt-1 opacity-80 font-medium">{formatted.month}</span>
          </div>

          <div>
            {/* Insignias */}
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <Badge variant="accent" className="text-xs">{statusLabel}</Badge>
              {evento.isFeatured && (
                <Badge variant="accent" className="text-xs">
                  Destacado
                </Badge>
              )}
            </div>

            <h1 className="font-heading font-bold text-3xl md:text-5xl text-white leading-tight mb-3">
              {evento.title}
            </h1>

            {/* Información de la fecha */}
            <div className="flex flex-wrap items-center gap-4 mt-3">
              <p className="flex items-center gap-2 text-white/70 text-sm">
                <Calendar className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                <span className="capitalize">{formatDateFull(evento.date, timezone)}</span>
              </p>
              {evento.endDate && (
                <p className="flex items-center gap-2 text-white/60 text-sm">
                  <Clock className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                  <span>
                    Hasta {formatDateFull(evento.endDate, timezone)}
                  </span>
                </p>
              )}
            </div>

            {locationLabel && (
              <p className="flex items-center gap-2 text-white/70 mt-2 text-sm">
                <MapPin className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                <span>{locationLabel}</span>
              </p>
            )}
          </div>
        </div>
      </PageHero>

      <section className="py-12">
        <Container>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-10">
            {/* Contenido principal */}
            <div className="lg:col-span-2 space-y-8">
              {/* Imagen del evento */}
              {evento.imageUrl && (
                <div className="relative aspect-video rounded-2xl overflow-hidden shadow-lg">
                  <Image
                    src={evento.imageUrl}
                    alt={evento.imageAlt ?? evento.title ?? 'Imagen del evento'}
                    fill
                    sizes="(max-width: 1024px) 100vw, 66vw"
                    className="object-cover"
                  />
                </div>
              )}

              {/* Descripción */}
              {evento.description && (
                <div className="text-base text-stone">
                  <PortableText
                    value={evento.description}
                    components={descriptionComponents}
                  />
                </div>
              )}
            </div>

            {/* Barra lateral */}
            <aside className="space-y-4">
              <div className="bg-cream rounded-2xl border border-stone/10 overflow-hidden shadow-sm">
                {/* Encabezado de la barra lateral */}
                <div className="bg-secondary px-4 sm:px-5 py-4">
                  <h2 className="font-heading font-semibold text-white text-sm tracking-wide uppercase">
                    Detalles del evento
                  </h2>
                </div>

                <div className="p-4 sm:p-5 space-y-5">
                  {/* Fecha */}
                  <div className="flex gap-3.5">
                    <div className="flex-shrink-0 w-9 h-9 rounded-lg bg-secondary/10 flex items-center justify-center">
                      <Calendar className="w-4 h-4 text-secondary" aria-hidden="true" />
                    </div>
                    <div>
                      <dt className="text-[11px] text-stone uppercase tracking-widest font-semibold mb-0.5">Fecha</dt>
                      <dd className="text-sm text-stone leading-snug capitalize">
                        {formatDateFull(evento.date, timezone)}
                      </dd>
                      {evento.endDate && (
                        <dd className="text-xs text-stone/60 mt-0.5 capitalize">
                          Hasta {formatDateFull(evento.endDate, timezone)}
                        </dd>
                      )}
                      {evento.date && !evento.endDate && <dd className="text-xs text-stone mt-0.5">Fin por confirmar</dd>}
                    </div>
                  </div>

                  {/* Ubicación */}
                  {locationLabel && (
                    <div className="flex gap-3.5">
                      <div className="flex-shrink-0 w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                        <MapPin className="w-4 h-4 text-primary" aria-hidden="true" />
                      </div>
                      <div>
                        <dt className="text-[11px] text-stone uppercase tracking-widest font-semibold mb-0.5">Ubicación</dt>
                        <dd className="text-sm text-stone leading-snug">{locationLabel}</dd>
                        {evento.location?.address && (
                          <dd className="text-xs text-stone/60 mt-0.5">{evento.location.address}</dd>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* CTA para volver a la agenda */}
              <Link
                href="/agenda"
                className="flex items-center justify-center gap-2 bg-secondary/10 hover:bg-secondary/20 text-secondary font-medium text-sm px-4 py-3 rounded-xl transition-colors duration-200"
              >
                <CalendarDays className="w-4 h-4" aria-hidden="true" />
                Ver toda la agenda
              </Link>
            </aside>
          </div>

          {/* Sección del mapa */}
          {markers.length > 0 && (
            <div className="mt-8 md:mt-12 rounded-2xl border border-stone/10 overflow-hidden shadow-sm">
              <div className="flex items-center gap-3 bg-cream border-b border-stone/10 px-4 sm:px-6 py-4">
                <div className="w-8 h-8 rounded-lg bg-secondary/10 flex items-center justify-center">
                  <Map className="w-4 h-4 text-secondary" aria-hidden="true" />
                </div>
                <h2 className="font-heading font-semibold text-text-primary text-lg">
                  Ubicación del evento
                </h2>
              </div>
              <DynamicLeafletMap markers={markers} center={markers[0].coordinates} zoom={16} />
            </div>
          )}
        </Container>
      </section>
    </>
  )
}

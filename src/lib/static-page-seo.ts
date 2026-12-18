import type { StaticMetadataOptions } from '@/lib/metadata'

/**
 * Title and description of each fixed page. Titles get the ` | siteName` suffix
 * (except the home page) and must stay within SOCIAL_TITLE_MAX with it;
 * descriptions must stay within SOCIAL_DESCRIPTION_MAX. metadata.test.ts checks both.
 */
export const STATIC_PAGE_SEO = {
  home: {
    title: 'Tepexi de Rodríguez — Turismo, Cultura y Gastronomía',
    absoluteTitle: true,
    description:
      'Qué hacer en Tepexi de Rodríguez, Puebla: atractivos, gastronomía, eventos, rutas y mapa turístico de la Mixteca Poblana.',
    path: '/',
  },
  lugares: {
    title: 'Lugares Turísticos',
    description:
      'Lugares turísticos de Tepexi de Rodríguez, Puebla: fósiles, manantiales, miradores e historia local para tu visita.',
    path: '/lugares',
  },
  agenda: {
    title: 'Agenda de Eventos',
    description:
      'Agenda turística y cultural de Tepexi de Rodríguez, Puebla: fechas, sedes y actividades para planear tu visita.',
    path: '/agenda',
  },
  gastronomia: {
    title: 'Gastronomía',
    description:
      'Gastronomía típica de Tepexi de Rodríguez, Puebla: mole de caderas, mezcal y sabores de la Mixteca Poblana.',
    path: '/gastronomia',
  },
  mapa: {
    title: 'Mapa Interactivo',
    description:
      'Mapa turístico de Tepexi de Rodríguez, Puebla: ubica atractivos, servicios, gastronomía y puntos clave del municipio.',
    path: '/mapa',
  },
  comoLlegar: {
    title: 'Cómo Llegar',
    description:
      'Consulta rutas, distancias y direcciones para llegar a Tepexi de Rodríguez, Puebla, desde Puebla, CDMX y Oaxaca.',
    path: '/como-llegar',
  },
  cultura: {
    title: 'Cultura',
    description:
      'Historia, tradiciones e identidad cultural de Tepexi de Rodríguez, Puebla, en el corazón de la Mixteca Poblana.',
    path: '/cultura',
  },
  contacto: {
    title: 'Contacto',
    description:
      'Escribe al equipo de Tepexi Digital para dudas sobre atractivos, gastronomía, eventos y cómo visitar Tepexi de Rodríguez.',
    path: '/contacto',
  },
} satisfies Record<string, StaticMetadataOptions>

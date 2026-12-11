import { defineType, defineField } from 'sanity'
import { BasketIcon } from '@sanity/icons'
import {
  DISH_TYPES,
  MONTH_OPTIONS,
  validateRange,
  validateSeason,
} from '../../lib/gastronomia'

const DISH_TYPE_VALUES: readonly string[] = DISH_TYPES.map((type) => type.value)

function rangeFields(unit: string) {
  return [
    defineField({
      name: 'min',
      title: 'Mínimo',
      type: 'number',
      description: `Número entero de ${unit}.`,
      validation: (rule) => rule.integer().min(1),
    }),
    defineField({
      name: 'max',
      title: 'Máximo (opcional)',
      type: 'number',
      description: 'Déjalo vacío si no hay un rango.',
      validation: (rule) => rule.integer().min(1),
    }),
  ]
}

export const gastronomia = defineType({
  name: 'gastronomia',
  title: 'Gastronomía',
  type: 'document',
  icon: BasketIcon,
  fields: [
    defineField({
      name: 'title',
      title: 'Nombre',
      type: 'string',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'slug',
      title: 'Slug',
      type: 'slug',
      options: { source: 'title', maxLength: 96 },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'category',
      title: 'Categoría',
      type: 'reference',
      to: [{ type: 'categoria' }],
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'introduction',
      title: 'Introducción',
      type: 'array',
      of: [{ type: 'block' }],
    }),
    defineField({
      name: 'description',
      title: 'Descripción',
      type: 'array',
      of: [{ type: 'block' }],
    }),
    defineField({
      name: 'images',
      title: 'Imágenes',
      type: 'array',
      of: [
        {
          type: 'image',
          options: { hotspot: true },
          fields: [
            defineField({
              name: 'alt',
              title: 'Texto alternativo',
              type: 'string',
            }),
            defineField({
              name: 'isDecorative',
              title: 'Imagen decorativa',
              type: 'boolean',
              initialValue: false,
            }),
          ],
          validation: (rule) =>
            rule.custom((value) => {
              const imageValue = value as { asset?: unknown; isDecorative?: boolean; alt?: string } | undefined

              if (!imageValue?.asset) return true
              if (imageValue.isDecorative) return true

              return typeof imageValue.alt === 'string' && imageValue.alt.trim().length > 0
                ? true
                : 'Add alt text for informative images or mark the image as decorative.'
            }),
        },
      ],
    }),
    defineField({
      name: 'descriptionImage',
      title: 'Imagen de descripción',
      type: 'image',
      options: { hotspot: true },
      fields: [
        defineField({
          name: 'alt',
          title: 'Texto alternativo',
          type: 'string',
          validation: (rule) => rule.required().error('Description images need alt text.'),
        }),
      ],
      description: 'Imagen que acompaña la descripción del platillo',
    }),
    defineField({
      name: 'keyIngredients',
      title: 'Ingredientes clave',
      type: 'array',
      of: [
        {
          type: 'object',
          fields: [
            defineField({
              name: 'name',
              title: 'Nombre',
              type: 'string',
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: 'description',
              title: 'Descripción',
              type: 'text',
              rows: 3,
            }),
            defineField({
              name: 'icon',
              title: 'Ícono',
              type: 'string',
              description: 'Nombre del ícono: utensils, flame, leaf, grain (semillas/puntos)',
              options: {
                list: [
                  { title: 'Cubiertos', value: 'utensils' },
                  { title: 'Llama', value: 'flame' },
                  { title: 'Hoja', value: 'leaf' },
                  { title: 'Grano/Semillas', value: 'grain' },
                ],
              },
            }),
            defineField({
              name: 'image',
              title: 'Imagen (para tarjeta tipo imagen)',
              type: 'image',
              options: { hotspot: true },
              fields: [
                defineField({
                  name: 'alt',
                  title: 'Texto alternativo',
                  type: 'string',
                }),
              ],
              validation: (rule) =>
                rule.custom((value) => {
                  const imageValue = value as { asset?: unknown; alt?: string } | undefined

                  if (!imageValue?.asset) return true

                  return typeof imageValue.alt === 'string' && imageValue.alt.trim().length > 0
                    ? true
                    : 'Agrega el texto alternativo de la imagen del ingrediente.'
                }),
            }),
          ],
          preview: {
            select: { title: 'name' },
          },
        },
      ],
      description: 'Ingredientes clave con ícono. Para el grid: tarjeta 1 (2col), tarjeta 2 (1col cuadrada), tarjeta 3 (1col cuadrada), tarjeta 4 (imagen 2col), tarjeta 5 (2col)',
    }),
    defineField({
      name: 'preparationSteps',
      title: 'Pasos de preparación',
      type: 'array',
      of: [
        {
          type: 'object',
          fields: [
            defineField({
              name: 'title',
              title: 'Título del paso',
              type: 'string',
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: 'description',
              title: 'Descripción',
              type: 'text',
              rows: 3,
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: 'duration',
              title: 'Duración (minutos)',
              type: 'number',
              description: 'Minutos como número entero. Ej: 30 (para 2 horas, escribe 120).',
              validation: (rule) => rule.integer().min(1),
            }),
          ],
          preview: {
            select: { title: 'title', subtitle: 'duration' },
          },
        },
      ],
      description: 'Pasos de preparación para la línea de tiempo',
    }),
    defineField({
      name: 'dishType',
      title: 'Tipo de platillo',
      type: 'array',
      of: [{ type: 'string' }],
      description: DISH_TYPES.map((type) => `${type.title}: ${type.description}`).join(' · '),
      options: {
        list: DISH_TYPES.map(({ title, value }) => ({ title, value })),
        layout: 'grid',
      },
      validation: (rule) =>
        rule.unique().custom((value) => {
          const invalid = Array.isArray(value)
            ? value.filter((item) => typeof item !== 'string' || !DISH_TYPE_VALUES.includes(item))
            : []

          return invalid.length === 0 ? true : 'Elige solo tipos de la lista.'
        }),
    }),
    defineField({
      name: 'priceRange',
      title: 'Rango de precios',
      type: 'string',
      options: {
        list: [
          { title: '$ — Económico', value: '$' },
          { title: '$$ — Moderado', value: '$$' },
          { title: '$$$ — Elevado', value: '$$$' },
        ],
        layout: 'radio',
      },
    }),
    defineField({
      name: 'origin',
      title: 'Origen del platillo',
      type: 'string',
      description: 'Ej: Mixteca Poblana, Puebla',
    }),
    defineField({
      name: 'season',
      title: 'Temporada',
      type: 'object',
      description: 'Marca "Todo el año" o elige el mes de inicio y el de fin (puede cruzar de un año a otro, por ejemplo noviembre – febrero).',
      fields: [
        defineField({
          name: 'allYear',
          title: 'Todo el año',
          type: 'boolean',
          initialValue: false,
        }),
        defineField({
          name: 'startMonth',
          title: 'Mes de inicio',
          type: 'number',
          options: { list: MONTH_OPTIONS },
          hidden: ({ parent }) => Boolean((parent as { allYear?: boolean } | undefined)?.allYear),
        }),
        defineField({
          name: 'endMonth',
          title: 'Mes de fin',
          type: 'number',
          options: { list: MONTH_OPTIONS },
          hidden: ({ parent }) => Boolean((parent as { allYear?: boolean } | undefined)?.allYear),
        }),
      ],
      validation: (rule) => rule.custom((value) => validateSeason(value)),
    }),

    defineField({
      name: 'quote',
      title: 'Cita destacada',
      type: 'object',
      fields: [
        defineField({
          name: 'text',
          title: 'Texto de la cita',
          type: 'text',
          rows: 3,
          validation: (rule) => rule.required(),
        }),
        defineField({
          name: 'author',
          title: 'Autor / Fuente',
          type: 'string',
          validation: (rule) => rule.required(),
        }),
      ],
    }),
    defineField({
      name: 'preparationTime',
      title: 'Tiempo de preparación (minutos)',
      type: 'object',
      description: 'Minutos totales. Ej: de 180 a 240 se muestra como "3-4 horas".',
      fields: rangeFields('minutos'),
      validation: (rule) => rule.custom((value) => validateRange(value)),
    }),
    defineField({
      name: 'difficulty',
      title: 'Dificultad',
      type: 'string',
      options: {
        list: [
          { title: 'Fácil', value: 'facil' },
          { title: 'Medio', value: 'medio' },
          { title: 'Avanzado', value: 'avanzado' },
        ],
        layout: 'radio',
      },
    }),
    defineField({
      name: 'servings',
      title: 'Porciones (personas)',
      type: 'object',
      description: 'Número de personas. Ej: de 4 a 6 se muestra como "4-6 personas".',
      fields: rangeFields('personas'),
      validation: (rule) => rule.custom((value) => validateRange(value)),
    }),

    defineField({
      name: 'seo',
      title: 'SEO',
      type: 'object',
      fields: [
        defineField({
          name: 'metaTitle',
          title: 'Meta título',
          type: 'string',
          validation: (rule) => rule.max(60).warning('Keep SEO titles at or below 60 characters.'),
        }),
        defineField({
          name: 'metaDescription',
          title: 'Meta descripción',
          type: 'text',
          rows: 3,
          validation: (rule) => rule.max(160).warning('Keep meta descriptions at or below 160 characters.'),
        }),
        defineField({
          name: 'ogImage',
          title: 'Open Graph image',
          type: 'image',
          options: { hotspot: true },
          fields: [
            defineField({
              name: 'alt',
              title: 'Image alt text',
              type: 'string',
              validation: (rule) => rule.required().error('Open Graph images need alt text.'),
            }),
          ],
        }),
      ],
    }),
  ],
  preview: {
    select: { title: 'title', media: 'images.0' },
  },
})

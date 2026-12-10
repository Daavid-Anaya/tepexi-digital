/**
 * Recorte de la imagen para redes sociales (Open Graph): 1200×630 px, centrado y en JPEG, que es lo que aceptan las
 * vistas previas. El sufijo se añade a la URL del asset en las consultas; las medidas deben coincidir con las que
 * `src/lib/metadata.ts` declara en `openGraph.images`.
 */
export const OG_IMAGE_WIDTH = 1200
export const OG_IMAGE_HEIGHT = 630
export const OG_IMAGE_SUFFIX = `?w=${OG_IMAGE_WIDTH}&h=${OG_IMAGE_HEIGHT}&fit=crop&crop=center&fm=jpg&q=80` as const

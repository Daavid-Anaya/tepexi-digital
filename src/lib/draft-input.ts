/**
 * Primitivas para validar el JSON de entrada de los scripts de carga asistida. Son puras y no dicen nada de un
 * tipo de documento en particular.
 */

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp)$/i

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function present(record: Record<string, unknown>, key: string): boolean {
  return record[key] !== undefined && record[key] !== null
}

export function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function unknownKeys(record: Record<string, unknown>, allowed: string[], prefix = ''): string[] {
  return Object.keys(record)
    .filter((key) => record[key] !== undefined && !allowed.includes(key))
    .map((key) => `Campo desconocido: "${prefix}${key}".`)
}

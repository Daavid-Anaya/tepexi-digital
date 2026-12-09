/**
 * Conversión de la imagen de un evento a WebP antes de subirla a Sanity (S32). Todo ocurre en memoria: no se
 * escribe nada en disco. `scripts/create-evento.mts` la inyecta en la CLI, y los tests de la CLI usan una falsa.
 */
import path from 'node:path'
import sharp from 'sharp'

export const WEBP_QUALITY = 80

export interface ConvertedImage {
  /** Lo que se hashea y se sube. */
  bytes: Buffer
  /** Nombre con extensión `.webp` (o el original, si ya era WebP). */
  filename: string
  /** `false` cuando la imagen ya era `.webp`, válida y sin metadatos, y se devuelve sin tocar. */
  converted: boolean
  /**
   * Por qué se devolvió así: `format` (JPEG/PNG convertido a WebP), `metadata` (un `.webp` con EXIF/XMP/IPTC u
   * orientación distinta de 1, vuelto a codificar sin metadatos) o `unchanged` (un `.webp` limpio, sin cambios).
   */
  reason: 'format' | 'metadata' | 'unchanged'
  beforeBytes: number
  afterBytes: number
}

export type ConvertImage = (bytes: Uint8Array, filename: string) => Promise<ConvertedImage>

/**
 * Convierte a WebP con calidad 80. `rotate()` aplica la orientación EXIF antes de que `webp()` descarte los
 * metadatos; las dimensiones y el canal alfa se conservan. Un `.webp` siempre se decodifica para validarlo (S33): si
 * trae EXIF, XMP, IPTC u orientación distinta de 1 (puede incluir GPS), se rota y se vuelve a codificar sin metadatos;
 * si está limpio se devuelve tal cual. Lanza si los bytes no son una imagen que sharp pueda leer.
 */
export const convertToWebp: ConvertImage = async (input, filename) => {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input)
  let reason: ConvertedImage['reason'] = 'format'

  if (path.extname(filename).toLowerCase() === '.webp') {
    const meta = await sharp(bytes).metadata()
    const hasMetadata = !!(meta.exif || meta.xmp || meta.iptc) || (meta.orientation !== undefined && meta.orientation !== 1)
    if (!hasMetadata) {
      // `metadata()` solo lee la cabecera: la decodificación completa detecta un archivo truncado o corrupto.
      await sharp(bytes).raw().toBuffer()
      return { bytes, filename, converted: false, reason: 'unchanged', beforeBytes: bytes.length, afterBytes: bytes.length }
    }
    reason = 'metadata'
  }

  const output = await sharp(bytes).rotate().webp({ quality: WEBP_QUALITY }).toBuffer()
  return {
    bytes: output,
    filename: `${path.parse(filename).name}.webp`,
    converted: true,
    reason,
    beforeBytes: bytes.length,
    afterBytes: output.length,
  }
}

/** Tamaño legible: bytes (`512 B`), KB sin decimales (`600 KB`) o MB con un decimal (`3.5 MB`); base 1024. */
export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

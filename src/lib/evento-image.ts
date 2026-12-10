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
 * metadatos; las dimensiones y el canal alfa se conservan. Un archivo `.webp` se trata como WebP solo si su contenido
 * lo es (S1): se lee `metadata().format`, no la extensión. Un WebP siempre se decodifica para validarlo (S33): si trae
 * EXIF, XMP, IPTC u orientación distinta de 1 (puede incluir GPS), se rota y se vuelve a codificar sin metadatos
 * (`metadata`); si está limpio se devuelve tal cual (`unchanged`). Un `.webp` cuyo contenido es otro formato (PNG,
 * JPEG…) se convierte como cualquier imagen (`format`). Un WebP animado conserva cuadros, tiempos y repeticiones (S2).
 * Lanza si los bytes no son una imagen que sharp pueda leer.
 */
export const convertToWebp: ConvertImage = async (input, filename) => {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input)
  let reason: ConvertedImage['reason'] = 'format'
  let animated = false

  if (path.extname(filename).toLowerCase() === '.webp') {
    const meta = await sharp(bytes).metadata()
    if (meta.format === 'webp') {
      animated = (meta.pages ?? 1) > 1
      const hasMetadata = !!(meta.exif || meta.xmp || meta.iptc) || (meta.orientation !== undefined && meta.orientation !== 1)
      if (!hasMetadata) {
        // `metadata()` solo lee la cabecera: la decodificación completa (de todos los cuadros) detecta un archivo
        // truncado o corrupto.
        await sharp(bytes, { animated }).raw().toBuffer()
        return { bytes, filename, converted: false, reason: 'unchanged', beforeBytes: bytes.length, afterBytes: bytes.length }
      }
      reason = 'metadata'
    }
  }

  const output = animated ? await reencodeAnimated(bytes) : await sharp(bytes).rotate().webp({ quality: WEBP_QUALITY }).toBuffer()
  return {
    bytes: output,
    filename: `${path.parse(filename).name}.webp`,
    converted: true,
    reason,
    beforeBytes: bytes.length,
    afterBytes: output.length,
  }
}

/**
 * Vuelve a codificar un WebP animado sin metadatos y sin perder cuadros, tiempos (`delay`) ni repeticiones (`loop`).
 * sharp 0.35 no puede `rotate()` una imagen de varias páginas ("Rotate is not supported for multi-page images"), así
 * que cada cuadro se lee por separado (`page`), se gira con su orientación EXIF y se vuelven a unir en un solo WebP.
 */
async function reencodeAnimated(bytes: Buffer): Promise<Buffer> {
  const { pages = 1, delay, loop } = await sharp(bytes).metadata()
  const frames: Buffer[] = []
  let width = 0
  let height = 0
  for (let page = 0; page < pages; page++) {
    const { data, info } = await sharp(bytes, { page }).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    frames.push(data)
    width = info.width
    height = info.height
  }
  return sharp(Buffer.concat(frames), { raw: { width, height: height * pages, channels: 4, pageHeight: height } })
    .webp({ quality: WEBP_QUALITY, delay, loop })
    .toBuffer()
}

/** Tamaño legible: bytes (`512 B`), KB sin decimales (`600 KB`) o MB con un decimal (`3.5 MB`); base 1024. */
export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

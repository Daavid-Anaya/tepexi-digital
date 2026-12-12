/**
 * Conversión de imágenes a WebP antes de subirlas a Sanity (S32). Todo ocurre en memoria: no se escribe nada en
 * disco. Los scripts de carga asistida (`scripts/create-evento.mts`…) la inyectan en su CLI, y los tests usan una falsa.
 */
import path from 'node:path'
import sharp, { type Metadata } from 'sharp'

export const WEBP_QUALITY = 80

export interface ConvertedImage {
  /** Lo que se hashea y se sube. */
  bytes: Buffer
  /** Nombre con extensión `.webp` (o el original, si ya era un `.webp`). */
  filename: string
  /** `false` cuando la imagen ya era WebP (sea cual sea su extensión), válida y sin metadatos, y se devuelve sin tocar. */
  converted: boolean
  /**
   * Por qué se devolvió así: `format` (JPEG/PNG/GIF convertido a WebP), `metadata` (un WebP con EXIF/XMP/IPTC u
   * orientación distinta de 1, vuelto a codificar sin metadatos) o `unchanged` (un WebP limpio, sin cambios).
   */
  reason: 'format' | 'metadata' | 'unchanged'
  beforeBytes: number
  afterBytes: number
}

export type ConvertImage = (bytes: Uint8Array, filename: string) => Promise<ConvertedImage>

/**
 * Convierte a WebP con calidad 80. `rotate()` aplica la orientación EXIF antes de que `webp()` descarte los
 * metadatos; las dimensiones y el canal alfa se conservan. El formato se decide por el contenido (`metadata().format`),
 * nunca por la extensión, para cualquier extensión permitida (S1, S9). Un WebP siempre se decodifica para validarlo
 * (S33): si trae EXIF, XMP, IPTC u orientación distinta de 1 (puede incluir GPS), se rota y se vuelve a codificar sin
 * metadatos (`metadata`); si está limpio se devuelve tal cual (`unchanged`), aunque se llamara `.png` o `.jpg`. Lo que
 * no es WebP (PNG, JPEG, GIF…) se convierte como cualquier imagen (`format`). Una imagen de varias páginas que sharp
 * lee como animación (un WebP o un GIF animado, sea cual sea su extensión) conserva cuadros, tiempos y repeticiones (S2,
 * S9). El nombre de salida siempre termina en `.webp`. Lanza si los bytes no son una imagen que sharp pueda leer.
 */
export const convertToWebp: ConvertImage = async (input, filename) => {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input)
  const meta = await sharp(bytes).metadata()
  const animated = (meta.pages ?? 1) > 1
  const webpName = `${path.parse(filename).name}.webp`
  let reason: ConvertedImage['reason'] = 'format'

  if (meta.format === 'webp') {
    const hasMetadata = !!(meta.exif || meta.xmp || meta.iptc) || (meta.orientation !== undefined && meta.orientation !== 1)
    if (!hasMetadata) {
      // `metadata()` solo lee la cabecera: la decodificación completa (de todos los cuadros) detecta un archivo
      // truncado o corrupto.
      await sharp(bytes, { animated }).raw().toBuffer()
      // Un `.webp` conserva su nombre tal cual (también `.WEBP`); cualquier otra extensión pasa a `.webp`.
      const keepName = path.extname(filename).toLowerCase() === '.webp'
      return { bytes, filename: keepName ? filename : webpName, converted: false, reason: 'unchanged', beforeBytes: bytes.length, afterBytes: bytes.length }
    }
    reason = 'metadata'
  }

  const output = animated ? await reencodeAnimated(bytes, meta) : await sharp(bytes).rotate().webp({ quality: WEBP_QUALITY }).toBuffer()
  return { bytes: output, filename: webpName, converted: true, reason, beforeBytes: bytes.length, afterBytes: output.length }
}

/**
 * Vuelve a codificar una imagen animada (WebP o GIF) a WebP sin metadatos y sin perder cuadros, tiempos (`delay`) ni
 * repeticiones (`loop`). sharp 0.35 no puede `rotate()` una imagen de varias páginas ("Rotate is not supported for
 * multi-page images"), así que cada cuadro se lee por separado (`page`), se gira con su orientación EXIF y se vuelven
 * a unir en un solo WebP.
 */
async function reencodeAnimated(bytes: Buffer, { pages = 1, delay, loop }: Metadata): Promise<Buffer> {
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

import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { convertToWebp, formatBytes } from './evento-image'

/** Imagen de ruido (difícil de comprimir) en JPEG, generada en memoria. */
async function noisyJpeg(width: number, height: number, orientation?: number) {
  const pipeline = sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 })
  return pipeline.withMetadata(orientation ? { orientation } : {}).toBuffer()
}

describe('convertToWebp (S32)', () => {
  it('convierte un JPEG grande y ruidoso a WebP con las mismas dimensiones y menos bytes', async () => {
    const input = await noisyJpeg(640, 480)
    const result = await convertToWebp(input, 'flyer.jpg')

    expect(result.converted).toBe(true)
    expect(result.filename).toBe('flyer.webp')
    expect(result.beforeBytes).toBe(input.length)
    expect(result.afterBytes).toBe(result.bytes.length)
    expect(result.afterBytes).toBeLessThanOrEqual(result.beforeBytes)

    const meta = await sharp(result.bytes).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.width).toBe(640)
    expect(meta.height).toBe(480)
  })

  it('un PNG con transparencia conserva el canal alfa', async () => {
    const input = await sharp({ create: { width: 32, height: 32, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 0.5 } } })
      .png()
      .toBuffer()
    const result = await convertToWebp(input, 'logo.png')

    expect(result.filename).toBe('logo.webp')
    const meta = await sharp(result.bytes).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.hasAlpha).toBe(true)
    const { data, info } = await sharp(result.bytes).raw().toBuffer({ resolveWithObject: true })
    expect(info.channels).toBe(4)
    expect(Math.abs(data[3] - 128)).toBeLessThanOrEqual(2)
  })

  it('respeta la orientación EXIF: gira la imagen e intercambia ancho y alto', async () => {
    const input = await noisyJpeg(200, 100, 6)
    const before = await sharp(input).metadata()
    expect(before.orientation).toBe(6)
    expect([before.width, before.height]).toEqual([200, 100])

    const result = await convertToWebp(input, 'foto.jpeg')

    const meta = await sharp(result.bytes).metadata()
    expect([meta.width, meta.height]).toEqual([100, 200])
    expect(meta.orientation).toBeUndefined()
    expect(result.filename).toBe('foto.webp')
  })

  it('un .webp se devuelve sin tocar: mismos bytes, mismo nombre y converted: false', async () => {
    const input = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#336699' } }).webp().toBuffer()
    for (const name of ['ya.webp', 'YA.WEBP']) {
      const result = await convertToWebp(input, name)
      expect(result.converted).toBe(false)
      expect(result.filename).toBe(name)
      expect(Buffer.compare(Buffer.from(result.bytes), input)).toBe(0)
      expect(result.beforeBytes).toBe(input.length)
      expect(result.afterBytes).toBe(input.length)
    }
  })

  it('bytes que no son una imagen lanzan un error', async () => {
    await expect(convertToWebp(Buffer.from('esto no es una imagen'), 'roto.jpg')).rejects.toThrow()
  })
})

describe('formatBytes (S32)', () => {
  it('muestra bytes, KB sin decimales y MB con un decimal (base 1024)', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1023)).toBe('1023 B')
    expect(formatBytes(1024)).toBe('1 KB')
    expect(formatBytes(614_400)).toBe('600 KB')
    expect(formatBytes(1_048_576)).toBe('1.0 MB')
    expect(formatBytes(3_670_016)).toBe('3.5 MB')
  })
})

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

  it('un JPEG o PNG convertido informa reason: format', async () => {
    const input = await noisyJpeg(32, 32)
    expect((await convertToWebp(input, 'flyer.jpg')).reason).toBe('format')
  })
})

describe('convertToWebp con .webp (S33)', () => {
  const base = () => sharp({ create: { width: 40, height: 20, channels: 3, background: '#336699' } })

  it('un .webp con EXIF se vuelve a codificar a WebP 80 sin exif ni xmp ni iptc', async () => {
    const input = await base().webp().withMetadata({ exif: { IFD0: { Copyright: 'x' } } }).toBuffer()
    expect((await sharp(input).metadata()).exif).toBeDefined()

    const result = await convertToWebp(input, 'foto.webp')

    expect(result.converted).toBe(true)
    expect(result.reason).toBe('metadata')
    expect(result.filename).toBe('foto.webp')
    expect(result.beforeBytes).toBe(input.length)
    expect(result.afterBytes).toBe(result.bytes.length)
    expect(Buffer.compare(Buffer.from(result.bytes), input)).not.toBe(0)
    const meta = await sharp(result.bytes).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.exif).toBeUndefined()
    expect(meta.xmp).toBeUndefined()
    expect(meta.iptc).toBeUndefined()
    expect([meta.width, meta.height]).toEqual([40, 20])
  })

  it('un .webp con orientación 6 se rota: intercambia ancho y alto y quita la orientación', async () => {
    const input = await base().webp().withMetadata({ orientation: 6 }).toBuffer()
    const before = await sharp(input).metadata()
    expect(before.orientation).toBe(6)
    expect([before.width, before.height]).toEqual([40, 20])

    const result = await convertToWebp(input, 'giro.webp')

    expect(result.converted).toBe(true)
    expect(result.reason).toBe('metadata')
    const meta = await sharp(result.bytes).metadata()
    expect([meta.width, meta.height]).toEqual([20, 40])
    expect(meta.orientation).toBeUndefined()
    expect(meta.exif).toBeUndefined()
  })

  it('un .webp con orientación 1 y sin metadatos queda igual, byte por byte, con reason: unchanged', async () => {
    const input = await base().webp().toBuffer()
    const result = await convertToWebp(input, 'limpio.webp')
    expect(result.converted).toBe(false)
    expect(result.reason).toBe('unchanged')
    expect(result.filename).toBe('limpio.webp')
    expect(Buffer.compare(Buffer.from(result.bytes), input)).toBe(0)
  })

  it('bytes corruptos con extensión .webp lanzan un error', async () => {
    await expect(convertToWebp(Buffer.from('esto no es un webp'), 'roto.webp')).rejects.toThrow()
    const valid = await base().webp().toBuffer()
    await expect(convertToWebp(valid.subarray(0, valid.length - 10), 'truncado.WEBP')).rejects.toThrow()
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

/** WebP animado de `delay.length` cuadros de 20×10 (el rojo de cada cuadro es 60 × índice), generado en memoria. */
async function animatedWebp(options: { delay?: number[]; loop?: number; exif?: boolean; orientation?: number } = {}) {
  const { delay = [100, 200, 300], loop = 2 } = options
  const width = 20
  const height = 10
  const frames = await Promise.all(
    delay.map((_, index) => sharp({ create: { width, height, channels: 3, background: { r: index * 60, g: 50, b: 50 } } }).raw().toBuffer()),
  )
  const pipeline = sharp(Buffer.concat(frames), { raw: { width, height: height * delay.length, channels: 3, pageHeight: height } }).webp({ delay, loop })
  const metadata = {
    ...(options.exif ? { exif: { IFD0: { Copyright: 'x' } } } : {}),
    ...(options.orientation ? { orientation: options.orientation } : {}),
  }
  // `withMetadata({})` ya añade un EXIF mínimo: sin metadatos se omite la llamada para que el WebP quede limpio.
  return (Object.keys(metadata).length > 0 ? pipeline.withMetadata(metadata) : pipeline).toBuffer()
}

/** Rojo del primer píxel de cada cuadro de un WebP animado. */
async function frameReds(webp: Uint8Array, pages: number) {
  const reds: number[] = []
  for (let page = 0; page < pages; page++) reds.push((await sharp(webp, { page }).raw().toBuffer())[0])
  return reds
}

describe('convertToWebp con WebP animado (S2)', () => {
  it('con EXIF conserva cuadros, tiempos y repeticiones, y pierde el exif', async () => {
    const input = await animatedWebp({ exif: true })
    const before = await sharp(input).metadata()
    expect(before.exif).toBeDefined()
    expect(before.pages).toBe(3)

    const result = await convertToWebp(input, 'baile.webp')

    expect(result.converted).toBe(true)
    expect(result.reason).toBe('metadata')
    expect(result.filename).toBe('baile.webp')
    expect(result.afterBytes).toBe(result.bytes.length)
    const meta = await sharp(result.bytes).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.pages).toBe(3)
    expect(meta.delay).toEqual([100, 200, 300])
    expect(meta.loop).toBe(2)
    expect([meta.width, meta.height]).toEqual([20, 10])
    expect(meta.exif).toBeUndefined()
    expect(meta.xmp).toBeUndefined()
    expect(meta.iptc).toBeUndefined()
    const reds = await frameReds(result.bytes, 3)
    reds.forEach((red, index) => expect(Math.abs(red - index * 60)).toBeLessThanOrEqual(8))
  })

  it('con orientación 6 sharp no puede rotar un animado, así que se rota cuadro por cuadro sin perder ninguno', async () => {
    const input = await animatedWebp({ orientation: 6, loop: 0 })
    // Es la razón del rodeo: `rotate()` sobre una imagen de varias páginas falla en sharp.
    await expect(sharp(input, { animated: true }).rotate().webp().toBuffer()).rejects.toThrow(/multi-page/)

    const result = await convertToWebp(input, 'giro.webp')

    expect(result.converted).toBe(true)
    expect(result.reason).toBe('metadata')
    const meta = await sharp(result.bytes).metadata()
    expect(meta.pages).toBe(3)
    expect(meta.delay).toEqual([100, 200, 300])
    expect(meta.loop).toBe(0)
    expect([meta.width, meta.height]).toEqual([10, 20])
    expect(meta.orientation).toBeUndefined()
    const reds = await frameReds(result.bytes, 3)
    reds.forEach((red, index) => expect(Math.abs(red - index * 60)).toBeLessThanOrEqual(8))
  })

  it('un animado limpio queda igual, byte por byte, con reason: unchanged', async () => {
    const input = await animatedWebp()
    const result = await convertToWebp(input, 'limpio.webp')
    expect(result.converted).toBe(false)
    expect(result.reason).toBe('unchanged')
    expect(result.filename).toBe('limpio.webp')
    expect(Buffer.compare(Buffer.from(result.bytes), input)).toBe(0)
  })

  it('un animado limpio y truncado lanza un error', async () => {
    const input = await animatedWebp()
    await expect(convertToWebp(input.subarray(0, input.length - 12), 'truncado.webp')).rejects.toThrow()
  })
})

describe('convertToWebp decide por el contenido, no por la extensión (S1)', () => {
  it('un PNG con extensión .webp se convierte a WebP con reason: format', async () => {
    const input = await sharp({ create: { width: 32, height: 16, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 0.5 } } })
      .png()
      .toBuffer()

    const result = await convertToWebp(input, 'logo.webp')

    expect(result.converted).toBe(true)
    expect(result.reason).toBe('format')
    expect(result.filename).toBe('logo.webp')
    expect(result.beforeBytes).toBe(input.length)
    expect(result.afterBytes).toBe(result.bytes.length)
    expect(Buffer.compare(Buffer.from(result.bytes), input)).not.toBe(0)
    const meta = await sharp(result.bytes).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.hasAlpha).toBe(true)
    expect([meta.width, meta.height]).toEqual([32, 16])
  })

  it('un JPEG con extensión .WEBP y EXIF se convierte, queda en .webp y pierde el exif', async () => {
    const input = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#336699' } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'x' } } })
      .toBuffer()
    expect((await sharp(input).metadata()).exif).toBeDefined()

    const result = await convertToWebp(input, 'foto.WEBP')

    expect(result.converted).toBe(true)
    expect(result.reason).toBe('format')
    expect(result.filename).toBe('foto.webp')
    const meta = await sharp(result.bytes).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.exif).toBeUndefined()
  })

  it('un JPEG con extensión .webp y orientación 6 se gira como cualquier JPEG', async () => {
    const result = await convertToWebp(await noisyJpeg(200, 100, 6), 'foto.webp')
    expect(result.reason).toBe('format')
    const meta = await sharp(result.bytes).metadata()
    expect([meta.width, meta.height]).toEqual([100, 200])
  })

  it('un contenido ilegible con extensión .webp sigue lanzando un error', async () => {
    await expect(convertToWebp(Buffer.from('esto no es una imagen'), 'roto.webp')).rejects.toThrow()
    const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#336699' } }).png().toBuffer()
    await expect(convertToWebp(png.subarray(0, 30), 'truncado.webp')).rejects.toThrow()
  })
})

describe('convertToWebp decide por el contenido para cualquier extensión (S9)', () => {
  const still = () => sharp({ create: { width: 40, height: 20, channels: 3, background: '#336699' } })
  const bytesEqual = (a: Uint8Array, b: Uint8Array) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0

  /** GIF animado de `delay.length` cuadros de 20×10 (el rojo de cada cuadro es 60 × índice), generado en memoria. */
  async function animatedGif(delay = [100, 200, 300], loop = 2) {
    const width = 20
    const height = 10
    const frames = await Promise.all(
      delay.map((_, index) => sharp({ create: { width, height, channels: 3, background: { r: index * 60, g: 50, b: 50 } } }).raw().toBuffer()),
    )
    return sharp(Buffer.concat(frames), { raw: { width, height: height * delay.length, channels: 3, pageHeight: height } })
      .gif({ delay, loop })
      .toBuffer()
  }

  it('un WebP limpio con extensión .png o .jpg queda igual, byte por byte, y se llama .webp', async () => {
    const input = await still().webp().toBuffer()
    for (const [name, expected] of [['cartel.png', 'cartel.webp'], ['cartel.JPG', 'cartel.webp'], ['cartel.jpeg', 'cartel.webp']]) {
      const result = await convertToWebp(input, name)
      expect(result.converted).toBe(false)
      expect(result.reason).toBe('unchanged')
      expect(result.filename).toBe(expected)
      expect(bytesEqual(result.bytes, input)).toBe(true)
      expect(result.beforeBytes).toBe(input.length)
      expect(result.afterBytes).toBe(input.length)
    }
  })

  it('un WebP con EXIF y extensión .jpg se vuelve a codificar sin exif, reason: metadata, y se llama .webp', async () => {
    const input = await still().webp().withMetadata({ exif: { IFD0: { Copyright: 'x' } } }).toBuffer()
    expect((await sharp(input).metadata()).exif).toBeDefined()

    const result = await convertToWebp(input, 'foto.jpg')

    expect(result.converted).toBe(true)
    expect(result.reason).toBe('metadata')
    expect(result.filename).toBe('foto.webp')
    const meta = await sharp(result.bytes).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.exif).toBeUndefined()
    expect([meta.width, meta.height]).toEqual([40, 20])
  })

  it('un WebP con orientación 6 y extensión .png se rota', async () => {
    const input = await still().webp().withMetadata({ orientation: 6 }).toBuffer()
    const result = await convertToWebp(input, 'giro.png')
    expect(result.reason).toBe('metadata')
    expect(result.filename).toBe('giro.webp')
    const meta = await sharp(result.bytes).metadata()
    expect([meta.width, meta.height]).toEqual([20, 40])
    expect(meta.orientation).toBeUndefined()
  })

  it('un WebP animado limpio con extensión .png conserva sus cuadros: se sube sin cambios como .webp', async () => {
    const input = await animatedWebp()
    const result = await convertToWebp(input, 'baile.png')
    expect(result.converted).toBe(false)
    expect(result.reason).toBe('unchanged')
    expect(result.filename).toBe('baile.webp')
    expect(bytesEqual(result.bytes, input)).toBe(true)
    const meta = await sharp(result.bytes).metadata()
    expect(meta.pages).toBe(3)
    expect(meta.delay).toEqual([100, 200, 300])
    expect(meta.loop).toBe(2)
  })

  it('un WebP animado con EXIF y extensión .png conserva cuadros, tiempos y repeticiones, y pierde el exif', async () => {
    const input = await animatedWebp({ exif: true })
    const result = await convertToWebp(input, 'baile.png')
    expect(result.converted).toBe(true)
    expect(result.reason).toBe('metadata')
    expect(result.filename).toBe('baile.webp')
    const meta = await sharp(result.bytes).metadata()
    expect(meta.pages).toBe(3)
    expect(meta.delay).toEqual([100, 200, 300])
    expect(meta.loop).toBe(2)
    expect(meta.exif).toBeUndefined()
  })

  it('un WebP animado truncado con extensión .png lanza un error', async () => {
    const input = await animatedWebp()
    await expect(convertToWebp(input.subarray(0, input.length - 12), 'truncado.png')).rejects.toThrow()
  })

  it('un GIF animado con extensión .png se convierte a WebP animado con los mismos cuadros, tiempos y repeticiones', async () => {
    const input = await animatedGif()
    const before = await sharp(input).metadata()
    expect(before.format).toBe('gif')
    expect(before.pages).toBe(3)

    const result = await convertToWebp(input, 'baile.png')

    expect(result.converted).toBe(true)
    expect(result.reason).toBe('format')
    expect(result.filename).toBe('baile.webp')
    expect(result.beforeBytes).toBe(input.length)
    expect(result.afterBytes).toBe(result.bytes.length)
    const meta = await sharp(result.bytes).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.pages).toBe(3)
    expect(meta.delay).toEqual([100, 200, 300])
    expect(meta.loop).toBe(2)
    expect([meta.width, meta.height]).toEqual([20, 10])
    expect(meta.exif).toBeUndefined()
    const reds = await frameReds(result.bytes, 3)
    reds.forEach((red, index) => expect(Math.abs(red - index * 60)).toBeLessThanOrEqual(8))
  })

  it('un GIF animado con extensión .gif también se convierte a WebP animado', async () => {
    const result = await convertToWebp(await animatedGif([50, 70], 0), 'luces.gif')
    expect(result.filename).toBe('luces.webp')
    const meta = await sharp(result.bytes).metadata()
    expect(meta.pages).toBe(2)
    expect(meta.delay).toEqual([50, 70])
    expect(meta.loop).toBe(0)
  })

  it('un GIF de un solo cuadro se convierte a un WebP de un cuadro', async () => {
    const input = await still().gif().toBuffer()
    const result = await convertToWebp(input, 'fijo.png')
    expect(result.reason).toBe('format')
    expect(result.filename).toBe('fijo.webp')
    const meta = await sharp(result.bytes).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.pages ?? 1).toBe(1)
  })

  it('un JPEG y un PNG normales se comportan como antes: WebP de un cuadro con reason: format', async () => {
    const jpeg = await convertToWebp(await noisyJpeg(64, 48), 'flyer.jpg')
    const png = await convertToWebp(await still().png().toBuffer(), 'flyer.png')
    for (const result of [jpeg, png]) {
      expect(result.converted).toBe(true)
      expect(result.reason).toBe('format')
      expect(result.filename).toBe('flyer.webp')
      const meta = await sharp(result.bytes).metadata()
      expect(meta.format).toBe('webp')
      expect(meta.pages ?? 1).toBe(1)
    }
  })

  it('un contenido ilegible con extensión .png sigue lanzando un error', async () => {
    await expect(convertToWebp(Buffer.from('esto no es una imagen'), 'roto.png')).rejects.toThrow()
  })
})

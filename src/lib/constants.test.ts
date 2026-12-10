import { describe, expect, it } from 'vitest'
import { OG_IMAGE_HEIGHT, OG_IMAGE_SUFFIX, OG_IMAGE_WIDTH } from './constants'

describe('recorte de la imagen Open Graph (S8)', () => {
  it('exporta las medidas 1200 × 630', () => {
    expect(OG_IMAGE_WIDTH).toBe(1200)
    expect(OG_IMAGE_HEIGHT).toBe(630)
  })

  it('el sufijo codifica el ancho y el alto exportados, recortados al centro y en JPEG', () => {
    expect(OG_IMAGE_SUFFIX.startsWith('?')).toBe(true)
    const params = new URLSearchParams(OG_IMAGE_SUFFIX.slice(1))
    expect(params.get('w')).toBe(String(OG_IMAGE_WIDTH))
    expect(params.get('h')).toBe(String(OG_IMAGE_HEIGHT))
    expect(params.get('fit')).toBe('crop')
    expect(params.get('crop')).toBe('center')
    expect(params.get('fm')).toBe('jpg')
    expect(params.get('q')).toBe('80')
  })

  it('es exactamente el sufijo que las consultas pedían antes', () => {
    expect(OG_IMAGE_SUFFIX).toBe('?w=1200&h=630&fit=crop&crop=center&fm=jpg&q=80')
  })
})

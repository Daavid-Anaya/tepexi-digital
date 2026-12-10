import { describe, expect, it } from 'vitest'
import { settingsQuery } from './settings'

describe('settingsQuery (S7)', () => {
  it('pide la imagen Open Graph por defecto recortada a 1200x630 en JPEG', () => {
    expect(settingsQuery).toContain(
      '"ogImageUrl": seoDefaults.ogImage.asset->url + "?w=1200&h=630&fit=crop&crop=center&fm=jpg&q=80"',
    )
  })

  it('no cambia el resto de la configuración', () => {
    expect(settingsQuery).toContain('"heroImageUrl": heroImage.asset->url,')
    expect(settingsQuery).toContain('"ogImageAlt": seoDefaults.ogImage.alt')
  })
})

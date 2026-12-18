import { describe, expect, it } from 'vitest'
import nextConfig from './next.config'

describe('next.config redirects', () => {
  it('redirects /servicios to /mapa with a temporary HTTP redirect', async () => {
    const redirects = (await nextConfig.redirects?.()) ?? []

    expect(redirects).toContainEqual({ source: '/servicios', destination: '/mapa', permanent: false })
  })
})

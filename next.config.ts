import type { NextConfig } from 'next'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = dirname(fileURLToPath(import.meta.url))

const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: 'security',
  },
  turbopack: {
    root: projectRoot,
  },
  // /servicios todavía no tiene listado (sus detalles en /servicios/[slug] se mantienen):
  // se redirige a nivel HTTP, porque un redirect() dentro de una página que se envía por
  // streaming después de (site)/loading.tsx responde 200 con los metadatos por defecto.
  redirects: async () => [{ source: '/servicios', destination: '/mapa', permanent: false }],
  headers: async () => [
    // F-37: caché inmutable de larga duración para los recursos estáticos de /public/images/
    {
      source: '/images/(.*)',
      headers: [
        {
          key: 'Cache-Control',
          value: 'public, max-age=31536000, immutable',
        },
      ],
    },
    {
      source: '/(.*)',
      headers: [
        {
          key: 'X-Content-Type-Options',
          value: 'nosniff',
        },
        {
          key: 'X-Frame-Options',
          value: 'DENY',
        },
        {
          key: 'Referrer-Policy',
          value: 'strict-origin-when-cross-origin',
        },
        {
          key: 'Permissions-Policy',
          value: 'camera=(), microphone=(), geolocation=()',
        },
        {
          key: 'X-DNS-Prefetch-Control',
          value: 'on',
        },
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=63072000; includeSubDomains; preload',
        },
      ],
    },
  ],
  images: {
    // Agrega un breakpoint de 412px para viewports móviles (ancho común de teléfono).
    // Así el srcset del hero incluye un tamaño exacto para móvil y el
    // navegador descarga ~80KB en lugar de ~120KB en conexiones lentas.
    imageSizes: [412, 640, 750, 828, 1080, 1200, 1920],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cdn.sanity.io',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
      },
    ],
  },
}

export default nextConfig

# 🌵 Tepexi Digital

[![CI](https://github.com/Daavid-Anaya/tepexi-digital/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Daavid-Anaya/tepexi-digital/actions/workflows/ci.yml)
[![Security Audit](https://github.com/Daavid-Anaya/tepexi-digital/actions/workflows/security-audit.yml/badge.svg?branch=main)](https://github.com/Daavid-Anaya/tepexi-digital/actions/workflows/security-audit.yml)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
[![Node.js 26](https://img.shields.io/badge/node-26.x-339933.svg?logo=nodedotjs&logoColor=white)](.nvmrc)

> *Donde los fósiles cuentan historias y los sabores no se olvidan.*

Portal de turismo y promoción cultural de **Tepexi de Rodríguez**, Puebla. Reúne lugares, gastronomía, servicios, agenda de eventos, cultura y un mapa interactivo en un solo sitio, y el equipo local administra el contenido sin tocar código.

**[Ver el sitio →](https://tepexidigital.com.mx)** · [Inicio rápido](#inicio-rápido) · [Documentación](#documentación) · [Contribuir](CONTRIBUTING.md)

## Cómo funciona

```mermaid
flowchart LR
  equipo([Equipo local]) -->|edita y publica| studio["Sanity Studio<br/>/studio"]
  studio --> sanity[(Sanity)]
  sanity -->|contenido| sitio["Sitio Next.js<br/>en Vercel"]
  sanity -->|webhook al publicar| revalidate["/api/revalidate"]
  revalidate -->|renueva la caché| sitio
  sitio --> visitante([Visitantes])
  visitante -->|formulario de contacto| resend[Resend]
```

**Stack:** Next.js 16 (App Router), React 19, TypeScript 5, Sanity 6, Tailwind CSS 4, Leaflet, Resend, Upstash Redis y Vercel. Las versiones exactas están en [`package.json`](package.json).

## Requisitos previos

- [Git](https://git-scm.com)
- [Node.js](https://nodejs.org) `26.13.1` (fijado en `.nvmrc` y `.node-version`)
- [pnpm](https://pnpm.io) `10.32.1` (fijado en `package.json`)

Node.js 26 ya no incluye Corepack. Si no tienes pnpm, instálalo con `npm install -g pnpm@10.32.1`.

## Inicio rápido

1. Clona el repositorio e instala las dependencias:

   ```bash
   git clone https://github.com/Daavid-Anaya/tepexi-digital.git
   cd tepexi-digital
   pnpm install --frozen-lockfile
   ```

2. Crea un archivo `.env.local` en la raíz con el proyecto público de Sanity. No necesitas ningún token para ver el contenido publicado:

   ```dotenv
   NEXT_PUBLIC_SANITY_PROJECT_ID=45s7lmkb
   NEXT_PUBLIC_SANITY_DATASET=production
   ```

3. Inicia el servidor de desarrollo:

   ```bash
   pnpm dev
   ```

Abre <http://localhost:3000>. El Studio está en <http://localhost:3000/studio> y requiere una cuenta con acceso al proyecto de Sanity. Usa el puerto 3000: en otro, el Studio no carga si ese origen no está autorizado en la configuración de CORS de Sanity.

> Sin esas dos variables, todas las páginas fallan con ``Configuration must contain `projectId` ``.

## Uso

| Comando | Qué hace |
|---------|----------|
| `pnpm dev` | Servidor de desarrollo |
| `pnpm build` / `pnpm start` | Build de producción y servidor que lo ejecuta |
| `pnpm lint` | ESLint |
| `pnpm test` | Pruebas unitarias |
| `pnpm typecheck` | Verificación de tipos |
| `pnpm audit:prod` | Vulnerabilidades altas y críticas en dependencias de producción |
| `pnpm evento:create` | Crea un evento como borrador en Sanity ([guía](docs/carga-asistida.md#eventos)) |
| `pnpm platillo:create` | Crea un platillo como borrador en Sanity ([guía](docs/carga-asistida.md#platillos)) |

### Contenido en Sanity

| Tipo | Descripción |
|------|-------------|
| `lugar` | Puntos de interés con imágenes, descripción y coordenadas |
| `gastronomia` | Platillos y establecimientos locales |
| `servicio` | Servicios disponibles para visitantes |
| `evento` | Agenda de eventos con fecha y lugar |
| `categoria` | Taxonomía transversal del contenido |
| `settings` | Singleton de SEO, branding y contacto |

## Variables de entorno

[`.env.example`](.env.example) es la plantilla de `.env.local`. En local solo son obligatorias las dos primeras; agrega las demás según lo que vayas a probar. **Nunca subas `.env.local` al repositorio.**

| Variable | Local | Producción | Uso |
|----------|-------|------------|-----|
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | **Sí** | **Sí** | Proyecto de Sanity |
| `NEXT_PUBLIC_SANITY_DATASET` | **Sí** | **Sí** | Dataset de Sanity |
| `NEXT_PUBLIC_SITE_URL` | No | **Sí** | URL pública base del sitio |
| `RESEND_API_KEY` | Para probar el contacto | **Sí** | Envío del formulario de contacto |
| `CONTACT_RECIPIENT_EMAIL` | Para probar el contacto | **Sí** | Destino del formulario de contacto |
| `SANITY_REVALIDATE_SECRET` | Para probar el webhook | **Sí** | Firma del webhook de Sanity hacia `/api/revalidate` |
| `SANITY_DRAFT_SECRET` | Para probar borradores | **Sí** | Habilita `/api/draft-mode/enable` |
| `SANITY_API_READ_TOKEN` | Para borradores y carga asistida | Para borradores | Lectura desde el servidor |
| `SANITY_API_BROWSER_TOKEN` | Para probar borradores | Para borradores | Vista previa en vivo en el navegador, solo en modo borrador |
| `UPSTASH_REDIS_REST_URL`<br>`UPSTASH_REDIS_REST_TOKEN` | No (usa memoria) | **Sí** | [Rate limiting](docs/rate-limiting.md). También se aceptan `KV_REST_API_URL` y `KV_REST_API_TOKEN` |
| `SANITY_API_WRITE_TOKEN` | Para carga asistida | **Nunca** | Token con rol Editor que usan los scripts de [carga asistida](docs/carga-asistida.md) |
| `NEXT_PUBLIC_GOOGLE_ANALYTICS_ID` | No | Opcional | Google Analytics |

## Estructura del proyecto

```text
.agents/skills/       # Skills para crear eventos y platillos con un agente
docs/                 # Guías extensas
scripts/              # Carga asistida de contenido
src/
├── app/
│   ├── (site)/       # Páginas públicas
│   ├── api/          # Route handlers: revalidación y modo borrador
│   └── studio/       # Sanity Studio embebido
├── actions/          # Server Actions (contacto)
├── components/       # Componentes de React
├── lib/              # Datos, metadatos y utilidades compartidas
├── sanity/           # Cliente, consultas y schemas
├── types/            # Tipos globales
└── proxy.ts          # Content Security Policy
test/                 # Configuración y mocks de Vitest
```

## Pruebas

Las pruebas usan [Vitest](https://vitest.dev) y viven junto al código que cubren (`*.test.ts`, `*.test.tsx`). No necesitan variables de entorno.

```bash
pnpm test                                    # todas
pnpm test src/lib/event-schedule.test.ts     # un solo archivo
```

## Documentación

- [Carga asistida de contenido](docs/carga-asistida.md): crear eventos y platillos desde un JSON o con un agente.
- [Operación](docs/operacion.md): deploy, rollback, rotación de secretos, alertas y riesgos conocidos.
- [Rate limiting](docs/rate-limiting.md): límites, almacenamiento y comportamiento ante fallas.

## Contribuir

Recibimos errores, propuestas y correcciones de contenido mediante [issues](https://github.com/Daavid-Anaya/tepexi-digital/issues/new/choose). No aceptamos pull requests externos: el código lo mantiene el equipo del proyecto. Los detalles están en [CONTRIBUTING.md](CONTRIBUTING.md).

Si encuentras una vulnerabilidad, [repórtala en privado](https://github.com/Daavid-Anaya/tepexi-digital/security/advisories/new).

## Licencia y contacto

Distribuido bajo la licencia [MIT](LICENSE). © 2026 David Villegas Anaya.

Para temas del sitio o del municipio, usa el [formulario de contacto](https://tepexidigital.com.mx/contacto).

---

*Hecho con orgullo para Tepexi de Rodríguez, Puebla 🇲🇽*

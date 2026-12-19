# 🌵 Tepexi Digital

> *Donde los fósiles cuentan historias y los sabores no se olvidan.*

Portal de turismo y promoción digital de **Tepexi de Rodríguez**, Puebla. Un municipio enclavado en la Mixteca Poblana — tierra de dinosaurios, mezcal artesanal, arquitectura colonial y cielos que no tienen competencia.

El sitio reúne lugares, gastronomía, servicios, eventos, cultura, mapa interactivo y contacto ciudadano en una sola experiencia pública.

---

## ✦ ¿Qué es esto?

Un sitio web público para promoción turística y cultural que cubre:

- 📍 **Lugares** — los rincones que vale la pena conocer
- 🍜 **Gastronomía** — la cocina que define a Tepexi
- 🛍️ **Servicios** — lo que el municipio ofrece a quienes lo visitan
- 🎉 **Eventos** — la agenda que mantiene vivo al pueblo
- 🗺️ **Mapa interactivo** — para orientarse sin perderse
- 🏛️ **Cultura** — tradiciones, historia e identidad
- ✉️ **Contacto** — Contacto con nuestro equipo local.

El contenido es gestionado por el equipo local desde un **Sanity Studio embebido** (`/studio`) — sin necesidad de tocar código.

---

## ⚙️ Stack técnico

```text
Next.js 16.2.9 (App Router)
React 19.2.4
Sanity v5 + Studio embebido
Tailwind CSS v4
Leaflet + React Leaflet
Resend
Vercel Analytics + Vercel Speed Insights
TypeScript 5
```

### Runtime fijado

- **Node.js:** `26.13.1` (`.node-version` y `.nvmrc`)
- **engines.node:** `26.x`
- **pnpm:** `10.32.1` (`packageManager`)

Usa exactamente esas versiones en local y CI para evitar diferencias de build o dependencias nativas. Vercel toma la versión mayor de `engines.node` y administra las versiones menores y los parches, así que la versión exacta del build y de las Functions puede diferir de la fijada en local.

---

## 🚀 Scripts principales

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm lint
pnpm test
pnpm typecheck
pnpm build
pnpm audit:prod
```

---

## 🔐 Variables de entorno

Copiá `.env.example` a `.env.local` para desarrollo. Variables usadas por runtime:

| Variable | Requerida | Uso |
|----------|-----------|-----|
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | Sí | Proyecto de Sanity para contenido público |
| `NEXT_PUBLIC_SANITY_DATASET` | Sí | Dataset de Sanity |
| `SANITY_API_READ_TOKEN` | Según flujo | Lectura server-side / draft data. `pnpm evento:create` lee con este token (lugares, duplicados, `--dry-run`, `--list-lugares`); `pnpm platillo:create` también (categorías, duplicados, `--dry-run`, `--list-categorias`) |
| `SANITY_API_BROWSER_TOKEN` | Según flujo | Draft mode browser-safe token |
| `SANITY_API_WRITE_TOKEN` | Solo local | Solo para escribir con `pnpm evento:create` o `pnpm platillo:create` (subir las imágenes, crear el borrador y borrar las imágenes recién subidas si la creación falla y nadie las usa); no se pide en `--dry-run` ni en `--list-lugares` / `--list-categorias`. Token con rol Editor, solo en `.env.local`; nunca en Vercel |
| `SANITY_DRAFT_SECRET` | Sí | Habilitar `/api/draft-mode/enable` |
| `SANITY_REVALIDATE_SECRET` | Sí | Validar webhook de Sanity hacia `/api/revalidate` |
| `RESEND_API_KEY` | Sí | Envío del formulario de contacto |
| `CONTACT_RECIPIENT_EMAIL` | Sí | Destino del formulario de contacto |
| `NEXT_PUBLIC_SITE_URL` | Sí | URL pública base del sitio |
| `NEXT_PUBLIC_GOOGLE_ANALYTICS_ID` | Opcional | Google Analytics si se desea doble medición |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Sí en producción | Almacenamiento compartido del rate limiting (Upstash Redis). También se aceptan `KV_REST_API_URL` / `KV_REST_API_TOKEN`, que crea la integración de Vercel Marketplace |

### Rate limiting

- **Límites:** contacto, 5 intentos por IP cada 900 s; `POST /api/revalidate`, 30 solicitudes por IP cada 60 s (`src/lib/constants.ts`).
- **Algoritmo:** ventana fija que inicia con la primera solicitud de cada clave. No es una ventana deslizante: un cliente puede agotar su cuota al final de una ventana y volver a hacerlo al inicio de la siguiente.
- **Almacenamiento:** Upstash Redis (plan gratuito), con un script Lua atómico, así que los contadores se comparten entre instancias y sobreviven reinicios. Sin esas variables, en desarrollo se usa un contador en memoria. En producción, la falta de configuración se trata como una falla del almacenamiento.
- **IP del cliente:** se usa `x-real-ip` y, si falta, el primer valor de `x-forwarded-for`. Vercel sobrescribe ambos con la IP pública del cliente. Las solicitudes sin una IP válida comparten la clave `unknown`.
- **Clave por cliente:** una IPv4 usa su dirección completa. Una IPv6 se agrupa por su prefijo `/64` (por ejemplo, `2001:db8:1:2::/64`), la asignación habitual de un hogar o servidor, para que rotar direcciones dentro del bloque no evada los límites. Las formas comprimida y expandida de una dirección producen la misma clave, y una IPv4 mapeada en IPv6 (`::ffff:a.b.c.d`) usa la clave de su IPv4.
- **Si el almacenamiento falla o tarda más de 2 s:** el formulario de contacto se bloquea y muestra «El formulario no está disponible en este momento», para que nadie use la falla para enviar correos sin límite. `/api/revalidate` continúa, porque la firma del webhook lo sigue protegiendo y bloquearlo dejaría el contenido desactualizado. Las dos fallas se registran como `[rate-limit] shared store request failed` o `[rate-limit] shared store is not configured`.
- **Tiempo de espera:** al cumplirse los 2 s, la solicitud HTTP a Upstash se cancela, no solo se deja de esperar, y no se reintenta. Si Upstash ya había ejecutado el script, ese incremento queda contado: la cancelación libera la función, pero no revierte el contador. Si la cancelación no lograra cortar la solicitud, un límite de respaldo de 2,25 s devuelve `unavailable` de todos modos.
- **Reintento:** ante un error de red, el cliente reintenta una vez (`retries: 1`). Si la conexión se pierde después de que Redis ejecutó el script, el reintento cuenta esa solicitud dos veces. Solo puede contar de más, nunca permite más solicitudes de las debidas, y se acepta a cambio de tolerar fallas de red transitorias.
- **Al bloquear:** contacto indica los minutos de espera y `/api/revalidate` responde HTTP 429 con `Retry-After` en segundos.

### Validación mínima antes de deploy

1. Confirmar que `SANITY_REVALIDATE_SECRET` exista en Vercel.
2. Confirmar que `RESEND_API_KEY` y `CONTACT_RECIPIENT_EMAIL` estén configuradas.
3. Confirmar que las variables de Upstash existan en Vercel para los entornos Production y Preview. Los previews también corren con `NODE_ENV=production`, así que sin ellas el formulario de contacto queda deshabilitado.
4. Verificar que `NEXT_PUBLIC_SITE_URL` coincida con el dominio productivo.

---

## 🗂️ Estructura del proyecto

```text
src/
├── app/
│   ├── (site)/           # Rutas públicas
│   ├── api/              # Route handlers
│   └── studio/           # Sanity Studio
├── actions/              # Server Actions
├── components/           # Componentes reutilizables
├── lib/                  # Utilidades compartidas
├── sanity/               # Cliente, live queries y schemas
└── types/                # Tipos globales
```

---

## 📝 Contenido en Sanity

| Tipo | Descripción |
|------|-------------|
| `lugar` | Puntos de interés con imágenes, descripción y coordenadas |
| `gastronomia` | Platillos y establecimientos locales (carga asistida con `pnpm platillo:create`) |
| `servicio` | Servicios disponibles para visitantes |
| `evento` | Agenda de eventos con fecha y lugar |
| `categoria` | Taxonomía transversal del contenido |
| `settings` | Singleton de SEO, branding y contacto |

### Carga asistida de eventos

`scripts/create-evento.mts` crea un evento **como borrador** a partir de un JSON; se publica desde el Studio. Valida el horario con la misma regla que el Studio, rechaza duplicados (mismo slug, o mismo título el mismo día), enlaza el lugar si existe en el directorio y sube la imagen.

La imagen se convierte **automáticamente** a WebP (calidad 80 %) antes de subirla: respeta la orientación EXIF, conserva dimensiones y transparencia y se sube con extensión `.webp`. Nadie necesita convertirla a mano. El formato se decide por el **contenido**, no por la extensión (`.jpg`, `.jpeg`, `.png` o `.webp`). Un WebP siempre se decodifica para validarlo, aunque se llame `.png` o `.jpg`: si trae metadatos (EXIF, XMP o IPTC, que pueden incluir la ubicación GPS) u orientación distinta de 1, se rota y se vuelve a codificar a WebP 80 % **sin metadatos**; si está limpio se sube sin cambios, siempre con nombre `.webp`. Un archivo `.webp` que en realidad es un PNG o un JPEG se convierte como cualquier otra imagen. Una imagen animada (un WebP animado o un GIF animado, aunque se llame `.png`) se convierte a WebP animado y conserva todos sus cuadros, sus tiempos y sus repeticiones; nada se aplana a un solo cuadro. La conversión es en memoria (no escribe ningún archivo) y `--dry-run` la hace y muestra `Imagen: <antes> → <después> (WebP 80 %)` (o `(WebP 80 %, sin metadatos)` para un WebP que se volvió a codificar, o `Imagen: <tamaño> (ya es WebP; se sube sin cambios)`). Si falla, sale con `1` y no escribe en Sanity: `No se pudo leer la imagen <ruta>: <motivo>` (el archivo no se pudo leer), `La imagen WebP no es válida: <motivo>` (un `.webp` corrupto) o `No se pudo convertir la imagen a WebP: <motivo>` (cualquier otro archivo que no es una imagen válida). Usa `sharp` (devDependency).

```bash
pnpm evento:create --list-lugares          # nombres exactos de los lugares
pnpm evento:create evento.json --dry-run   # valida sin escribir
pnpm evento:create evento.json             # crea el borrador e imprime el enlace al Studio
```

Códigos de salida: `0` = listo; `1` = el evento no pasa la validación, está duplicado o el lugar es ambiguo; `2` = uso incorrecto, faltan variables en `.env.local` (`Faltan variables en .env.local: ...`) o falló Sanity. Si la creación falla después de subir la imagen, el script solo borra la imagen cuando es seguro: Sanity deduplica las subidas por contenido, así que antes de subir busca por SHA-1 si la imagen ya existía y nunca borra una que ya estaba ni una que otro documento use. Si la creación devolvió un error pero el borrador sí existe, no borra nada, lo avisa con el enlace al Studio y sale con `0`. En cualquier otro caso sale con `2`, muestra el error de Sanity e informa qué pasó con la imagen: `se borró`, `ya existía en Sanity; no se borró`, `la usa otro documento; no se borró` o `quedó sin usar en Sanity` (si el borrado falló; se puede borrar desde el Studio).

> No corras dos cargas a la vez: el control de duplicados no es atómico y dos corridas simultáneas pueden crear el mismo evento dos veces.

La `description` del JSON acepta un Markdown reducido que el script convierte a los bloques del Studio: `## `, `### ` y `#### ` (títulos), `> ` (cita), `!!! ` (aviso), `- ` y `1. ` (listas, una línea por ítem), `**negrita**`, `*cursiva*`, `==resaltado==` y `[texto](https://…)` (solo `http:`, `https:` o `mailto:`); `\*`, `\=`, `\[`, `\]`, `` \` ``, `\!`, `\|` y `\\` escriben el carácter literal, y hay que usarlos cuando esos caracteres son texto (`*`, `==`, `[`, `]`, `` ` ``, `![`, una `|` al inicio de la línea). Si algo no se admite (`# `, `#####`, listas, títulos, citas y avisos con sangría, imágenes, código, tablas, marcas sin cerrar), el script sale con `1` e indica la línea. Con `image`, el evento también usa esa imagen para compartir en redes (`seo.ogImage`, sin subirla otra vez); su texto alternativo es el de la imagen, o `seo.ogImageAlt` si se indica (sin `image` es un error).

El flujo para armarlo desde un flyer o un post está en la skill del proyecto `.agents/skills/tepexi-evento/SKILL.md`, y el formato del JSON en `.agents/skills/tepexi-evento/references/contrato.md`: pedile al agente "subí este evento" y adjuntá el material.

Antes del primer uso, creá el token de escritura: en [sanity.io/manage](https://www.sanity.io/manage), entrá al proyecto, abrí **API → Tokens → Add API token**, elegí el permiso **Editor** y guardalo como `SANITY_API_WRITE_TOKEN` en `.env.local`.

### Carga asistida de platillos

`scripts/create-platillo.mts` crea un platillo (`gastronomia`) **como borrador** a partir de un JSON; se publica desde el Studio. Valida el JSON completo con las mismas reglas que el Studio (todos los errores juntos), resuelve la categoría por nombre entre las categorías de gastronomía publicadas, rechaza duplicados (mismo slug, o mismo título sin importar acentos, mayúsculas ni espacios repetidos) y sube todas las imágenes. Usa los mismos tokens y la misma conversión automática a WebP que `pnpm evento:create` (ver arriba); cada archivo se lee, convierte y sube una sola vez aunque varias partes del platillo lo usen.

```bash
pnpm platillo:create --list-categorias          # nombres exactos de las categorías de gastronomía publicadas
pnpm platillo:create platillo.json --dry-run    # valida sin escribir y muestra el borrador y las imágenes
pnpm platillo:create platillo.json              # crea el borrador e imprime el enlace al Studio
```

Resumen del JSON (las rutas de imagen son relativas al JSON; `.jpg`, `.jpeg`, `.png` o `.webp`):

- Obligatorios: `title` y `category` (el nombre de la categoría, tal como lo muestra `--list-categorias`). `slug` es opcional (se deriva del título; máximo 96 caracteres).
- Texto: `introduction` y `description` en el mismo Markdown reducido que la descripción de un evento; `origin`, `priceRange` (`"$"`, `"$$"` o `"$$$"`), `difficulty` (`facil`, `medio` o `avanzado`) y `dishType` (lista de `antojitos`, `caldos-sopas`, `platos-fuertes`, `bebidas`, `postres-dulces`).
- Imágenes: `images` (galería; cada una con `path` y `alt`, o `decorative: true`), `descriptionImage` (`path` y `alt`) y, en cada ingrediente, `image` (`path` y `alt`). La primera imagen de la galería también es la imagen para redes (`seo.ogImage`, sin subirla otra vez); su texto alternativo es el de la imagen, o `seo.ogImageAlt` si se indica (sin galería es un error).
- `keyIngredients`: lista de `{ name, description?, icon?, image? }` con `icon` de `utensils`, `flame`, `leaf` o `grain`. La página espera 5 tarjetas y la 4.ª es de tipo imagen; si no se cumple, el script avisa pero crea el borrador.
- `preparationSteps`: lista de `{ title, description, durationMinutes? }` (minutos enteros).
- Formatos estructurados: `preparationTime` (minutos) y `servings` son `{ "min", "max"? }` con enteros positivos; `season` es `{ "allYear": true }` o `{ "startMonth", "endMonth" }` (meses de 1 a 12); `quote` es `{ "text", "author" }`; `seo` admite `metaTitle` (≤ 60 caracteres), `metaDescription` (≤ 125) y `ogImageAlt` (pasar el límite solo avisa).

Los avisos salen por stderr con el prefijo `Aviso:`. Códigos de salida: `0` = listo; `1` = el platillo no pasa la validación, está duplicado, la categoría no existe (el error lista las disponibles) o es ambigua, o falta un archivo de imagen o no se puede convertir; `2` = uso incorrecto, faltan variables en `.env.local` (`Faltan variables en .env.local: ...`) o falló Sanity. El token de escritura solo se pide en una creación real, no en `--dry-run` ni en `--list-categorias`. Si la creación falla después de subir imágenes, la limpieza es la misma que la de eventos: solo borra imágenes recién subidas que nadie usa y nunca una que Sanity ya tuviera.

> No corras dos cargas a la vez: el control de duplicados no es atómico y dos corridas simultáneas pueden crear el mismo platillo dos veces.

El flujo para armarlo desde textos, recetas o referencias está en la skill del proyecto `.agents/skills/tepexi-platillo/SKILL.md`, y el formato del JSON en `.agents/skills/tepexi-platillo/references/contrato.md`: pedile al agente "subí este platillo" y pasale el material.

---

## ✅ Política de CI/CD y auditoría

### Checks que deben quedar como requeridos en branch protection

- `CI / verify`
- `Security Audit / audit`

### Qué valida CI en cada PR

1. `pnpm install --frozen-lockfile`
2. `pnpm lint`
3. `pnpm test`
4. `pnpm typecheck`
5. `pnpm build`

### Política de dependencias

- `pnpm audit:prod` **bloquea** vulnerabilidades **high** y **critical** en dependencias de producción.
- No se silencian vulnerabilidades con `|| echo warning`.
- Si aparece una excepción temporal, debe documentarse en un issue operativo con fecha de vencimiento, owner y plan de remediación antes de relajar la política.

---

## 📈 Observabilidad operativa

La app ahora expone telemetría de bajo riesgo sin secretos extra:

- **Vercel Analytics** renderizado en layout público.
- **Logs estructurados** para:
  - fallos de contacto / Resend,
  - fallos o configuración faltante de revalidación,
  - fallback a mocks de Sanity,
  - error boundary público,
  - fallo de mosaicos del mapa.

### Qué revisar en logs

- `[contact] ...`
- `[revalidate] ...`
- `[mock-fallback] ...`
- `[site-error-boundary] ...`
- `[map] ...`

### Umbrales de alerta y escalación

- **P1 inmediata:** cualquier log de configuración faltante en producción (`[revalidate] missing SANITY_REVALIDATE_SECRET configuration`, `[contact] contact form configuration is incomplete`) o cualquier `[mock-fallback]` nuevo en producción.
- **P1 inmediata:** 2 o más errores `5xx` de revalidación en 10 minutos, o webhook con firma inválida repetido después de una rotación ya validada.
- **P2 (investigar en < 30 min):** 3 o más fallos de envío `[contact] sendContactMessage failed` en 15 minutos.
- **P2 (investigar en < 30 min):** fallback visible del mapa reportado por usuarios o repetido en logs.
- **Escalación:** avisar a responsable de plataforma/Vercel y a responsable CMS cuando falle revalidación; avisar a responsable de atención/contacto cuando falle Resend; si el impacto es público, promover rollback o publicar canal alternativo mientras se corrige.

---

## 📦 Runbook de deploy, rollback y operación

### Deploy a producción en Vercel

1. Abrir PR y esperar `CI` + `Security Audit` en verde.
2. Mergear a `main`.
3. Verificar que Vercel genere deployment productivo sin errores de build.
4. Confirmar variables de entorno productivas antes de promover cualquier cambio manual.

### Promover un deployment

Si necesitas promover manualmente un deployment previo:

1. Abrí el proyecto en Vercel.
2. Entrá a **Deployments**.
3. Seleccioná el deployment validado.
4. Usa **Promote to Production**.
5. Ejecutá los checks post-deploy listados abajo.

### Rollback

Ante incidente productivo:

1. Abrí **Deployments** en Vercel.
2. Elegí el último deployment sano.
3. Usa **Promote to Production** para rollback inmediato.
4. Confirmá formulario de contacto, carga de contenido Sanity y páginas principales.
5. Abrí incidente o issue con causa raíz y timestamp del rollback.

### Validación de webhook de Sanity / revalidación

1. Confirmar `SANITY_REVALIDATE_SECRET` en Vercel.
2. Verificar que el webhook en Sanity apunte a `https://tepexidigital.com.mx/api/revalidate`.
3. Publicar un cambio menor en Sanity.
4. Confirmar respuesta `200` del webhook.
5. Revisar logs; no debe aparecer `[revalidate] invalid webhook signature`.
6. Verificar en la siguiente visita/request que el contenido se recargue con datos frescos del tag `sanity` expirado por el webhook.

### Rotación de secretos

#### `SANITY_REVALIDATE_SECRET`

1. Generar nuevo secreto.
2. Actualizar primero en Vercel.
3. Actualizar después el webhook en Sanity.
4. Repetir validación de webhook.
5. Revocar el secreto anterior.

#### `SANITY_DRAFT_SECRET`

1. Generar nuevo secreto.
2. Actualizar en Vercel.
3. Validar acceso controlado a draft mode.
4. Revocar el valor anterior.

#### `RESEND_API_KEY`

1. Crear nueva key en Resend.
2. Actualizar en Vercel.
3. Enviar mensaje de prueba desde `/contacto`.
4. Verificar recepción en `CONTACT_RECIPIENT_EMAIL`.
5. Revocar la key anterior.

### Recuperación del formulario de contacto / Resend

Si `/contacto` falla:

1. Revisar logs `[contact]` en Vercel.
2. Confirmar `RESEND_API_KEY` y `CONTACT_RECIPIENT_EMAIL`.
3. Verificar dominio/remitente permitido en Resend.
4. Ejecutar envío manual de prueba.
5. Si Resend sigue degradado, publicar aviso operativo y canal alternativo de contacto hasta restaurar el servicio.

### Checks post-deploy

Validar al menos:

1. Home carga y renderiza hero.
2. `/lugares`, `/gastronomia`, `/agenda` y `/mapa` responden.
3. `/contacto` envía un mensaje de prueba.
4. `/studio` abre correctamente para el equipo autorizado.
5. Sanity webhook revalida contenido.
6. No hay logs nuevos de `[mock-fallback]` en producción salvo incidente conocido.

---

## ⚠️ Riesgos conocidos / trabajo futuro

- **Mapa y proveedor de tiles:** ahora existe fallback visible si fallan los mosaicos, pero depende de OpenStreetMap. Si el mapa pasa a ser flujo crítico, conviene agregar monitoreo externo o proveedor redundante.

---

*Hecho con orgullo para Tepexi de Rodríguez, Puebla 🇲🇽*

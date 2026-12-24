# Carga asistida de contenido

Dos scripts crean contenido en Sanity **como borrador** a partir de un JSON: `pnpm evento:create` y `pnpm platillo:create`. Siempre se publica desde el Studio.

## Antes del primer uso

Ambos scripts leen las variables de `.env.local`:

- Para leer (`--dry-run`, `--list-lugares`, `--list-categorias`): `NEXT_PUBLIC_SANITY_PROJECT_ID`, `NEXT_PUBLIC_SANITY_DATASET` y `SANITY_API_READ_TOKEN`.
- Para crear el borrador, además: `SANITY_API_WRITE_TOKEN`. Con él se suben las imágenes, se crea el borrador y, si la creación falla, se borran las imágenes recién subidas que nadie usa.

Para obtener el token de escritura, entra a [sanity.io/manage](https://www.sanity.io/manage), abre el proyecto y ve a **API → Tokens → Add API token**. Elige el permiso **Editor** y guárdalo como `SANITY_API_WRITE_TOKEN` en `.env.local`. Nunca lo agregues a Vercel.

## Eventos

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

El flujo para armarlo desde un flyer o un post está en la skill del proyecto `.agents/skills/tepexi-evento/SKILL.md`, y el formato del JSON en `.agents/skills/tepexi-evento/references/contrato.md`: pídele al agente "subí este evento" y adjunta el material.

## Platillos

`scripts/create-platillo.mts` crea un platillo (`gastronomia`) **como borrador** a partir de un JSON; se publica desde el Studio. Valida el JSON completo con las mismas reglas que el Studio (todos los errores juntos), resuelve la categoría por nombre entre las categorías de gastronomía publicadas, rechaza duplicados (mismo slug, o mismo título sin importar acentos, mayúsculas ni espacios repetidos) y sube todas las imágenes. Usa los mismos tokens y la misma conversión automática a WebP que `pnpm evento:create` (ver [Eventos](#eventos)); cada archivo se lee, convierte y sube una sola vez aunque varias partes del platillo lo usen.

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

El flujo para armarlo desde textos, recetas o referencias está en la skill del proyecto `.agents/skills/tepexi-platillo/SKILL.md`, y el formato del JSON en `.agents/skills/tepexi-platillo/references/contrato.md`: pídele al agente "subí este platillo" y pásale el material.

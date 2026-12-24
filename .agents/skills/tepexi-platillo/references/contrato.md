# Contrato de `tepexi-platillo`

Leelo antes de armar el JSON. Guardalo en el directorio temporal del sistema, nunca dentro del repo, y usá rutas absolutas para las imágenes (las relativas se resuelven desde la carpeta del JSON). Todo el contenido sale de las fuentes del usuario: lo que no dicen, no va.

## Contrato del JSON

Campos permitidos; el script rechaza cualquier otro (en cualquier nivel) para no perder datos mal nombrados, y junta todos los errores en una sola respuesta. Los espacios repetidos del título se colapsan. Los números son enteros positivos, no texto.

| Campo | Obligatorio | Formato |
|---|---|---|
| `title` | Sí | Texto |
| `category` | Sí | Nombre **exacto** de una categoría de gastronomía publicada (`--list-categorias`) |
| `slug` | No | Minúsculas, números y guiones, hasta 96 caracteres; si falta se genera del título |
| `introduction` | No | Markdown reducido (ver "Introducción y descripción") |
| `description` | No | Markdown reducido |
| `images` | No | Galería: lista de `{ "path": "<.jpg/.jpeg/.png/.webp>", "alt": "<texto>" }` o `{ "path": "...", "decorative": true }` |
| `descriptionImage` | No | `{ "path": "...", "alt": "<texto>" }`; el `alt` es obligatorio |
| `keyIngredients` | No | Lista de `{ "name": "...", "description"?: "...", "icon"?: "utensils" \| "flame" \| "leaf" \| "grain", "image"?: { "path": "...", "alt": "..." } }`; solo `name` es obligatorio |
| `preparationSteps` | No | Lista de `{ "title": "...", "description": "...", "durationMinutes"?: 30 }`; `title` y `description` son obligatorios |
| `dishType` | No | Lista de `antojitos`, `caldos-sopas`, `platos-fuertes`, `bebidas`, `postres-dulces` (sin repetidos) |
| `priceRange` | No | `"$"`, `"$$"` o `"$$$"` |
| `difficulty` | No | `"facil"`, `"medio"` o `"avanzado"` |
| `origin` | No | Texto |
| `preparationTime` | No | `{ "min": 180, "max"?: 240 }`, en **minutos** |
| `servings` | No | `{ "min": 4, "max"?: 6 }`, personas |
| `season` | No | `{ "allYear": true }` o `{ "startMonth": 10, "endMonth": 11 }` (meses de 1 a 12) |
| `quote` | No | `{ "text": "...", "author": "..." }`; los dos son obligatorios |
| `seo` | No | `{ "metaTitle"?: "...", "metaDescription"?: "...", "ogImageAlt"?: "..." }`; `ogImageAlt` solo si hay `images` |

Reglas de formato:

- **Rangos** (`preparationTime`, `servings`): `max` no puede ser menor que `min`; si `max` es igual a `min`, se guarda solo `min`. Sin rango, omití `max`. "3 a 4 horas" es `{ "min": 180, "max": 240 }`; "media hora", `{ "min": 30 }`.
- **Temporada**: "todo el año" es `{ "allYear": true }` y no admite meses. "De octubre a noviembre" es `{ "startMonth": 10, "endMonth": 11 }`; los dos meses son obligatorios (`allYear` puede ir en `false`, pero es innecesario). Si el rango cruza el año ("noviembre a febrero"), va `startMonth: 11, endMonth: 2`.
- **Duración de un paso**: `durationMinutes` en minutos enteros; omitila si la fuente no la da.
- **Tipo de platillo**: elegí los valores que describen el platillo (puede ser más de uno). Si ninguno aplica con claridad, preguntá.
- **Precio y dificultad**: solo si la fuente los dice; no los estimes.
- **Ingredientes clave**: la página los muestra en una cuadrícula de **5 tarjetas**, y la 4.ª es de tipo imagen (usa la imagen del ingrediente). Con otra cantidad, o sin imagen en el 4.º, el script avisa pero crea el borrador; contáselo al usuario y no inventes ingredientes ni imágenes. Elegí los ingredientes clave que las fuentes destacan, no toda la lista de la receta. `icon` solo si ayuda; si falta, la página usa uno por defecto.
- **SEO** (opcional): `metaTitle` de hasta 60 caracteres y `metaDescription` de hasta 125, el largo que muestran completo las vistas previas al compartir (pasarse solo avisa).

### Errores de validación frecuentes

El script sale con 1 y lista todo junto. Mensajes típicos:

- `Falta "title".` / `Falta "category" (nombre de la categoría).`
- `"images[0]" necesita "alt" (texto alternativo) o "decorative": true.`
- `"descriptionImage.alt" es obligatorio (texto alternativo).` / `"keyIngredients[3].image.alt" es obligatorio (texto alternativo).`
- `"images[0].path" debe ser .jpg, .jpeg, .png o .webp.`
- `"dishType" tiene valores desconocidos: <valores>. Valores válidos: ...`
- `"preparationTime.max" no puede ser menor que "min".`
- `"season" necesita "allYear": true o "startMonth" y "endMonth".` / `"season.startMonth" debe ser un entero de 1 a 12.`
- `"quote.author" es obligatorio.`
- `"seo.ogImageAlt" necesita al menos una imagen en "images": ...`
- `Campo desconocido: "cost".`: la clave no existe (revisá el nombre en la tabla).

Corregí el JSON y repetí `--dry-run`.

## Introducción y descripción

`introduction` es la entrada breve; `description` es el texto largo. El script convierte este Markdown reducido a los bloques del Studio (es el mismo de los eventos; ver también `.agents/skills/tepexi-evento/references/contrato.md`). Bloques separados por una línea en blanco; dentro de un párrafo, los saltos de línea simples se unen con un espacio. Los errores salen con el campo y el número de línea (`"description": ...`).

| Sintaxis | Resultado |
|---|---|
| `## `, `### `, `#### ` al inicio de la línea | Título, subtítulo, encabezado menor |
| `> ` | Cita |
| `!!! ` | Aviso importante |
| `- ` | Ítem con viñetas (una línea = un ítem) |
| `1. ` | Ítem numerado (una línea = un ítem; el número da igual) |
| `**x**` / `*x*` / `==x==` | Negrita / cursiva / resaltado |
| `[texto](https://…)` | Enlace; solo `http:`, `https:` o `mailto:` |
| `\*` `\=` `\[` `\]` `` \` `` `\!` `\|` `\\` | El carácter literal |

Una línea normal justo después de una cita, un aviso o un ítem continúa ese bloque; después de un título empieza un párrafo. Se rechazan (exit 1, con el número de línea): `# ` y `##### `, listas anidadas con sangría, títulos, citas y avisos con sangría (quitá la sangría), imágenes `![`, comillas invertidas, tablas `|`, marcas sin cerrar y enlaces con otro esquema.

**Caracteres que hay que escapar** cuando son texto y no sintaxis: `*` (y `**`), `==`, `[` y `]`, la comilla invertida `` ` ``, `![` (escribí `\!\[`) y una `|` al inicio de la línea. Una `\` solo hay que duplicarla (`\\`) si va justo antes de uno de esos caracteres. Los prefijos `## `, `> `, `!!! `, `- ` y `1. ` al inicio de una línea no se pueden escapar: si ese texto no es sintaxis, reformulá la frase.

### Cómo redactarlas

Escribí en español y solo con lo que dicen las fuentes; si varias fuentes aportan partes distintas, combinalas sin repetir. Estructura sugerida:

- **`introduction`**: el gancho, una o dos frases que den ganas de leer más (qué lo hace especial según la fuente).
- **`description`**, en este orden:
  1. **Qué es**, su **origen** y **cuándo se come** (fiesta, temporada, hora del día), si las fuentes lo cuentan.
  2. **Cómo se prepara o se sirve**, a grandes rasgos. El paso a paso va en `preparationSteps`, no aquí.

Un platillo con poca información puede ser un solo párrafo. Usá recursos solo si ordenan:

- **Títulos** (`## `, `### `): para separar bloques largos, como "Origen" o "Cómo se sirve". No repitas el título del platillo como `##`: la página ya lo muestra.
- **Listas**: para acompañamientos o variantes que la fuente enumera.
- **Cita** (`> `): una frase de las fuentes; no para datos. Para la cita destacada de la página usá `quote`.
- **Aviso** (`!!! `): solo algo que no se puede pasar por alto (por ejemplo, una advertencia que da la fuente).
- **Resaltado** (`==x==`) y **negrita**: una o dos veces por texto.

Ejemplo (los datos son de muestra; en una carga real salen de las fuentes):

```markdown
Un guiso de **ejemplo** que, según la fuente de ejemplo, se sirve en las fiestas de la comunidad.

## Qué es y cuándo se come

Descripción de ejemplo del platillo, su origen y la época en que se prepara.

## Cómo se sirve

- Acompañamiento de ejemplo
- Otro acompañamiento de ejemplo
```

## Imágenes y alt

Para subir una imagen hace falta su ruta en disco; si el usuario la pegó en el chat sin archivo, pedile la ruta. No inventes imágenes: si no hay, la galería queda vacía (el script avisa).

- **Galería** (`images`): cada imagen lleva `alt` (descriptivo, en español, de lo que se ve: "Plato de ejemplo servido en cazuela de barro") o `"decorative": true` sin alt. Si no tiene ninguna de las dos, el script rechaza el JSON.
- **Imagen para redes**: la **primera imagen de la galería** también es la imagen para redes (Open Graph), sin subirla otra vez; su alt es el de esa imagen, o `seo.ogImageAlt` si lo indicás (por ejemplo, una descripción más completa de la escena). Si la primera es decorativa y no hay `seo.ogImageAlt`, no se genera la imagen para redes y el script avisa: poné primero una imagen con alt.
- **`descriptionImage`** y la **imagen de un ingrediente**: el `alt` es obligatorio; aquí no hay "decorativa".
- **Un mismo archivo** puede aparecer en varias partes (galería, descripción, ingrediente): se lee, convierte y sube una sola vez, aunque la ruta se escriba distinto (`./a.jpg` y `a.jpg`).

El script convierte cada imagen **automáticamente** a WebP (calidad 80 %, respeta la orientación EXIF, conserva dimensiones y transparencia, sin metadatos); nadie tiene que convertirla a mano ni pedírselo al usuario. El formato se decide por el contenido, no por la extensión. `--dry-run` también la convierte y muestra, por archivo, `Imagen: <antes> → <después> (WebP 80 %) — <ruta tal como está en el JSON>`; si dos rutas llevan al mismo archivo, se muestra una vez con la primera. Si una imagen no existe o no se puede convertir, el script sale con 1 y no escribe en Sanity: pedile otro archivo o revisá la ruta y los permisos.

## Ejemplo completo

Todo el contenido es de **ejemplo**: no lo copies ni lo presentes como un hecho sobre un platillo real. Las rutas son de muestra.

```json
{
  "title": "Guiso de ejemplo",
  "category": "Platos fuertes",
  "introduction": "Un guiso de **ejemplo** para mostrar cómo se llena el contrato.",
  "description": "## Qué es y cuándo se come\n\nTexto de ejemplo sobre qué es el platillo, su origen y la época en que se prepara.\n\n## Cómo se sirve\n\n- Acompañamiento de ejemplo\n- Otro acompañamiento de ejemplo\n\n!!! Aviso de ejemplo: solo si la fuente lo dice.",
  "images": [
    { "path": "C:/ruta/a/guiso-plato.jpg", "alt": "Plato de ejemplo servido en cazuela de barro" },
    { "path": "C:/ruta/a/guiso-mesa.png", "decorative": true }
  ],
  "descriptionImage": { "path": "C:/ruta/a/guiso-plato.jpg", "alt": "Cazuela de ejemplo sobre la mesa" },
  "keyIngredients": [
    { "name": "Ingrediente de ejemplo 1", "description": "Descripción de ejemplo", "icon": "grain" },
    { "name": "Ingrediente de ejemplo 2", "icon": "leaf" },
    { "name": "Ingrediente de ejemplo 3", "icon": "flame" },
    { "name": "Ingrediente de ejemplo 4", "description": "Es la tarjeta con imagen", "image": { "path": "C:/ruta/a/ingrediente-4.jpg", "alt": "Ingrediente de ejemplo 4 sobre una tabla" } },
    { "name": "Ingrediente de ejemplo 5", "icon": "utensils" }
  ],
  "preparationSteps": [
    { "title": "Paso de ejemplo 1", "description": "Descripción de ejemplo del primer paso.", "durationMinutes": 30 },
    { "title": "Paso de ejemplo 2", "description": "Descripción de ejemplo del segundo paso." }
  ],
  "dishType": ["platos-fuertes"],
  "priceRange": "$$",
  "difficulty": "medio",
  "origin": "Origen de ejemplo",
  "preparationTime": { "min": 180, "max": 240 },
  "servings": { "min": 4, "max": 6 },
  "season": { "allYear": false, "startMonth": 10, "endMonth": 11 },
  "quote": { "text": "Cita de ejemplo.", "author": "Autora o autor de ejemplo" },
  "seo": {
    "metaTitle": "Guiso de ejemplo | Gastronomía de Tepexi",
    "metaDescription": "Descripción de ejemplo para buscadores.",
    "ogImageAlt": "Plato de ejemplo servido en cazuela de barro"
  }
}
```

## La ficha

Antes de crear, mostrale al usuario una ficha con estos datos y esperá un "sí" explícito:

- Tabla con: título, categoría (nombre exacto), tipo(s) de platillo, origen, tiempo de preparación ("3-4 horas"), porciones ("4-6 personas"), temporada ("Octubre – Noviembre" o "Todo el año"), dificultad, rango de precio, cita y autor (o "sin cita"), y SEO.
- Ingredientes clave (en orden, con su icono o imagen y alt; señalá cuál es la 4.ª tarjeta) y pasos (título y duración).
- Imágenes: archivo, alt o "decorativa", dónde se usa cada una y el alt de la imagen para redes (`seo.ogImageAlt` o "igual que el de la primera imagen").
- Debajo, `introduction` y `description` completas **en Markdown**, tal como van en el JSON.
- **De dónde salió cada dato**, y los campos que quedaron afuera por falta de fuente. Preguntá **solo** lo que falte o esté en conflicto, todo junto.

## Si falla después de subir las imágenes

El script solo borra una imagen cuando es nueva y nadie la usa, y dice qué pasó con cada una: `se borró`, `ya existía en Sanity; no se borró`, `la usa otro documento; no se borró` o `quedó sin usar en Sanity` (con su id; pasale ese aviso al usuario por si quiere borrarla desde el Studio).

Si dice `La creación devolvió un error, pero el borrador sí se creó.` (sale con 0), el borrador existe: pasale el enlace y no vuelvas a crearlo.

## Qué significa cada salida del script

Los avisos salen por stderr con el prefijo `Aviso: `.

| Código | Significado | Qué hacer |
|---|---|---|
| 0 | Válido (en seco), borrador creado, o la creación dio error pero el borrador sí existe | Seguir al paso siguiente o pasar el enlace |
| 1 | El platillo no pasa la validación, está duplicado, la categoría no existe (el error lista las disponibles) o es ambigua, o falta un archivo de imagen o no se puede convertir | Leer el mensaje, corregir el JSON o preguntar al usuario |
| 2 | Uso incorrecto, falta configuración o falló Sanity | Si el mensaje empieza con `Faltan variables`, nombrale las variables que lista. Para leer (`--list-categorias`, `--dry-run`) hace falta `SANITY_API_READ_TOKEN`; `SANITY_API_WRITE_TOKEN` solo se exige al crear (ver `docs/carga-asistida.md` para crearlo). Si no, mostrar el error |

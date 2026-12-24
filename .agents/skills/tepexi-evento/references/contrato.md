# Contrato de `tepexi-evento`

Leelo antes de armar el JSON. Guardalo en el directorio temporal del sistema, nunca dentro del repo, y usá rutas absolutas para la imagen.

## Contrato del JSON

Campos permitidos; el script rechaza cualquier otro para no perder datos mal nombrados. Los espacios repetidos del título se colapsan. En `weekly`, `seriesStart`/`seriesEnd` son fechas `YYYY-MM-DD`, `weekday` un entero de 0 a 6, `startTime`/`endTime` horas `HH:mm` y `endsNextDay` un booleano; los errores de horario salen en español.

| Campo | Obligatorio | Formato |
|---|---|---|
| `title` | Sí | Texto |
| `slug` | No | Minúsculas, números y guiones; si falta se genera del título |
| `description` | No | Markdown reducido (ver "La descripción"); párrafos separados por una línea en blanco |
| `image` | No | `{ "path": "<ruta .jpg/.jpeg/.png/.webp>", "alt": "<texto>" }` |
| `scheduleType` | No | `"single"` (por defecto) o `"weekly"` |
| `date` / `endDate` | Sí / No, en eventos únicos | `2026-12-20T18:00` |
| `weekly` | Sí, en semanales | `{ "seriesStart": "2027-01-09", "seriesEnd"?: "2027-03-27", "slots": [{ "weekday": 6, "startTime": "10:00", "endTime": "12:00", "endsNextDay"?: false }] }` |
| `location` | No | `{ "lugar": "<nombre exacto del directorio>" }` o `{ "text": "<lugar no registrado>" }` |
| `isFeatured` | No | `true` / `false` |
| `seo` | No | `{ "metaTitle"?: "...", "metaDescription"?: "...", "ogImageAlt"?: "..." }`; `ogImageAlt` solo con `image` |

Evento único:

```json
{
  "title": "Noche de Tecuanes",
  "description": "Danza tradicional de los Tecuanes en la plaza.\n\n!!! Entrada libre.",
  "image": { "path": "C:/ruta/a/tecuanes.jpg", "alt": "Danzantes con máscaras de tecuán en la plaza principal" },
  "date": "2026-12-20T18:00",
  "endDate": "2026-12-20T21:30",
  "location": { "lugar": "Plaza Principal" }
}
```

Actividad semanal:

```json
{
  "title": "Taller de barro para niños",
  "scheduleType": "weekly",
  "weekly": {
    "seriesStart": "2027-01-09",
    "slots": [{ "weekday": 6, "startTime": "10:00", "endTime": "12:00" }]
  },
  "location": { "text": "Casa de Cultura" }
}
```

## Cómo interpretar el material

- **Lugar**: corré `pnpm evento:create --list-lugares` y elegí el nombre **exacto** de la lista. Si no está, usá `{ "text": "..." }` con el nombre que da el material.
- **Fechas y horas**: escribilas en hora local de Tepexi, sin offset: `2026-12-20T18:00`. El script las convierte desde `America/Mexico_City` (o desde `timezone`, si el evento es de otra zona). Una hora local que no existe en esa zona (salto de horario de verano) se rechaza. Si el material no dice el año, usá la próxima fecha futura que coincida y avisalo en la ficha.
- **Sin hora de fin**: omití `endDate` y avisá que el evento quedará "en curso" hasta que se marque como finalizado en el Studio.
- **"Todos los sábados", "cada martes y jueves"**: es una actividad semanal (`"scheduleType": "weekly"`). Los días van de 0 (domingo) a 6 (sábado). Si no hay fecha de inicio, preguntala. Las excepciones (cancelar o mover una sesión) se cargan después en el Studio.
- **Descripción**: ver "La descripción". Redactala en español con lo que dice el material; el costo, la gratuidad, la inscripción y los enlaces solo si aparecen, y si faltan, preguntá. No inventes precios, horas de fin ni lugares.
- **Destacado** (`isFeatured`): `true` solo si el usuario lo pide.
- **SEO** (opcional): `metaTitle` de hasta 60 caracteres y `metaDescription` de hasta 125 (el largo que muestran completo las vistas previas al compartir). Con `image`, el script ya usa esa misma imagen como imagen para redes (Open Graph) sin subirla otra vez; su alt es el de la imagen, o `seo.ogImageAlt` si querés uno distinto (por ejemplo, una descripción de la escena en vez del texto del flyer).

## La descripción

El script convierte este Markdown reducido a los bloques del Studio. Bloques separados por una línea en blanco; dentro de un párrafo, los saltos de línea simples se unen con un espacio.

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

**Caracteres que hay que escapar** cuando son texto y no sintaxis: `*` (y `**`), `==`, `[` y `]`, la comilla invertida `` ` ``, `![` (escribí `\!\[`) y una `|` al inicio de la línea. Una `\` solo hay que duplicarla (`\\`) si va justo antes de uno de esos caracteres; `C:\temp` se escribe igual. Los prefijos `## `, `> `, `!!! `, `- ` y `1. ` al inicio de una línea no se pueden escapar: si ese texto no es sintaxis, reformulá la frase.

### Cómo redactarla

Estructura, en este orden:

1. **Gancho**: qué se lleva quien asiste (el beneficio, no solo el tema).
2. **Público**: a quién le habla (familias, niños, principiantes…).
3. **Logística clara**: fecha, hora, lugar exacto y costo (o que es gratis).
4. **Un único llamado a la acción**, directo ("Reservá tu lugar", "No te lo pierdas"), con enlace solo si el material lo da.

No inventes costo, gratuidad, forma de inscripción ni enlaces. Si el material no lo dice, preguntá antes de armar el JSON.

Cuándo usar cada recurso, solo si ordena la información (un evento sencillo puede ser dos párrafos):

- **Títulos** (`## `, `### `): para separar bloques largos, como "Qué vas a vivir" o "Cómo llegar". No repitas el título del evento como `##`: la página ya lo muestra.
- **Listas**: para programa, actividades, qué llevar o requisitos. Numerada solo si el orden importa (pasos).
- **Cita** (`> `): una frase del material, de un testimonio o un lema; no para datos.
- **Aviso** (`!!! `): lo que no se puede pasar por alto (cupo limitado, llegar temprano, requisito).
- **Resaltado** (`==x==`) y **negrita**: una o dos veces por texto (la gratuidad, la fecha límite).

Ejemplo para un evento genérico (los datos son de muestra; en una carga real salen del material):

```markdown
Una tarde para aprender a **modelar barro** y llevarte tu primera pieza.

Pensado para niñas, niños y familias, sin experiencia previa.

## Qué vas a vivir

- Taller guiado de modelado
- Materiales incluidos
- Una pieza para llevar a casa

!!! Cupo limitado: llegá 15 minutos antes.

**Sábado 9 de enero, 10:00 a 12:00**, en la Casa de Cultura. ==Entrada gratuita==.

[Reservá tu lugar](https://ejemplo.mx/reservar)
```

## La ficha

Tabla con título, tipo (único o semanal), inicio y fin en hora local, lugar (y si quedó enlazado al directorio o como texto), imagen, su alt y el alt de la imagen para redes (`seo.ogImageAlt`, o "igual que el alt de la imagen"), destacado y SEO. Debajo, la descripción completa **en Markdown**, tal como va en el JSON. Preguntá **solo** lo que falte o esté en conflicto, todo junto, y esperá un "sí" explícito antes de seguir.

## La imagen

Para subir una imagen hace falta su ruta en disco; si el usuario la pegó en el chat sin archivo, pedile la ruta.

El script convierte la imagen **automáticamente** a WebP (calidad 80 %, respeta la orientación EXIF, conserva dimensiones y transparencia) y la sube como `.webp`; nadie tiene que convertirla a mano ni pedírselo al usuario. El formato se decide por el contenido de la imagen, no por su extensión, sea cual sea (`.jpg`, `.jpeg`, `.png` o `.webp`). Un WebP siempre se valida, aunque se llame `.png` o `.jpg`: si trae metadatos (EXIF, XMP o IPTC, que pueden incluir la ubicación) u orientación distinta de 1, se rota y se vuelve a codificar sin metadatos; si está limpio se sube sin cambios, siempre con nombre `.webp`. Un archivo que se llama `.webp` pero en realidad es un PNG o un JPEG se convierte a WebP como cualquier otra imagen. Una imagen animada (un WebP animado o un GIF animado, aunque se llame `.png`) se convierte a WebP animado y conserva todos sus cuadros, sus tiempos y sus repeticiones; nada se aplana a un solo cuadro. `--dry-run` también lo hace y muestra `Imagen: <antes> → <después> (WebP 80 %)` (con `, sin metadatos` si era un WebP vuelto a codificar, o `Imagen: <tamaño> (ya es WebP; se sube sin cambios)` si ya estaba limpio). Si falla, sale con 1 y no escribe en Sanity: `No se pudo leer la imagen <ruta>: <motivo>` (revisá la ruta y los permisos), `La imagen WebP no es válida: <motivo>` (archivo `.webp` ilegible) o `No se pudo convertir la imagen a WebP: <motivo>` (cualquier otro archivo que no es una imagen válida): pedile otro archivo.

Un flyer con mucho texto suele verse mal como imagen del evento, porque la página la recorta y las letras quedan chicas. Si la única imagen es un flyer, avisale y sugerile una foto del lugar o de una edición anterior. Si no tiene otra, usá el flyer igual.

El `alt` es obligatorio y va en español. La misma imagen se usa para compartir en redes; su alt sale de `seo.ogImageAlt` o, si falta, de este:

- **Foto**: describí lo que se ve ("Danzantes con máscaras de tecuán en la plaza principal").
- **Flyer**: resumí lo que dice ("Flyer de la Noche de Tecuanes: sábado 20 de diciembre, 18:00, Plaza Principal").

## Si falla después de subir la imagen

El script solo borra la imagen cuando es nueva y nadie la usa, y dice qué pasó: `se borró`, `ya existía en Sanity; no se borró`, `la usa otro documento; no se borró` o `quedó sin usar en Sanity` (con su id; pasale ese aviso al usuario por si quiere borrarla desde el Studio).

Si dice `La creación devolvió un error, pero el borrador sí se creó.` (sale con 0), el borrador existe: pasale el enlace y no vuelvas a crearlo.

## Qué significa cada salida del script

| Código | Significado | Qué hacer |
|---|---|---|
| 0 | Válido (en seco), borrador creado, o la creación dio error pero el borrador sí existe | Seguir al paso siguiente o pasar el enlace |
| 1 | El evento no pasa la validación, está duplicado o el lugar es ambiguo | Leer el mensaje, corregir el JSON o preguntar al usuario |
| 2 | Uso incorrecto, falta configuración o falló Sanity | Si el mensaje es `Faltan variables en .env.local: ...`, nombrale las variables que lista. Para leer (`--list-lugares`, `--dry-run`) hace falta `SANITY_API_READ_TOKEN`; `SANITY_API_WRITE_TOKEN` solo se exige al crear (ver `docs/carga-asistida.md` para crearlo). Si no, mostrar el error |

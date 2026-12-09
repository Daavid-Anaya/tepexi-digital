---
name: tepexi-evento
description: "Trigger: subir, cargar o crear un evento en la agenda de Tepexi Digital a partir de un flyer, un post de redes o datos dictados. Extrae los datos, los confirma con el usuario y crea el evento como borrador en Sanity con scripts/create-evento.mts."
---

# Cargar un evento como borrador

El usuario trae el material de un evento (un flyer, el texto de un post de Facebook o de WhatsApp, o lo que dicta en el chat) y quiere verlo en la agenda. Tu trabajo es armar un JSON fiel a ese material y pasarlo por `scripts/create-evento.mts`, que valida y crea el evento **como borrador**. El usuario lo publica desde el Studio.

## Reglas que no se negocian

- **Nunca publiques** ni escribas en Sanity por otro camino que el script. No edites ni borres eventos existentes.
- **No inventes datos.** Si un precio, una hora de fin o un lugar no aparece en el material, no lo pongas. Preguntá o dejalo afuera.
- **Si las fuentes se contradicen** (el flyer dice 18:00 y el post 19:00), preguntá cuál vale. No elijas vos.
- **No crees el borrador sin confirmación explícita** de la ficha (paso 4). `--list-lugares` y `--dry-run` no escriben nada: se pueden correr antes de confirmar.
- **Una carga a la vez.** No corras dos cargas en paralelo: el control de duplicados no es atómico y dos corridas simultáneas pueden crear el mismo evento dos veces.
- Si el script dice que el evento está duplicado, contáselo al usuario. Solo cambiá el título o el slug si confirma que es otro evento.

## Pasos

1. **Juntá el material.** Leé todas las imágenes y textos que te pasó. Para subir una imagen necesitás su ruta en disco; si te la pegó en el chat sin archivo, pedile la ruta.
2. **Buscá el lugar en el directorio.** Corré `pnpm evento:create --list-lugares` y elegí el nombre **exacto** de la lista. Si no está, usá `{ "text": "..." }` con el nombre que da el material.
3. **Armá el JSON** según el contrato de abajo y guardalo en el directorio temporal del sistema (nunca dentro del repo). Usá rutas absolutas para la imagen.
4. **Mostrá una ficha para confirmar**: una tabla con título, tipo (único o semanal), inicio y fin en hora local, lugar (y si quedó enlazado al directorio o como texto), imagen y su alt, destacado y SEO. Debajo, la descripción completa. Después:
   - Preguntá **solo** lo que falte o lo que esté en conflicto, todo junto.
   - Esperá un "sí" explícito antes de seguir.
5. **Prueba en seco:** `pnpm evento:create <ruta.json> --dry-run`. Si falla, corregí el JSON y repetí. Contale al usuario los avisos (`Aviso: ...`).
6. **Creá el borrador:** `pnpm evento:create <ruta.json>`. Pasale al usuario el enlace del Studio que imprime el script y recordale que el evento no se ve en el sitio hasta que lo publique. Si falla después de subir la imagen, el script solo la borra cuando es nueva y nadie la usa, y dice qué pasó: `se borró`, `ya existía en Sanity; no se borró`, `la usa otro documento; no se borró` o `quedó sin usar en Sanity` (con su id; pasale ese aviso al usuario por si quiere borrarla desde el Studio). Si dice `La creación devolvió un error, pero el borrador sí se creó.` (sale con 0), el borrador existe: pasale el enlace y no vuelvas a crearlo.

## Cómo interpretar el material

- **Fechas y horas**: escribilas en hora local de Tepexi, sin offset: `2026-12-20T18:00`. El script las convierte desde `America/Mexico_City` (o desde `timezone`, si el evento es de otra zona). Una hora local que no existe en esa zona (salto de horario de verano) se rechaza. Si el material no dice el año, usá la próxima fecha futura que coincida y avisalo en la ficha.
- **Sin hora de fin**: omití `endDate` y avisá que el evento quedará "en curso" hasta que se marque como finalizado en el Studio.
- **"Todos los sábados", "cada martes y jueves"**: es una actividad semanal (`"scheduleType": "weekly"`). Los días van de 0 (domingo) a 6 (sábado). Si no hay fecha de inicio, preguntala. Las excepciones (cancelar o mover una sesión) se cargan después en el Studio.
- **Descripción**: redactá en español, con lo que dice el material, en párrafos separados por una línea en blanco. Incluí costo, requisitos o contacto solo si aparecen.
- **Destacado** (`isFeatured`): `true` solo si el usuario lo pide.
- **SEO** (opcional): `metaTitle` de hasta 60 caracteres y `metaDescription` de hasta 160.

## La imagen

Un flyer con mucho texto suele verse mal como imagen del evento, porque la página la recorta y las letras quedan chicas. Si la única imagen es un flyer, avisale y sugerile una foto del lugar o de una edición anterior. Si no tiene otra, usá el flyer igual.

El `alt` es obligatorio y va en español:

- **Foto**: describí lo que se ve ("Danzantes con máscaras de tecuán en la plaza principal").
- **Flyer**: resumí lo que dice ("Flyer de la Noche de Tecuanes: sábado 20 de diciembre, 18:00, Plaza Principal").

## Contrato del JSON

Campos permitidos; el script rechaza cualquier otro para no perder datos mal nombrados. Los espacios repetidos del título se colapsan. En `weekly`, `seriesStart`/`seriesEnd` son fechas `YYYY-MM-DD`, `weekday` un entero de 0 a 6, `startTime`/`endTime` horas `HH:mm` y `endsNextDay` un booleano; los errores de horario salen en español.

| Campo | Obligatorio | Formato |
|---|---|---|
| `title` | Sí | Texto |
| `slug` | No | Minúsculas, números y guiones; si falta se genera del título |
| `description` | No | Texto plano, párrafos separados por una línea en blanco |
| `image` | No | `{ "path": "<ruta .jpg/.jpeg/.png/.webp>", "alt": "<texto>" }` |
| `scheduleType` | No | `"single"` (por defecto) o `"weekly"` |
| `date` / `endDate` | Sí / No, en eventos únicos | `2026-12-20T18:00` |
| `weekly` | Sí, en semanales | `{ "seriesStart": "2027-01-09", "seriesEnd"?: "2027-03-27", "slots": [{ "weekday": 6, "startTime": "10:00", "endTime": "12:00", "endsNextDay"?: false }] }` |
| `location` | No | `{ "lugar": "<nombre exacto del directorio>" }` o `{ "text": "<lugar no registrado>" }` |
| `isFeatured` | No | `true` / `false` |
| `seo` | No | `{ "metaTitle"?: "...", "metaDescription"?: "..." }` |

Evento único:

```json
{
  "title": "Noche de Tecuanes",
  "description": "Danza tradicional de los Tecuanes en la plaza.\n\nEntrada libre.",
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

## Qué significa cada salida del script

| Código | Significado | Qué hacer |
|---|---|---|
| 0 | Válido (en seco), borrador creado, o la creación dio error pero el borrador sí existe | Seguir al paso siguiente o pasar el enlace |
| 1 | El evento no pasa la validación, está duplicado o el lugar es ambiguo | Leer el mensaje, corregir el JSON o preguntar al usuario |
| 2 | Uso incorrecto, falta configuración o falló Sanity | Si el mensaje es `Faltan variables en .env.local: ...`, nombrale las variables que lista. Para leer (`--list-lugares`, `--dry-run`) hace falta `SANITY_API_READ_TOKEN`; `SANITY_API_WRITE_TOKEN` solo se exige al crear (ver README para crearlo). Si no, mostrar el error |

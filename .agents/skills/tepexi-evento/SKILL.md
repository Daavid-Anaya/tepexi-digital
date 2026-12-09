---
name: tepexi-evento
description: "Trigger: subir, cargar o crear un evento en la agenda de Tepexi Digital a partir de un flyer, un post de redes o datos dictados. Extrae los datos, los confirma con el usuario y crea el evento como borrador en Sanity con scripts/create-evento.mts."
---

## Activation Contract

Usá esta skill cuando el usuario traiga el material de un evento (flyer, post de Facebook o WhatsApp, texto dictado) para verlo en la agenda. Armá un JSON fiel al material y pasalo por `scripts/create-evento.mts`, que valida y crea el evento **como borrador**. El usuario lo publica desde el Studio.

## Hard Rules

- **Nunca publiques** ni escribas en Sanity por otro camino que el script. No edites ni borres eventos existentes.
- **No inventes datos**, sobre todo costo, gratuidad, inscripción ni enlaces: si el material no los dice, preguntá. Lo demás que falte, dejalo afuera.
- **Si las fuentes se contradicen**, preguntá cuál vale. No elijas vos.
- **Una carga a la vez:** el control de duplicados no es atómico.
- El JSON va en el directorio temporal del sistema, nunca dentro del repo.

## Decision Gates

| Situación | Acción |
| --- | --- |
| Sin "sí" explícito a la ficha | No crees el borrador. `--list-lugares` y `--dry-run` no escriben: se pueden correr antes |
| Falta un dato (costo o gratuidad, inscripción, enlace) o hay conflicto | Preguntá solo eso, todo junto |
| Imagen pegada sin archivo | Pedí la ruta en disco |
| Script dice duplicado | Contáselo al usuario; cambiá título o slug solo si confirma que es otro evento |
| Única imagen es un flyer | Avisá y sugerí una foto; si no hay otra, usá el flyer |

## Execution Steps

1. Leé todas las imágenes y textos del material.
2. `pnpm evento:create --list-lugares`: elegí el nombre **exacto** o usá `{ "text": ... }`.
3. Leé `references/contrato.md` antes de armar el JSON. Redactá la descripción en Markdown con esta estructura: gancho (qué se lleva quien asiste), público, logística (fecha, hora, lugar exacto, costo o gratuidad) y un único llamado a la acción. Usá títulos, listas, citas, avisos y resaltados solo si ordenan; no repitas el título del evento como `##`.
4. Mostrá la ficha (formato en el contrato), con la descripción en Markdown y el alt de la imagen para redes, y esperá un "sí" explícito.
5. `pnpm evento:create <ruta.json> --dry-run`. Si falla, corregí y repetí. Contale al usuario los `Aviso: ...`.
6. `pnpm evento:create <ruta.json>`. Pasale el enlace del Studio y recordale que no se ve en el sitio hasta que lo publique. Si el script dice que el borrador sí se creó, no lo vuelvas a crear.

## Output Contract

Devolvé: enlace al borrador, avisos del script, qué pasó con la imagen si la creación falló y variables faltantes si las pidió.

## References

- `references/contrato.md` — JSON, sintaxis Markdown, redacción, ejemplos, ficha, imagen/alt y códigos de salida.

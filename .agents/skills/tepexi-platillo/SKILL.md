---
name: tepexi-platillo
description: "Trigger: subir, cargar o crear un platillo en Gastronomía de Tepexi Digital a partir de textos, recetas o referencias. Extrae los datos, los confirma y crea el borrador en Sanity con scripts/create-platillo.mts."
---

## Activation Contract

Usá esta skill cuando el usuario traiga el material de un platillo para la sección Gastronomía: textos, recetas, notas, fotos o una mezcla de varias referencias ("De texto o recetas que yo te voy a pasar puedes ser una mezcla de varias referencias"). Armá un JSON fiel a ese material y pasalo por `scripts/create-platillo.mts`, que valida y crea el platillo **como borrador**. El usuario lo publica desde el Studio.

## Hard Rules

- **Nunca publiques** ni escribas en Sanity por otro camino que `pnpm platillo:create`. No edites ni borres platillos existentes.
- **No inventes contenido.** Historia, ingredientes, pasos, duraciones, porciones, temporada, origen, rango de precio, dificultad y la cita con su autor salen de las fuentes. Lo que falte, dejalo afuera; si es importante, preguntá.
- **La cita** (`quote`) solo con un autor real que nombre una fuente. Sin autor, no hay cita.
- **Si las fuentes se contradicen**, preguntá cuál vale. No elijas vos.
- **Una carga a la vez:** el control de duplicados no es atómico.
- El JSON va en el directorio temporal del sistema, nunca dentro del repo.

## Decision Gates

| Situación | Acción |
| --- | --- |
| Sin "sí" explícito a la ficha | No crees el borrador. `--list-categorias` y `--dry-run` no escriben: se pueden correr antes |
| Falta un dato importante o hay conflicto entre fuentes | Preguntá solo eso, todo junto |
| Imagen pegada sin archivo | Pedí la ruta en disco; no inventes imágenes |
| Script dice duplicado | Contáselo al usuario; cambiá título o slug solo si confirma que es otro platillo |
| Categoría inexistente o ambigua | Mostrale las disponibles y preguntá cuál usar |
| Aviso de 5 tarjetas de ingredientes o de 4.ª sin imagen | Contáselo al usuario; no inventes ingredientes ni imágenes para cumplirlo |

## Execution Steps

1. Leé todas las fuentes completas (textos, recetas, imágenes) y separá qué dice cada una.
2. `pnpm platillo:create --list-categorias`: elegí el nombre **exacto**.
3. Leé `references/contrato.md` antes de armar el JSON.
4. Redactá `introduction` y `description` en Markdown reducido, pensado para la web: gancho de entrada; qué es, su origen y cuándo se come; cómo se prepara o se sirve. Usá títulos, listas, citas, avisos y resaltados solo si ordenan; no repitas el título del platillo como `##`.
5. Pasá los datos a su formato: tiempos a minutos y rangos, temporada a meses, `dishType` a los 5 valores (`antojitos`, `caldos-sopas`, `platos-fuertes`, `bebidas`, `postres-dulces`).
6. Mostrá la ficha (formato en el contrato) y esperá un "sí" explícito.
7. `pnpm platillo:create <ruta.json> --dry-run`. Si falla, corregí y repetí. Contale al usuario los `Aviso: ...`.
8. `pnpm platillo:create <ruta.json>`. Pasale el enlace del Studio y recordale que es un borrador: no se ve en el sitio hasta que lo publique. Si el script dice que el borrador sí se creó, no lo vuelvas a crear.

## Output Contract

Devolvé: enlace al borrador, avisos del script, qué pasó con las imágenes si la creación falló y variables faltantes si las pidió.

## References

- `references/contrato.md` — JSON, Markdown reducido, imágenes y alt, ejemplo, ficha y códigos de salida.

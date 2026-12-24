# Cómo contribuir

Gracias por tu interés en Tepexi Digital. Recibimos aportes de la comunidad **solo mediante issues**: reportes de errores, propuestas de mejora y correcciones de contenido.

El código lo mantiene el equipo del proyecto, por lo que no aceptamos pull requests externos. La licencia [MIT](LICENSE) te permite usar, modificar y publicar tu propia versión.

## Abrir un issue

1. Busca primero si [ya existe uno parecido](https://github.com/Daavid-Anaya/tepexi-digital/issues?q=is%3Aissue).
2. Si no lo hay, [abre uno nuevo](https://github.com/Daavid-Anaya/tepexi-digital/issues/new/choose) con la plantilla que corresponda.
3. En un error, indica la página, los pasos para reproducirlo, qué esperabas y qué ocurrió. Las capturas ayudan.
4. En una propuesta, describe el problema que resuelve y a quién beneficia.

Los issues son públicos. No incluyas contraseñas, tokens ni datos personales.

## Reportar una vulnerabilidad

No la publiques en un issue. [Envía un reporte privado](https://github.com/Daavid-Anaya/tepexi-digital/security/advisories/new) en GitHub: solo lo verán tú y los administradores del repositorio.

## Para el equipo

Esta sección es para quienes tienen permiso de escritura. Para levantar el proyecto, sigue el [inicio rápido](README.md#inicio-rápido).

### Ramas y commits

Crea la rama desde `main` con el formato `tipo/descripcion-corta`, por ejemplo `feat/platillos-carga-asistida` o `fix/seo-titulos-og`.

Usa [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/), en español y en infinitivo:

```text
feat(eventos): convertir las imágenes a WebP y quitar sus metadatos
fix(seo): acortar títulos y descripciones
```

### Pull requests

1. Ejecuta en local lo mismo que valida CI:

   ```bash
   pnpm lint
   pnpm test
   pnpm typecheck
   pnpm build
   ```

2. Abre el PR contra `main`, con un título en formato Conventional Commits. Explica qué cambia y por qué, y agrega capturas si modificas la interfaz.
3. Espera los dos checks en verde: `CI / verify` y `Security Audit / audit`. Ambos son requeridos en la protección de `main`.

Procura que cada PR resuelva una sola cosa. Incluye las pruebas del comportamiento que cambies y actualiza la documentación afectada.

### Next.js

El proyecto usa una versión de Next.js con cambios importantes frente a las anteriores. Antes de tocar rutas, caché o Server Actions, consulta la guía correspondiente en `node_modules/next/dist/docs/`.

### Dependencias

- `pnpm audit:prod` **bloquea** vulnerabilidades altas y críticas en dependencias de producción.
- No silencies vulnerabilidades con `|| echo warning`.
- Una excepción temporal debe documentarse en un issue operativo con fecha de vencimiento, responsable y plan de remediación antes de relajar la política.

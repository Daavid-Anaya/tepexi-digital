# Operación

Runbook de producción: deploy, rollback, revalidación, secretos y observabilidad.

- [Validación mínima antes de deploy](#validación-mínima-antes-de-deploy)
- [Deploy a producción en Vercel](#deploy-a-producción-en-vercel)
- [Promover un deployment](#promover-un-deployment)
- [Rollback](#rollback)
- [Validación del webhook de Sanity](#validación-del-webhook-de-sanity)
- [Rotación de secretos](#rotación-de-secretos)
- [Recuperación del formulario de contacto](#recuperación-del-formulario-de-contacto)
- [Checks post-deploy](#checks-post-deploy)
- [Observabilidad](#observabilidad)
- [Riesgos conocidos](#riesgos-conocidos)

## Validación mínima antes de deploy

1. Confirmar que `SANITY_REVALIDATE_SECRET` exista en Vercel.
2. Confirmar que `RESEND_API_KEY` y `CONTACT_RECIPIENT_EMAIL` estén configuradas.
3. Confirmar que las variables de Upstash existan en Vercel para los entornos Production y Preview. Los previews también corren con `NODE_ENV=production`, así que sin ellas el formulario de contacto queda deshabilitado.
4. Verificar que `NEXT_PUBLIC_SITE_URL` coincida con el dominio productivo.

## Deploy a producción en Vercel

1. Abrir PR y esperar `CI` + `Security Audit` en verde.
2. Mergear a `main`.
3. Verificar que Vercel genere deployment productivo sin errores de build.
4. Confirmar variables de entorno productivas antes de promover cualquier cambio manual.

> Vercel toma la versión mayor de `engines.node` y administra las versiones menores y los parches, así que la versión exacta de Node.js del build y de las Functions puede diferir de la fijada en `.nvmrc`.

## Promover un deployment

Si necesitas promover manualmente un deployment previo:

1. Abre el proyecto en Vercel.
2. Entra a **Deployments**.
3. Selecciona el deployment validado.
4. Usa **Promote to Production**.
5. Ejecuta los checks post-deploy listados abajo.

## Rollback

Ante incidente productivo:

1. Abre **Deployments** en Vercel.
2. Elige el último deployment sano.
3. Usa **Promote to Production** para rollback inmediato.
4. Confirma formulario de contacto, carga de contenido Sanity y páginas principales.
5. Abre incidente o issue con causa raíz y timestamp del rollback.

## Validación del webhook de Sanity

1. Confirmar `SANITY_REVALIDATE_SECRET` en Vercel.
2. Verificar que el webhook en Sanity apunte a `https://tepexidigital.com.mx/api/revalidate`.
3. Publicar un cambio menor en Sanity.
4. Confirmar respuesta `200` del webhook.
5. Revisar logs; no debe aparecer `[revalidate] invalid webhook signature`.
6. Verificar en la siguiente visita/request que el contenido se recargue con datos frescos del tag `sanity` expirado por el webhook.

## Rotación de secretos

### `SANITY_REVALIDATE_SECRET`

1. Generar nuevo secreto.
2. Actualizar primero en Vercel.
3. Actualizar después el webhook en Sanity.
4. Repetir validación de webhook.
5. Revocar el secreto anterior.

### `SANITY_DRAFT_SECRET`

1. Generar nuevo secreto.
2. Actualizar en Vercel.
3. Validar acceso controlado a draft mode.
4. Revocar el valor anterior.

### `RESEND_API_KEY`

1. Crear nueva key en Resend.
2. Actualizar en Vercel.
3. Enviar mensaje de prueba desde `/contacto`.
4. Verificar recepción en `CONTACT_RECIPIENT_EMAIL`.
5. Revocar la key anterior.

## Recuperación del formulario de contacto

Si `/contacto` falla:

1. Revisar logs `[contact]` en Vercel.
2. Confirmar `RESEND_API_KEY` y `CONTACT_RECIPIENT_EMAIL`.
3. Verificar dominio/remitente permitido en Resend.
4. Ejecutar envío manual de prueba.
5. Si Resend sigue degradado, publicar aviso operativo y canal alternativo de contacto hasta restaurar el servicio.

## Checks post-deploy

Validar al menos:

1. Home carga y renderiza hero.
2. `/lugares`, `/gastronomia`, `/agenda` y `/mapa` responden.
3. `/contacto` envía un mensaje de prueba.
4. `/studio` abre correctamente para el equipo autorizado.
5. Sanity webhook revalida contenido.
6. No hay logs nuevos de `[mock-fallback]` en producción salvo incidente conocido.

## Observabilidad

La app expone telemetría de bajo riesgo sin secretos extra:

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

## Riesgos conocidos

- **Mapa y proveedor de tiles:** existe fallback visible si fallan los mosaicos, pero depende de OpenStreetMap. Si el mapa pasa a ser flujo crítico, conviene agregar monitoreo externo o proveedor redundante.

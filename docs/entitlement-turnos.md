# Entitlement GADU Control â†’ GADU Turnos (Paso 1)

Documento de contrato, matriz y reglas del beneficio **Plan Pro** que GADU
Control expone a GADU Turnos.

> Estado: **Paso 1 (contrato), Paso 2 (RPC 117) y Paso 3 Â· Etapa 1 (endpoint
> servidor a servidor, Fase 118)**. El endpoint existe y estÃ¡ probado, pero
> **todavÃ­a no lo consume GADU Turnos**: falta la Etapa 2 (cachÃ© + feature flag
> en Turnos). Nada cambia el comportamiento de Turnos por ahora.

## 1. DecisiÃ³n de producto

| Tema | DecisiÃ³n del Paso 1 |
|---|---|
| Prueba Pro de 15 dÃ­as | **Cruza a Turnos** como `plan: "pro"`, `trial: true`, `source: "trial"` y `valid_until` exacto. |
| Cupos / precio | La prueba **no** consume `pro_cupos`, **no** toca `precio_pactado_ars` y **no** genera pago. |
| Identidad principal (real) | **Email verificado + canal servidor a servidor.** Los Auth estÃ¡n separados: el `auth.users.id` de Control y el de Turnos son distintos y no se comparten. |
| AutorizaciÃ³n del canal | `x-gadu-secret` + `x-gadu-timestamp` + **HMAC-SHA256**. Nunca `?origen=turnos` ni emails de URL. |
| Camino descartado | `auth.users.id` compartido (propuesta del Paso 1): no aplica con Auth separados. |
| Fuente de verdad | GADU Control. Turnos solo consume el beneficio; no cambia planes ni cobra. |

## 2. Identidad

### Implementado: email verificado + canal firmado (Fase 118)

Los dos proyectos tienen **Auth separado**, asÃ­ que el camino de
`auth.users.id` compartido del Paso 1 quedÃ³ **descartado**. El vÃ­nculo real es:

1. Turnos valida la sesiÃ³n de su propia Auth y toma `email` de su JWT
   (Google â†’ email verificado). **Nunca** de query string, `?origen=turnos`,
   `localStorage` ni una membresÃ­a de negocio.
2. Turnos llama **desde su edge function** (servidor, nunca el navegador) a
   `POST https://gaducontrol.vercel.app/api/gadu/entitlement-turnos`.
3. El endpoint exige `x-gadu-secret` (secreto compartido, comparaciÃ³n en tiempo
   constante) y, en v2, `x-gadu-timestamp` + `x-gadu-signature` =
   HMAC-SHA256(`"<timestamp>.<cuerpo crudo>"`) con ventana de 5 minutos.
4. Control resuelve `email â†’ auth.users.id` con la RPC
   `entitlement_turnos_por_email(text)` (solo `service_role`), que exige
   `email_confirmed_at` y `deleted_at is null`.
5. Control devuelve el **mismo contrato v1**, saneado: sin precios, cupos, CBU,
   pagos, comprobantes ni clientes.

Por quÃ© no un JWT de Control: Turnos no puede mintear un token de otro proyecto
Auth. El secreto compartido + HMAC es el mÃ­nimo viable; si mÃ¡s adelante se
quiere rotaciÃ³n sin secreto, se pasa a un JWT firmado con `kid` (Paso 4).

Por defecto el endpoint **exige** `x-gadu-timestamp` + `x-gadu-signature`. El
modo v1 sin firma sólo se acepta si se declara explícitamente
`GADU_ALLOW_LEGACY_V1=true` durante una ventana de migración; en producción
debe quedar vacío o en `false`. La v2 de la funciÃ³n usa
`features.turnos_pro`; `es_pro` queda como alias de compatibilidad.

### Fallback: cuentas separadas con vinculaciÃ³n verificada

Solo si Turnos no puede compartir Auth:

1. La persona vincula una vez su cuenta de Turnos con su cuenta de Control.
2. La vinculaciÃ³n exige email verificado o Google; se guarda
   `control_user_id â†” turnos_user_id`.
3. En runtime se usa el ID mapeado, no el email crudo.
4. Control emite un entitlement **firmado** (JWT corto con `iss`, `aud`,
   `kid`, `exp`).
5. Turnos verifica la firma y cachea hasta `exp`.

VerificaciÃ³n explÃ­cita para el fallback:

- No confiar en `?origen=turnos`.
- No confiar en un email enviado por query string.
- No leer `suscripciones`, `pro_cupos` ni `suscripcion_pagos` desde el
  navegador de Turnos.
- No usar service role en el cliente.
- Si no hay vinculaciÃ³n, `ok:false` y Turnos no habilita Pro.

## 3. Contrato

Respuesta exitosa:

```json
{
  "ok": true,
  "version": 1,
  "subject": "11111111-1111-4111-8111-111111111111",
  "negocio_id": "22222222-2222-4222-8222-222222222222",
  "plan": "pro",
  "pro": true,
  "trial": false,
  "source": "paid",
  "valid_until": "2027-01-10T12:00:00.000Z",
  "trial_hasta": null,
  "features": {
    "turnos_pro": true
  },
  "issued_at": "2026-12-11T12:00:00.000Z"
}
```

Campos:

| Campo | Tipo | Regla |
|---|---|---|
| `ok` | boolean | `false` con `motivo` si no hay sesiÃ³n/negocio/SQL. |
| `version` | `1` | VersiÃ³n del contrato. |
| `subject` | UUID | `auth.users.id` de la cuenta. |
| `negocio_id` | UUID o `null` | Negocio de Control; no se usa para datos de clientes. |
| `plan` | `founder`/`premium`/`pro`/`freemium` | Plan **efectivo**, ya normalizado. |
| `pro` | boolean | Beneficio Turnos Pro habilitado ahora. |
| `trial` | boolean | Solo prueba de 15 dÃ­as vigente. |
| `source` | `paid`/`trial`/`founder`/`manual`/`freemium` | Origen del beneficio. |
| `valid_until` | ISO o `null` | Fin exacto; `null` solo Founder. |
| `trial_hasta` | ISO o `null` | Eco exacto de la prueba; `null` fuera de trial. |
| `features.turnos_pro` | boolean | Derivado de la matriz; Turnos no lo inventa. |
| `issued_at` | ISO | Momento de emisiÃ³n. |

Errores:

```json
{
  "ok": false,
  "motivo": "sin_sesion",
  "error": "Detalle opcional"
}
```

Motivos:

- `sin_sesion`
- `sin_negocio`
- `sin_sql`
- `no_superadmin`
- `contrato_invalido`
- `plan_invalido`
- `fecha_invalida`
- `error`

## 4. Matriz `plan â†’ features.turnos_pro`

| Plan efectivo | `features.turnos_pro` | CondiciÃ³n |
|---|---:|---|
| `founder` | `true` | Licencia vitalicia. |
| `premium` | `true` | Vigente hasta `valid_until`. |
| `pro` | `true` | Vigente hasta `valid_until`. |
| `pro` + `trial` | `true` | Hasta `pro_trial_hasta` exacto. |
| `freemium` | `false` | Sin beneficio. |
| Plan vencido | `false` | Se normaliza a `freemium`. |

La prueba se representa como `pro` + `trial`; no es un quinto plan.

## 5. Reglas de la prueba

- `plan: "pro"`
- `trial: true`
- `source: "trial"`
- `valid_until` = `pro_trial_hasta` exacto.
- `trial_hasta` = el mismo instante.
- Sin `pro_cupos`, sin `precio_pactado_ars`, sin pago.
- Si la fecha ya pasÃ³: `plan: "freemium"`, `pro: false`, `trial: false`.
- Una sola prueba por negocio; eso lo garantiza Control, no Turnos.
- Turnos no debe mostrar â€œpagoâ€ ni â€œsuscripciÃ³n pagaâ€ durante la prueba.

## 6. Parser

`src/lib/entitlementTurnos.ts` implementa:

- `parseEntitlementTurnos(valor, ahora)`:
  - acepta snake_case y camelCase;
  - acepta `ok:false`;
  - rechaza versiones desconocidas;
  - valida UUID, plan, source y fechas;
  - **recalcula** `pro`, `features.turnos_pro`, `trial` y plan efectivo;
  - descarta `precio_pactado_ars`, `cupo_numero`, pagos, clientes, CBU y
    cualquier campo que no estÃ© en el contrato.
- `construirEntitlementTurnos(entrada, ahora)`:
  - construye el contrato desde un plan efectivo ya resuelto;
  - sirve para tests y para el Paso 2.
- `MATRIZ_TURNOS_PRO`:
  - Ãºnica tabla `plan â†’ turnos_pro`.
- `featuresTurnosParaPlan(plan)`:
  - deriva `features.turnos_pro`.

### NormalizaciÃ³n de vencidos

Si un plan `pro`, `premium` o `trial` tiene `valid_until <= ahora`:

- `plan` â†’ `freemium`
- `pro` â†’ `false`
- `trial` â†’ `false`
- `features.turnos_pro` â†’ `false`
- `valid_until` se conserva para auditorÃ­a.
- `source` se conserva para saber de dÃ³nde venÃ­a.

Founder no vence y devuelve `valid_until: null`.

## 7. Seguridad

- Turnos no debe leer tablas privadas de Control.
- El contrato no incluye precios, cupos, CBU, comprobantes ni clientes.
- El fallback firmado debe ser de vida corta (5â€“15 min) y verificar
  `iss`, `aud`, `exp` y `kid`.
- El endpoint server-to-server del fallback nunca usa service role en cliente.
- Si Control no responde, Turnos usa el Ãºltimo entitlement firmado hasta su
  `exp`; despuÃ©s deniega Pro.
- El cache de Turnos debe ser corto (5â€“15 min) y no eterno.

## 8. Fuera de alcance del Paso 1

- No se creÃ³ SQL, RPC, route, endpoint, tabla ni migraciÃ³n.
- No hay fetch ni Supabase en `entitlementTurnos.ts`.
- No se modificÃ³ el comportamiento de Control ni de Turnos.
- No se tocaron `gastos`, `caja`, `balance`, `syncEngine`, `/productos` ni
  `NuevoProductoModal`.
- No se ejecutÃ³ nada contra Supabase remoto.

## 9. Estado de los pasos

| Paso | Estado |
|---|---|
| 1 Â· Contrato puro + parser | Hecho (`src/lib/entitlementTurnos.ts`). |
| 2 Â· RPC `mi_entitlement_turnos()` (117) | Hecho: `security definer`, solo `authenticated`. |
| 3 Â· Etapa 1 Â· endpoint servidor a servidor (118) | **Hecho** (este documento). Falta configurar y ejercitar con una cuenta real. |
| 3 Â· Etapa 2 Â· cachÃ© + feature flag en Turnos | Pendiente. |
| 4 Â· JWT firmado con `kid` | Opcional, solo si se quiere dejar de compartir secreto. |

## 10. Endpoint `POST /api/gadu/entitlement-turnos`

Archivos:

| Archivo | Rol |
|---|---|
| `src/app/api/gadu/entitlement-turnos/route.ts` | Route `runtime = "nodejs"`, `force-dynamic`, sin cachÃ©. |
| `src/lib/entitlementTurnosServer.ts` | Secreto, timestamp, HMAC, saneo y llamada a la RPC con `service_role`. |
| `supabase/migrations/20270141540000_entitlement_turnos_por_email.sql` | `_entitlement_turnos_de(uuid)` + `mi_entitlement_turnos()` delegando + `entitlement_turnos_por_email(text)`. |
| `supabase/sql/fase118-entitlement-turnos-por-email.sql` | Espejo idÃ©ntico para el SQL Editor. |

### PeticiÃ³n

```http
POST /api/gadu/entitlement-turnos
x-gadu-secret: <GADU_INTERNAL_SECRET>
x-gadu-timestamp: 1765500000
x-gadu-signature: <hex HMAC-SHA256 de "1765500000." + cuerpo crudo>
content-type: application/json

{ "email": "duenia@ejemplo.com", "salon_id": "opcional, solo trazabilidad", "control_negocio_id": "opcional" }
```

`salon_id` y `control_negocio_id` no se usan para autorizar: la Ãºnica identidad es el email ya validado
en el JWT de Turnos.

- `control_negocio_id` (UUID o `null`): **opcional**.
  - Si se proporciona un UUID válido, se usa ese negocio para resolver el entitlement.
  - Si el negocio no pertenece al usuario o la membresía está inactiva, se devuelve error `42501`.
  - Si se omite o es `null`, se resuelve el entitlement del **negocio más antiguo** del usuario.

### Respuesta

Es el contrato de la secciÃ³n 3 en snake_case:

```json
{
  "ok": true, "version": 1, "subject": "â€¦", "negocio_id": "â€¦",
  "plan": "pro", "pro": true, "trial": true, "source": "trial",
  "valid_until": "2026-12-26T12:00:00.000Z",
  "trial_hasta": "2026-12-26T12:00:00.000Z",
  "features": { "turnos_pro": true },
  "issued_at": "2026-12-11T12:00:00.000Z",
  "es_pro": true
}
```

`es_pro` es alias de compatibilidad para la v1 de `sync-gadu-pro`.

### CÃ³digos

| HTTP | `motivo` | QuÃ© hace Turnos |
|---:|---|---|
| 200 | `ok:true` | usa `features.turnos_pro` / `valid_until` |
| 200 | `sin_negocio` | no habilita Pro; cachea el resultado |
| 200 | `error` + `sin_vinculacion` | no habilita Pro; cachea `sin_vinculacion` |
| 400 | `cuerpo_invalido` | error de integraciÃ³n; no cachea |
| 401 | `secreto_invalido` / `timestamp_invalido` / `firma_invalida` | error de integraciÃ³n; alerta |
| 405 | `metodo_no_permitido` | error de integraciÃ³n |
| 503 | `no_configurado` / `sin_sql` | **degradaciÃ³n**: usa la cachÃ© vigente, nunca un freemium inventado |

### Variables

| Variable | DÃ³nde | Nota |
|---|---|---|
| `GADU_INTERNAL_SECRET` | Vercel de Control **y** secrets del edge function de Turnos | MÃ­nimo 24 caracteres; mismo valor en ambos. |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel de Control (server-only) | Nunca `NEXT_PUBLIC_*`, nunca en el cliente. |
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel de Control | Ya existe. |

### VerificaciÃ³n manual (cuando el usuario lo autorice)

```bash
# 1) Aplicar la migraciÃ³n 118 a mano en el SQL Editor de Control.
# 2) Definir GADU_INTERNAL_SECRET en Vercel (producciÃ³n y preview) y redeploy.
# 3) Probar el endpoint (el secreto y la firma se generan localmente):
TS=$(date +%s)
BODY='{"email":"cuenta-de-prueba@gmail.com"}'
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$GADU_INTERNAL_SECRET" -hex | sed 's/^.* //')
curl -sS -X POST https://gaducontrol.vercel.app/api/gadu/entitlement-turnos \
  -H "content-type: application/json" \
  -H "x-gadu-secret: $GADU_INTERNAL_SECRET" \
  -H "x-gadu-timestamp: $TS" \
  -H "x-gadu-signature: $SIG" \
  -d "$BODY" | jq
```

Esperado con una cuenta Founder: `plan: "founder"`, `pro: true`,
`valid_until: null`. Con una cuenta sin negocio: `ok:false`, `sin_negocio`.
Con un email que no existe en Control: `ok:false`, `error: "sin_vinculacion"`.

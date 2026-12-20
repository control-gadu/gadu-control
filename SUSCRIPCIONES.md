# Suscripciones y billetera prepaga (Fase 4)

La app pasa a comercializarse: cada negocio tiene un **plan**, una **prueba
gratis de 15 días**, **límites de equipo** según el plan y un **saldo prepago**
que administra el superadmin. Cuando la suscripción vence (o una cuenta activa
se queda sin saldo), se bloquean las altas de clientes y ventas hasta cargar
saldo.

> **Founders (Fases A y B):** sobre esta base existe una **excepción**: los
> negocios con licencia **Founder / Lifetime** son gratis de por vida, no vencen,
> no se bloquean y no tienen tope de equipo. Ver §1.1, §2, §3 y §5.1. El flujo
> operativo del panel está en
> [`SUPERADMIN.md`](./SUPERADMIN.md#licencias-founder--lifetime).

| Pieza | Archivo |
| --- | --- |
| SQL aditivo | [`supabase/sql/fase4-suscripciones.sql`](./supabase/sql/fase4-suscripciones.sql) |
| Migración formal (idéntica) | [`supabase/migrations/20261118000000_suscripciones.sql`](./supabase/migrations/20261118000000_suscripciones.sql) |
| SQL de licencias Founder (Fase A) | [`supabase/sql/fase40-founders-lifetime.sql`](./supabase/sql/fase40-founders-lifetime.sql) |
| Migración formal de licencias | [`supabase/migrations/20261221000000_founders_lifetime.sql`](./supabase/migrations/20261221000000_founders_lifetime.sql) |
| Precios vigentes (Fase 73) | [`supabase/sql/fase73-precios-planes.sql`](./supabase/sql/fase73-precios-planes.sql) · [`20270118000000_precios_planes.sql`](./supabase/migrations/20270118000000_precios_planes.sql) |
| Prueba de 15 días (Fase 74) | [`supabase/sql/fase74-prueba-15-dias.sql`](./supabase/sql/fase74-prueba-15-dias.sql) · [`20270119000000_prueba_15_dias.sql`](./supabase/migrations/20270119000000_prueba_15_dias.sql) |
| Precios públicos de la landing (Fase 76) | [`supabase/sql/fase76-planes-publicos.sql`](./supabase/sql/fase76-planes-publicos.sql) · [`20270121000000_planes_publicos.sql`](./supabase/migrations/20270121000000_planes_publicos.sql) |
| Video de la landing (Fase 77) | [`supabase/sql/fase77-contenido-landing.sql`](./supabase/sql/fase77-contenido-landing.sql) · [`20270122000000_contenido_landing.sql`](./supabase/migrations/20270122000000_contenido_landing.sql) |
| Precios por plazo base 30/90/180/365 (Fase 78) | [`supabase/sql/fase78-planes-periodos.sql`](./supabase/sql/fase78-planes-periodos.sql) · [`20270123000000_planes_periodos.sql`](./supabase/migrations/20270123000000_planes_periodos.sql) |
| Matriz de descuentos por plazo (Fase 81) | [`supabase/sql/fase81-descuentos-periodos.sql`](./supabase/sql/fase81-descuentos-periodos.sql) · [`20270126000000_descuentos_periodos.sql`](./supabase/migrations/20270126000000_descuentos_periodos.sql) |
| Detalle de rubro "Otro" en leads (Fase 79) | [`supabase/sql/fase79-rubro-detalle.sql`](./supabase/sql/fase79-rubro-detalle.sql) · [`20270124000000_rubro_detalle.sql`](./supabase/migrations/20270124000000_rubro_detalle.sql) |
| Códigos prepago que activan plan (Fase 80) | [`supabase/sql/fase80-cupones-con-plan.sql`](./supabase/sql/fase80-cupones-con-plan.sql) · [`20270125000000_cupones_con_plan.sql`](./supabase/migrations/20270125000000_cupones_con_plan.sql) |
| Tarifario de la landing | [`src/lib/planesComerciales.ts`](./src/lib/planesComerciales.ts) |
| Verificación SQL | [`supabase/tests/local/60_suscripciones.sql`](./supabase/tests/local/60_suscripciones.sql) · [`240_founders_lifetime.sql`](./supabase/tests/local/240_founders_lifetime.sql) |
| Pantalla cliente | [`src/app/suscripcion/page.tsx`](./src/app/suscripcion/page.tsx) |
| Contexto / guardián | [`SuscripcionProvider.tsx`](./src/components/auth/SuscripcionProvider.tsx) · [`suscripcionActual.ts`](./src/lib/suscripcionActual.ts) |
| Reglas puras | [`src/lib/suscripcion.ts`](./src/lib/suscripcion.ts) |
| Datos de cobro | [`src/lib/pagosInfo.ts`](./src/lib/pagosInfo.ts) |
| Superadmin | [`src/components/superadmin/`](./src/components/superadmin) |
| Recibo (captura/share) | [`src/lib/captura.ts`](./src/lib/captura.ts) |

> **Precios y video en la landing:** desde la Fase 76, `/inicio` lee los
> planes activos con `planes_publicos()` (solo nombre, precio y límites) y cae
> a [`planesComerciales.ts`](./src/lib/planesComerciales.ts) si la RPC no está
> aplicada. La página es dinámica (`force-dynamic`, `no-store`), así que un
> cambio en Superadmin se ve en la próxima visita. La Fase 77 agrega el video
> de YouTube administrado desde Superadmin, con lectura pública acotada y carga
> bajo demanda.
>
> **Plazos:** la Fase 78 agrega `planes.precios_periodos` con 30/90/180/365
> días. La Fase 81 suma **120 días** y la matriz `descuentos_periodos`
> (30/90/120/180/365). Referencia inicial: 90 días -5%, 120 días -8%,
> 180 días -9%, 365 días -15%. El
> panel de Ingresos los edita y la landing los muestra en cada tarjeta.
> Los **códigos prepago** de la Fase 80 pueden llevar un plan: al canjearlos
> suman días/saldo y activan ese plan (los códigos sin plan solo suman).

---

## 1. Aplicar el SQL

Supabase → SQL Editor → pegar `fase4-suscripciones.sql` → Run. Es **aditivo e
idempotente**. Requiere Fases 1, 2.1 y 3 aplicadas.

Crea:

| Objeto | Detalle |
| --- | --- |
| `planes` | `nombre`, `precio_usd`, `limite_empleados`, `limite_revendedores`, `dias_duracion` (30), `activo`. |
| `suscripciones` | Una por negocio: `plan_id`, `estado` (`trial`/`activo`/`vencido`), `fecha_inicio`, `fecha_vencimiento`, `saldo_disponible`. |
| `billetera_movimientos` | `monto`, `tipo` (`recarga`/`descuento_mensual`), `comprobante_url`, `creado_por` (superadmin). |
| Trigger trial | Al crear un negocio se le asigna **trial de 15 días** con el plan base y saldo 0. |
| Backfill | Los negocios existentes reciben un trial de 15 días desde la migración (así producción no queda bloqueada). |
| `invitar_miembro` | Se reemplaza la de Fase 3 para validar los **límites del plan**. |
| `mi_suscripcion()` | RPC para la app: plan, estado, días, saldo, uso y límites. |
| `cargar_saldo_negocio(...)` | RPC de superadmin: suma saldo, pasa a `activo` y extiende el vencimiento. |
| `admin_negocios()` | RPC de superadmin: todos los negocios con dueño, plan, saldo y uso. |

> **Trial de 15 días:** requiere aplicar también
> [`fase74-prueba-15-dias.sql`](./supabase/sql/fase74-prueba-15-dias.sql). Sin
> esa migración, la Fase 4 sigue creando trials de 45 días.

### Planes base

> La columna `planes.precio_usd` conserva ese nombre por compatibilidad, pero
> **desde la Fase 65 contiene pesos argentinos**. Desde la Fase 73 el tarifario
> arranca por encima de **USD 25 por negocio/mes** (referencia USD 50/100/150 a
> $1.000).

| Plan | Precio (ARS) | Referencia USD | Empleadas | Revendedoras | Duración |
| --- | ---: | ---: | ---: | ---: | --- |
| Emprendedor | $ 50.000 | USD 50 | 1 | 2 | 30 días |
| Equipo | $ 100.000 | USD 100 | 3 | 8 | 30 días |
| Mayorista | $ 150.000 | USD 150 | 10 | 25 | 30 días |

Se pueden editar desde el panel de superadmin (precio, límites, días, pausar).
Para subir el tarifario en bloque está
[`fase73-precios-planes.sql`](./supabase/sql/fase73-precios-planes.sql): es
idempotente y **solo sube** precios (no toca límites, saldos ni suscripciones).
La landing pública lee los mismos números de
[`src/lib/planesComerciales.ts`](./src/lib/planesComerciales.ts); un test
verifica nombres y límites contra este seed.

### 1.1 Fase A — Licencias Founder / Lifetime

Supabase → SQL Editor → pegar
[`fase40-founders-lifetime.sql`](./supabase/sql/fase40-founders-lifetime.sql) →
Run. Es **aditivo e idempotente** y va **después** de la Fase 12 (métricas) y la
Fase 24 (`es_lifetime`, `modulos`).

| Objeto | Detalle |
| --- | --- |
| `suscripciones.lifetime_otorgado_en` | `timestamptz`: cuándo se otorgó (null si no es Founder o si se revocó). |
| `suscripciones.lifetime_otorgado_por` | `uuid` → `auth.users`: qué superadmin la otorgó. |
| `suscripciones.lifetime_motivo` | `text`: motivo/nota libre del otorgamiento. |
| `idx_suscripciones_founder` | Índice parcial sobre `negocio_id where es_lifetime`. |
| `admin_marcar_lifetime(uuid, boolean, text)` | RPC de superadmin: otorga/revoca con motivo, trazabilidad, auditoría en `audit_log` e **idempotencia** (`sin_cambios`). Sin cupo de cantidad. |
| `f4_panel_suscripcion_json(uuid)` | Suma `lifetime_otorgado_en`, `lifetime_motivo` y `limites_ilimitados`; para un Founder devuelve `activo`, `9999` días y límites sin tope. |
| `f6_cupo(...)` | Devuelve "sin tope" (centinela `2147483647`) si el negocio es Founder. |
| `invitar_miembro(text, text)` | Mismos motivos de siempre, pero se saltea el límite del plan en un Founder. |
| `cargar_saldo_negocio(...)` | Un Founder devuelve `{ ok:false, motivo:'es_founder' }` y **no** modifica saldo, estado, vencimiento ni movimientos. |
| `admin_metricas_saas()` | MRR y desglose por plan **excluyen** Founders; suma `founders_total` y `founders_activos`. |

> `admin_negocios()` no cambió: los campos nuevos viajan dentro del objeto
> `suscripcion` que ya devolvía la Fase 24.

---

## 2. Reglas de la suscripción

- **Founder / Lifetime:** la licencia vitalicia gana sobre todo lo demás. No
  vence (`dias_restantes = 9999`), no se bloquea por vencimiento ni por saldo
  (`motivo: ok`) y **no admite recarga** (`motivo: es_founder`). Un Founder
  nunca aparece como "trial por vencer" ni como "sin saldo".
- **Trial (15 días):** gratis. Aunque el saldo sea 0, **no se bloquea** la app;
  es la ventana para probar el producto. Al vencer, la cuenta pasa a modo
  lectura hasta que se active un plan.
- **Activa:** se bloquea si el saldo llega a 0 (`motivo: sin_saldo`).
- **Vencida:** se bloquea siempre (`motivo: vencida`), aunque quede saldo.
- **Cargar saldo:** suma el monto, marca `activo` y extiende el vencimiento
  `dias_duracion` días (30) contando desde el mayor entre hoy y el vencimiento
  actual. Si estaba vencida, vuelve a operar.
- Sin conexión se usa el último estado cacheado; al reconectar se refresca.
- Si el SQL de la Fase 4 no está aplicado, la app **no bloquea** (modo
  degradado) y muestra un aviso para aplicar el script.

El proveedor calcula `bloqueo` en el cliente con la fecha real, así un cache de
ayer no puede decir "al día".

## 3. Límites de equipo

`invitar_miembro` cuenta los miembros **activos** del negocio por rol (los
`admin` no cuentan; los inactivos tampoco) y compara con el plan:

- Si ya es miembro con el mismo rol, reinvitar no falla.
- Si cambia de rol o es nuevo, se valida el límite del rol destino (sin contar
  a la propia persona).
- Al superarlo devuelve `motivo: "limite_empleados"` o `"limite_revendedores"`,
  la UI lo explica y ofrece pasar a `/suscripcion`.
- En `/admin/equipo` se ve "Empleadas: X/límite · Revendedoras: Y/límite" y se
  deshabilita el alta cuando el plan está completo.

**Excepción Founder:** si el negocio tiene licencia vitalicia, `f6_cupo()`
devuelve "sin tope" para cualquier rol y `invitar_miembro` se saltea el chequeo
del plan (esto cubre también la invitación por link y `aceptar_invitacion`). El
panel expone `limites_ilimitados: true` y límites `2147483647` (valor centinela)
para que la UI muestre **“Sin límite”**. Los límites del resto de los negocios
no cambian.

---

## 4. App de la dueña

### `/suscripcion` (Mi suscripción)

- Plan actual (precio USD/mes y límites), estado, **días restantes** y saldo a
  favor (USD).
- Uso del equipo vs límites.
- **Cargar Saldo**: muestra **Alias y CBU/CVU** y un botón de WhatsApp para
  mandar el comprobante de la transferencia. Los datos salen de variables de
  entorno:

```env
NEXT_PUBLIC_ALIAS_COBRO=paula.boutique
NEXT_PUBLIC_CBU_COBRO=0000003100010000000001
NEXT_PUBLIC_WHATSAPP_COBRO=5491155550101
```

Si faltan, la pantalla muestra la guía de configuración.

### Con licencia Founder

Si `es_lifetime` es verdadero, `/suscripcion` cambia por completo:

- Título **“Founder — Gratis de por vida (sin vencimiento)”**, con la fecha y el
  motivo del otorgamiento.
- **No** muestra precio mensual, ni fecha de vencimiento, ni el botón **Cargar
  Saldo**, ni el panel de cobro (alias/CBU/WhatsApp).
- En equipo muestra **“Sin límite”** para empleadas y revendedoras (sin barra de
  uso).
- La tarjeta de saldo pasa a “Licencia” con el texto **Gratis**.

### Guardián de altas

Cuando la suscripción está bloqueada, los botones "Nuevo cliente" y "Nueva
venta" muestran el modal **"Tu suscripción venció. Cargá saldo para seguir"**
(con CTA a `/suscripción`) y `/ventas/nueva` no monta el formulario. La capa de
datos también rechaza las altas como última barrera (por ejemplo, un formulario
que ya estaba abierto). Cobrar deudas existentes y ver datos sigue permitido.

---

## 5. Panel de superadmin

En `/superadmin` hay un bloque **"Suscripciones y billetera"**:

1. **Planes:** editar precio/límites/días, crear planes y pausarlos.
2. **Negocios:** buscador por negocio o email del dueño; plan, estado, días,
   saldo, uso y motivo de bloqueo.
3. **Cargar Saldo:** monto en USD (> 0) y comprobante opcional. Al confirmar:
   - se registra el movimiento (`recarga`, con el superadmin como `creado_por`),
   - se suma el saldo y se extiende el vencimiento 30 días,
   - se genera un **recibo de pago** que se puede **compartir por WhatsApp** al
     dueño (imagen PNG capturada con html2canvas, igual que los comprobantes de
     ventas; en móvil usa Web Share, si no descarga la imagen y abre `wa.me`).
4. Si falta el SQL, el panel lo avisa en vez de romperse.

### Negocios: licencias Founder

En `/superadmin/negocios`:

- **Buscador** por nombre, slug o email del dueño.
- **Chips de filtro** `Todos · Founders · Activo · Trial · Vencido · Bloqueado`
  con contador, y el total de Founders en el header.
- **Hacer / Quitar Founder** con confirmación: la hoja explica el efecto y
  permite cargar un **motivo** (máx. 280) que queda en la auditoría.
- La tarjeta muestra el badge `FOUNDER`, la fecha y el motivo del otorgamiento
  y, para un Founder, `Saldo: Sin cargo` y `Vence: Nunca`.

En el bloque **“Suscripciones y billetera”** de `/superadmin/ingresos` los
negocios Founder llevan badge `FOUNDER` y el botón **Cargar saldo** queda
deshabilitado (“Founder · sin recarga”): aunque se abriera, el formulario está
bloqueado y la RPC devuelve `motivo: es_founder` sin tocar nada.

---

## 6. Probar localmente

```powershell
# SQL (PostgreSQL 17 aislado del harness)
.\.pgtest\pg.ps1 reset -Name mt_sus
.\.pgtest\pg.ps1 exec -File supabase\tests\local\00_bootstrap.sql -Name mt_sus
.\.pgtest\pg.ps1 exec -File schema.sql -Name mt_sus
.\.pgtest\pg.ps1 exec -File supabase\tests\local\01_seed_datos.sql -Name mt_sus
.\.pgtest\pg.ps1 exec -File supabase\sql\multi-tenant-fase1.sql -Name mt_sus
.\.pgtest\pg.ps1 exec -File supabase\sql\fase2-1-catalogo-publico.sql -Name mt_sus
.\.pgtest\pg.ps1 exec -File supabase\sql\fase3-equipo-invitaciones.sql -Name mt_sus
.\.pgtest\pg.ps1 exec -File supabase\sql\fase4-suscripciones.sql -Name mt_sus
.\.pgtest\pg.ps1 exec -File supabase\sql\fase74-prueba-15-dias.sql -Name mt_sus
.\.pgtest\pg.ps1 exec -File supabase\tests\local\60_suscripciones.sql -Name mt_sus

# Código
npm run typecheck
npm test
npm run build
```

### Cadena de la Fase A (Founders)

Requiere la Fase 24 aplicada antes. Resultado esperado:
`TODO OK — Fase A (Founders/Lifetime) verificada` (76 aserciones).

```powershell
.\.pgtest\pg.ps1 reset -Name ft
.\.pgtest\pg.ps1 exec -File supabase\tests\local\00_bootstrap.sql -Name ft
.\.pgtest\pg.ps1 exec -File schema.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\tests\local\01_seed_datos.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\sql\multi-tenant-fase1.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\sql\fase2-1-catalogo-publico.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\sql\fase3-equipo-invitaciones.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\sql\fase4-suscripciones.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\sql\fase6-invitaciones-link.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\sql\fase12-metricas-saas.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\sql\fase24-tools-saas.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\sql\fase40-founders-lifetime.sql -Name ft
.\.pgtest\pg.ps1 exec -File supabase\sql\fase40-founders-lifetime.sql -Name ft   # idempotencia
.\.pgtest\pg.ps1 exec -File supabase\tests\local\240_founders_lifetime.sql -Name ft
```

> Si `pg.ps1` se queda colgado al levantar el clúster en Windows (el proceso
> `postgres.exe` hereda la consola del script), corré la misma secuencia con
> `psql` directo contra `127.0.0.1:55432` y `-v ON_ERROR_STOP=1 -f <archivo>`.

---

## 7. Límites conocidos (Fase 4.1)

- No hay cobro automático (Mercado Pago/Stripe): la transferencia y el recibo
  son manuales desde el panel. El tipo `descuento_mensual` ya está previsto en
  la billetera para automatizarlo después.
- No se descuenta saldo automáticamente cada mes todavía: se extiende al cargar.
- El saldo y los planes están en **USD**; la transferencia real la recibe la
  plataforma por fuera de la app.
- No hay email automático de vencimiento; el bloqueo y la pantalla lo avisan.
- El recibo se comparte como imagen; WhatsApp no permite adjuntar desde un link
  web, por eso se usa Web Share cuando el dispositivo lo soporta y si no se
  descarga + abre el chat.
- Editar/borrar un plan con suscripciones activas está protegido por la FK
  (`on delete restrict`): se pausa (`activo=false`) en vez de borrarlo.
- **Founders:** la licencia es **por negocio** (no se hereda por persona: un
  dueño con dos negocios necesita dos marcas), no tiene cupo y **no se puede
  recargar saldo** mientras esté activa. Un Founder no suma al MRR ni a los
  conteos de activos/trial; se reporta en `founders_total` / `founders_activos`.
  En la UI, “Sin límite” se apoya en el valor centinela `2147483647`.

## 8. Prueba Pro de 15 días (Fase 115 · F-05 Fases 169–171)

La prueba es un **overlay opt-in sobre Freemium**, no un plan pago:

- Se habilita **una sola vez por negocio** (`pro_trial_usado`) y no aplica a
  Founder, Pro/Premium ni a negocios con cupo o pagos previos.
- **Compuerta de cupo 60 (F-05):** la prueba queda **pausada** hasta completar
  los **60 cupos Pro pagos** (criterio Opción A: negocios Pro pago activos
  >= 60; con 59 bloquea y con 60 se libera, el cupo #61 ya juega el tramo
  estándar). "Pro pago activo" exige **pago real confirmado** en
  `suscripcion_pagos` (`tipo` alta/renovación y `estado='confirmado'`);
  excluye activaciones manuales sin pago, Founder vigente
  (`f4_founder_vigente()`), prueba y crédito Pro por referidos
  (`f4_contar_pro_pagos_activos()`).
- La compuerta se calcula una sola vez en `f4_prueba_pro_compuerta()`
  (`cupos_pro_pagos`, `cupos_pro_requeridos`, `compuerta_abierta`) y
  `prueba_pro_global_estado()` agrega **`disponible` = `habilitada` &&
  `compuerta_abierta`**: es el único campo que debe mirar la oferta (los
  consumidores TS lo normalizan con `parseEstadoPruebaPro`). El inicio manual
  de SuperAdmin (`admin_iniciar_prueba_pro`, origen `superadmin`) es el
  override auditado que atraviesa flag y compuerta.
- Al iniciar, los motivos propios del negocio (`es_founder`, `ya_usado`,
  `ya_tiene_plan`) se evalúan **antes** de `cupo_60_pendiente`.
- **No** cambia `plan_id`, **no** consume `pro_cupos`, **no** escribe
  `precio_pactado_ars` ni mueve la billetera.
- Durante los 15 días: catálogo hasta **100 productos** (antes 50) y landing
  publicable con los temas/diseños de Pro. El Pro pago tiene **300 productos**;
  el equipo sigue con los límites Freemium (1/1). Al vencer vuelve a **30**.
  El tope de productos de todos los caminos (f98, pausados, panel) lo resuelve
  un solo helper: `f4_limite_productos_negocio(uuid)` (Fase 170: Founder sin
  tope, crédito = `planes.pro`, prueba 100, resto = límite del plan).
- Al vencer, sin pago: vuelve a Freemium permanente sin bloquear la libreta. Los
  productos por encima de **30** se pausan (`activo=false` +
  `pausado_por_plan=true`, conservando stock, ventas y datos) y la landing se
  despublica conservando toda la configuración (`landing_publicada_previa=true`).
- Al pasar a Pro/Premium pago: se republica la landing automáticamente y se
  reactivan los productos pausados por el plan hasta el tope nuevo (los que no
  entran siguen pausados y se gestionan desde **Mi cuenta → Productos pausados**).
- El cierre es **perezoso e idempotente**: se ejecuta al abrir la app / leer
  `mi_suscripcion` (`pro_cerrar_prueba_pro`). No requiere cron externo.
- SQL: [`supabase/sql/fase115-prueba-pro-15-dias.sql`](./supabase/sql/fase115-prueba-pro-15-dias.sql)
  · migración [`20270141300000_prueba_pro_15_dias.sql`](./supabase/migrations/20270141300000_prueba_pro_15_dias.sql).
  F-05: [`supabase/sql/fase169-prueba-pro-cupo60-100.sql`](./supabase/sql/fase169-prueba-pro-cupo60-100.sql)
  · migración [`20270142100000_prueba_pro_cupo60_100.sql`](./supabase/migrations/20270142100000_prueba_pro_cupo60_100.sql).
  Refactor: [`fase170-limite-productos-negocio.sql`](./supabase/sql/fase170-limite-productos-negocio.sql)
  · [`20270142110000_f4_limite_productos_negocio.sql`](./supabase/migrations/20270142110000_f4_limite_productos_negocio.sql)
  · [`fase171-prueba-pro-compuerta-contrato.sql`](./supabase/sql/fase171-prueba-pro-compuerta-contrato.sql)
  · [`20270142120000_prueba_pro_compuerta_contrato.sql`](./supabase/migrations/20270142120000_prueba_pro_compuerta_contrato.sql).
  Verificación local: [`620_prueba_pro.sql`](./supabase/tests/local/620_prueba_pro.sql)
  · [`666_prueba_pro_cupo_60.sql`](./supabase/tests/local/666_prueba_pro_cupo_60.sql)
  · [`667_limite_productos_negocio.sql`](./supabase/tests/local/667_limite_productos_negocio.sql).

## 9. Revertir (entorno de prueba)

```sql
drop function if exists public.admin_negocios();
drop function if exists public.cargar_saldo_negocio(uuid, numeric, text);
drop function if exists public.mi_suscripcion();
drop trigger if exists trg_f4_trial_negocio on public.negocios;
drop function if exists public.f4_asegurar_suscripcion(uuid);
drop function if exists public.f4_plan_base();
drop table if exists public.billetera_movimientos;
drop table if exists public.suscripciones;
drop table if exists public.planes;
```

> **Quitar una licencia no requiere SQL:** desde `/superadmin/negocios` →
> *Quitar Founder*. Si hiciera falta por SQL, es
> `select public.admin_marcar_lifetime('<negocio_id>', false);`.

> Ojo: restaurar `invitar_miembro` requiere volver a correr el SQL de la Fase 3.
> En producción, restaurar el backup previo.

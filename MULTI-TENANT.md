# Multi-tenant (Fase 1) — negocios, roles y RLS

Paula M control pasó de "cada cuenta ve lo suyo" a un modelo **multi-negocio**:
Paula (dueña) tiene empleadas de mostrador y revendedoras de calle. Cada una ve
solo lo que le corresponde, pero **todas las ventas y cobros caen en la misma
contabilidad** del negocio.

- SQL de la migración: [`supabase/sql/multi-tenant-fase1.sql`](./supabase/sql/multi-tenant-fase1.sql)
  (copia formal: [`supabase/migrations/20261115000000_multi_tenant.sql`](./supabase/migrations/20261115000000_multi_tenant.sql)).
- Diagnóstico post-migración: [`supabase/sql/verificar-multitenant.sql`](./supabase/sql/verificar-multitenant.sql).
- Pruebas del SQL (RLS real, PostgreSQL local): [`supabase/tests/local/`](./supabase/tests/local).

---

## 1. Qué se creó

| Pieza | Dónde | Para qué |
| --- | --- | --- |
| `negocios` | SQL | El tenant: `id`, `nombre_negocio`, `dueno_id`, `pin_contabilidad`. |
| `miembros_negocio` | SQL | Quién pertenece a cada negocio y con qué rol (`admin`, `empleado`, `revendedor`), `activo`. |
| `negocio_id` | SQL | Columna en `clientes`, `productos`, `ventas`, `venta_items`, `cuotas`, `pagos`, `cash_closures`. |
| `clientes.creado_por` | SQL | Autoría del cliente: la revendedora solo ve los que cargó ella. |
| Políticas RLS `mt_*` | SQL | Permisos por rol y por negocio; reemplazan las viejas `*_own` por `user_id`. |
| Helpers `SECURITY DEFINER` | SQL | `rol_en_negocio`, `es_admin_negocio`, `es_miembro_negocio`, `negocio_actual`, etc. Evitan recursión de RLS. |
| `AccesoProvider` + `accesoNube` | Frontend | Lee el rol real desde `miembros_negocio` al iniciar sesión, lo cachea para usar sin conexión y publica el acceso a toda la app. |
| `navAcceso` + navegación | Frontend | Oculta Balance a empleadas y revendedoras; el superadmin solo ve su panel. |
| Guards `/admin` y `/superadmin` | Frontend | Aunque se entre por URL directa, cada rol solo abre lo suyo. |
| Filtro de clientes | Frontend | Revendedora: `creado_por = usuario_actual` (además de RLS del lado del servidor). |
| Cron mantenimiento (Tramo C1) | Backend | Endpoint `GET /api/cron/mantenimiento` programado en `vercel.json` (`0 7 * * *` UTC), valida `Authorization: Bearer <CRON_SECRET>` y ejecuta con `service_role`: `f4_cerrar_founders_vencidos`, `f4_cerrar_creditos_pro_vencidos`, `consolidar_referidos` (límite 200). No expuesto a roles de app. |

---

## 2. Cómo aplicarlo en Supabase (en este orden)

> **Antes de empezar:** si la base ya tiene datos reales, hacé un backup
> (Supabase → Database → Backups) o exportá un respaldo JSON desde la app.

1. **SQL Editor → New query** → pegá **todo** el contenido de
   `supabase/sql/multi-tenant-fase1.sql` → **Run**.
   - Es idempotente: si se corta o se corre dos veces, no rompe nada.
   - Asume el esquema actual creado por `schema.sql` (tablas `clientes`,
     `productos`, `ventas`, `cash_closures`, `usuarios`, etc.). Si reconstruís la
     base desde cero, corré `schema.sql` primero.
   - Crea el negocio de Paula y asigna **todos los datos existentes** (ver
     [§5 Backfill](#5-backfill-qué-pasa-con-los-datos-que-ya-existen)).
   - Las últimas filas del resultado muestran el/los negocio(s) creados, sus
     dueños, las filas por negocio y la cantidad de políticas por tabla.
2. **Verificá** con `supabase/sql/verificar-multitenant.sql` (solo lectura):
   tiene que decir `OK`: 0 filas sin `negocio_id`, 0 clientes sin `creado_por`,
   cada negocio con un admin activo y un solo negocio si esperabas consolidar.
3. **Invitá a las empleadas y revendedoras** (ver [§6 Alta de miembros](#6-alta-de-miembros-empleadas-y-revendedoras)).
   La cuenta tiene que existir en Supabase (Authentication → Users): se invita
   desde el panel de Supabase o desde `/registro` de la app.
4. **Desplegá el frontend** (Vercel) con esta versión. Cada persona entra con su
   cuenta de Google y la app resuelve su rol sola.
5. En cada equipo, la primera vez después del deploy: recargar la app (o cerrar
   y volver a abrir) para que se resuelva el acceso y se sincronicen los datos
   que ahora son del negocio.

---

## 3. Matriz de permisos (RLS = la verdad, la UI acompaña)

| Tabla / acción | admin (Paula) | empleado | revendedor | superadmin |
| --- | --- | --- | --- | --- |
| `negocios` | ver y editar el suyo | ver solo el suyo | ver solo el suyo | ver todos (soporte) |
| `miembros_negocio` | ver y gestionar el suyo | ver solo su fila | ver solo su fila | ver todos y gestionar |
| `productos` | CRUD | ver y editar | **solo lectura** | ✗ |
| `clientes` | CRUD | crear / ver / editar todo el negocio | crear / ver / editar **solo los propios** (`creado_por`) | ✗ |
| `ventas` | CRUD | crear / ver / editar | crear / ver / editar **solo de sus clientes** | ✗ |
| `venta_items` | CRUD | crear / ver | crear / ver de sus ventas | ✗ |
| `cuotas` | CRUD | crear / ver / cobrar | crear / ver / cobrar de sus ventas | ✗ |
| `pagos` | CRUD (incluye anulación lógica) | crear / ver / cobrar | crear / ver de sus ventas | ✗ |
| `cash_closures` (contabilidad) | **CRUD** | **✗ (0 filas)** | **✗ (0 filas)** | ✗ |

Reglas transversales:

- Nadie ve datos de **otro negocio** (aislamiento por `negocio_id`).
- Una cuenta **sin membresía activa** ve 0 filas.
- El **superadmin** no ve clientes, ventas, cuotas, pagos ni cierres; solo
  `negocios` y `miembros_negocio`. Por eso la app lo manda a `/superadmin`.
- `activo = false` desvincula a la persona sin borrar su historial: deja de ver
  los datos del negocio, pero las ventas que hizo siguen en la contabilidad.

### Navegación que ve cada rol

| Rol | Pestañas | Balance (`/admin`) |
| --- | --- | --- |
| admin | Inicio, Clientes, Ventas, Catálogo, Balance | **sí** |
| empleado | Inicio, Clientes, Ventas, Catálogo | no (ni por URL: pantalla "sin permiso") |
| revendedor | Inicio, Clientes, Ventas, Catálogo | no |
| superadmin | Superadmin | no |

Además: la revendedora no ve los costos/márgenes del catálogo (solo el precio de
venta), no puede editar productos y en **Clientes** solo aparecen los que cargó
ella (con un aviso en pantalla).

---

## 4. Cómo resuelve la app el rol

1. Al iniciar sesión, `AccesoProvider` consulta
   `miembros_negocio` (`usuario_id = auth.uid()`, `activo = true`) con el nombre
   del negocio y publica `{ rol, negocioId, nombreNegocio, slug, telefono,
   planPro, planCodigo, temaCatalogo, modoCatalogo, esAdmin, esEmpleado,
   esRevendedor, esSuperadmin, verBalance, verContabilidad, editarProductos,
   crearClientes, cobrar, soloPropios }`.
2. El último acceso bueno se guarda en IndexedDB (`app.acceso.negocio`), así la
   app abre sin conexión con el mismo rol (incluye rol, negocio, slug, plan, etc.).
3. Si la tabla no existe (migración sin correr), la app entra en **modo legado**:
   cada cuenta sigue viendo lo suyo como antes y aparece un aviso ámbar para
   aplicar el SQL. RLS sigue siendo la red de seguridad; el modo legado **no**
   aísla negocios (no lo uses en producción más de lo necesario).
4. Si la cuenta **no tiene negocio**, la app le muestra el formulario **"Crear mi
   negocio"** (Fase 3 / Tramo DOC-1): nombre, teléfono público y slug. Al enviarlo
   se inserta en `negocios` (`dueno_id = auth.uid()`) y el trigger
   `trg_mt_negocio_alta_dueno` la deja como `admin` activa; el trigger
   `trg_negocios_slug` normaliza/garantiza el slug. No se auto-crea nada a sus
   espaldas. Ver [`ONBOARDING-Y-EQUIPO.md`](./ONBOARDING-Y-EQUIPO.md).
5. La capa de datos estampa `negocio_id` (y `creado_por` en clientes) en cada
   alta y filtra por rol en la UI; la sincronización deja de separar por
   `user_id` y pasa a separar por negocio, para que las ventas de todas lleguen
   a la contabilidad de Paula.

---

## 5. Backfill: qué pasa con los datos que ya existen

El bloque 6 del SQL hace todo dentro de una transacción, sin borrar ni duplicar:

1. Detecta las cuentas que tienen datos.
2. Crea el negocio de la dueña (nombre tomado de `usuarios.negocio_nombre`,
   `profiles.negocio_nombre` o el mail) y la deja como `admin` activa.
3. Asigna `negocio_id` a **todas** las filas.
4. `clientes.creado_por = user_id` en las filas viejas (así la regla de la
   revendedora funciona también con datos históricos).
5. Verifica que no quede ninguna fila sin negocio ni clientes sin autor; si algo
   quedó mal, **aborta la migración** en vez de dejar la base a medias.

### Si hay más de una cuenta con datos

El default es **modo automático**: un negocio por cuenta con datos (no mezcla a
terceros). En la instalación real de Paula, con una sola cuenta con datos, el
resultado es el mismo: todo queda en su negocio.

Si querés **consolidar todo** en un solo negocio (el de Paula), antes de correr
el script abrí `supabase/sql/multi-tenant-fase1.sql`, buscá `v_email_dueno`
(línea ~701) y completá el email de Paula. En ese modo, todas las filas pasan a
su negocio y el resto de las cuentas con datos quedan como `admin` activas para
no perder acceso (después podés bajarlas a `empleado`).
Si ya corriste la migración en modo automático y hace falta consolidar, corré el
`update` de consolidación de `verificar-multitenant.sql` (comentado) o escribime
y te paso el script puntual.

---

## 6. Alta de miembros (empleadas y revendedoras)

> **Desde la Fase 3 / Tramo DOC-1, lo normal es invitar desde la app:**
> `/admin` → "Mi equipo" → `/admin/equipo` (correo + rol). Ver
> [`ONBOARDING-Y-EQUIPO.md`](./ONBOARDING-Y-EQUIPO.md). El SQL de abajo queda
> como alternativa de soporte o para scripts.
>
> La persona tiene que haber entrado **al menos una vez con Google** para que
> exista su cuenta; si todavía no entró, el panel avisa "Pídele que ingrese a
> la app con Google primero y avisame".

### RPCs disponibles (Fase 3 + Tramo D7)

| RPC | Qué hace |
| --- | --- |
| `invitar_miembro(p_email text, p_rol text, p_negocio_id uuid default null)` | Busca la cuenta por correo, crea/actualiza la membresía con rol `empleado` o `revendedor`. Devuelve `{ok, motivo}` con `invitado`, `actualizado`, `no_existe`, `es_dueno`, `es_admin`, `no_admin`, `email_invalido`, `rol_invalido`, `sin_negocio`, `sin_sesion` o `error`. |
| `equipo_negocio(p_negocio_id uuid default null)` | Devuelve el negocio y sus miembros (correo, nombre, rol, estado, alta, si es dueña). |
| `cambiar_estado_miembro(p_usuario_id uuid, p_activo boolean, p_negocio_id uuid default null)` | Activa/desactiva (`activo = true/false`) sin borrar historial. |
| `actualizar_comision_revendedora(p_usuario_id uuid, p_porcentaje numeric, p_negocio_id uuid default null)` | Actualiza el % de comisión de una revendedora (Tramo D7). |

Todas revocadas de `PUBLIC` y otorgadas solo a `authenticated`; las tablas
siguen protegidas por RLS.

### Instalación nueva sin datos (primer negocio)

La primera persona que entra con Google ya puede crearlo desde el formulario
**"Crear mi negocio"** (Fase 3). Si preferís hacerlo por SQL (el trigger la deja
como `admin`):

```sql
insert into public.negocios (nombre_negocio, dueno_id)
select 'Paula M control', id
  from auth.users
 where lower(email) = lower('paula@gmail.com');
```

1. La persona se registra en la app con Google (o la invitás desde
   Supabase → Authentication → Users). Eso crea la fila en `auth.users`.
2. En **SQL Editor**, con el email de Paula y el de la persona:

```sql
-- Cambiá los emails y el rol ('empleado' o 'revendedor').
insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
select n.id, u.id, 'empleado', true
  from public.negocios n
  join auth.users u on lower(u.email) = lower('empleada@gmail.com')
 where n.dueno_id = (select id from auth.users where lower(email) = lower('paula@gmail.com'))
on conflict (negocio_id, usuario_id)
do update set rol = excluded.rol, activo = true, actualizado_en = now();
```

3. La persona recarga la app: ya ve las pestañas de su rol.

Consultas útiles (SQL Editor):

```sql
-- Quiénes están en el negocio y con qué rol
select n.nombre_negocio, u.email, m.rol, m.activo, m.creado_en
  from public.miembros_negocio m
  join public.negocios n on n.id = m.negocio_id
  join auth.users u on u.id = m.usuario_id
 order by m.creado_en;

-- Cambiar rol
update public.miembros_negocio m
   set rol = 'revendedor', actualizado_en = now()
  from auth.users u
 where u.id = m.usuario_id and lower(u.email) = lower('persona@gmail.com');

-- Dar de baja sin borrar historial (deja de ver los datos del negocio)
update public.miembros_negocio m
   set activo = false, actualizado_en = now()
  from auth.users u
 where u.id = m.usuario_id and lower(u.email) = lower('persona@gmail.com');
```

> El script SQL corre como `postgres` (bypassa RLS), por eso en el SQL Editor
> podés administrar membresías sin ser admin del negocio. Desde la app, en
> cambio, solo el admin del negocio o el superadmin pueden hacerlo (RLS).

---

## 7. Seguridad: qué NO hace la Fase 1

- **`pin_contabilidad`** existe pero todavía no se usa: queda en texto plano y
  nullable. Fase 2: guardarlo como hash (`pgcrypto`) y pedirlo para abrir
  Balance. **No cargues un PIN real hasta que exista ese cambio**: hoy la fila
  de `negocios` es legible por todos los miembros activos (para mostrar el
  nombre del negocio en la cabecera), así que un miembro podría leer el PIN.
- **Invitaciones por email** desde la app: hoy se hacen por SQL Editor. Fase 2:
  invitación con token + alta automática de membresía.
- **Panel de miembros** dentro de la app: la tabla ya lo permite; falta la
  pantalla (Fase 2). Los emails de las cuentas no se exponen al cliente.
- **Realtime / límites por revendedor** (cupos, comisiones): Fase 2.
- La UI oculta y filtra, pero la **seguridad real es RLS**. Si se desactiva RLS
  o se corren políticas permisivas viejas, los datos se filtran aunque la UI
  esté bien.

---

## 8. Probar todo localmente (sin tocar el Supabase real)

El repo trae un harness de PostgreSQL 17 aislado (puerto 55432, cluster en
`.pgtest/`, no toca el servidor instalado en la máquina):

```powershell
# 1) Base limpia con los stubs de auth/storage y usuarios de prueba
.\.pgtest\pg.ps1 reset -Name mt
.\.pgtest\pg.ps1 exec -File supabase\tests\local\00_bootstrap.sql -Name mt

# 2) Esquema actual + datos de ejemplo (antes de la migración)
.\.pgtest\pg.ps1 exec -File schema.sql -Name mt
.\.pgtest\pg.ps1 exec -File supabase\tests\local\01_seed_datos.sql -Name mt

# 3) Migración (dos veces: idempotencia) y verificación de RLS
.\.pgtest\pg.ps1 exec -File supabase\sql\multi-tenant-fase1.sql -Name mt
.\.pgtest\pg.ps1 exec -File supabase\sql\multi-tenant-fase1.sql -Name mt
.\.pgtest\pg.ps1 exec -File supabase\tests\local\20_rls_verificacion.sql -Name mt

# 4) Apagar el cluster de pruebas
.\.pgtest\pg.ps1 stop
```

Tests del frontend (roles, permisos y filtros):

```powershell
npm run typecheck
npm test
```

---

## 9. Revertir

No hay "undo" automático de la migración: agrega columnas y tablas, y reemplaza
políticas. Si hiciera falta volver atrás (por ejemplo, en un entorno de prueba):

```sql
-- Quita las políticas nuevas y vuelve a las viejas por user_id.
do $$
declare p record;
begin
  for p in select schemaname, tablename, policyname from pg_policies
            where schemaname = 'public'
              and tablename in ('negocios','miembros_negocio','clientes','productos',
                                'ventas','venta_items','cuotas','pagos','cash_closures')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;
-- y volver a correr schema.sql (recrea las políticas viejas). Los datos y las
-- columnas negocio_id/creado_por quedan; no molestan.
```

En producción, lo correcto es restaurar el backup previo.

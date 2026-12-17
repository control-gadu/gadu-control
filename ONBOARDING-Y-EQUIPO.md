# Onboarding, cierre de sesión y panel de equipo (Fase 3)

Resuelve los tres bugs de UX que quedaron de la Fase 1:

1. Una cuenta nueva ya **puede crear su propio negocio** (antes quedaba en un
   bucle de "Sin acceso").
2. El botón **"Cerrar sesión"** funciona también con la PWA y una sesión vieja
   (antes el login/middleware devolvían a la app).
3. La dueña ya tiene un **panel de equipo** para invitar empleadas/revendedoras
   sin entrar al SQL Editor.

| Pieza | Archivo |
| --- | --- |
| SQL (RPC de equipo) | [`supabase/sql/fase3-equipo-invitaciones.sql`](./supabase/sql/fase3-equipo-invitaciones.sql) |
| Migración formal (idéntica) | [`supabase/migrations/20261117000000_equipo_invitaciones.sql`](./supabase/migrations/20261117000000_equipo_invitaciones.sql) |
| Verificación SQL | [`supabase/tests/local/50_equipo_invitaciones.sql`](./supabase/tests/local/50_equipo_invitaciones.sql) |
| Onboarding | [`src/components/auth/OnboardingNegocio.tsx`](./src/components/auth/OnboardingNegocio.tsx) + [`RutaPorRol.tsx`](./src/components/auth/RutaPorRol.tsx) |
| Cierre de sesión | [`src/lib/sesionSalida.ts`](./src/lib/sesionSalida.ts) y [`src/lib/ingreso.ts`](./src/lib/ingreso.ts) |
| Panel de equipo | [`src/app/admin/equipo/page.tsx`](./src/app/admin/equipo/page.tsx) |
| Lógica pura / Supabase | [`src/lib/negocio.ts`](./src/lib/negocio.ts) · [`src/lib/negocioNube.ts`](./src/lib/negocioNube.ts) |
| Service worker (v5) | [`public/sw.js`](./public/sw.js) |
| Cron diario (Tramo C1) | [`src/lib/cronMantenimiento.ts`](./src/lib/cronMantenimiento.ts) · [`src/app/api/cron/mantenimiento/route.ts`](./src/app/api/cron/mantenimiento/route.ts) · `vercel.json` |
| Comisiones y liquidaciones (Tramo D7) | [`src/lib/liquidaciones.ts`](./src/lib/liquidaciones.ts) · [`src/lib/rendimientoNube.ts`](./src/lib/rendimientoNube.ts) · [`src/components/admin/liquidaciones-revendedoras.tsx`](./src/components/admin/liquidaciones-revendedoras.tsx) · [`src/app/rendimiento/page.tsx`](./src/app/rendimiento/page.tsx) |
| Ubicación de producto (Tramo R4-B3) | [`src/lib/ubicacionProducto.ts`](./src/lib/ubicacionProducto.ts) · [`src/components/ventas/ubicacion-producto-sheet.tsx`](./src/components/ventas/ubicacion-producto-sheet.tsx) · [`src/app/productos/page.tsx`](./src/app/productos/page.tsx) |

---

## 1. Onboarding: "Crear mi negocio"

**Cuándo aparece:** la persona ya inició sesión con Google pero no es dueña ni
miembro activo de ningún negocio (`AccesoProvider.estado === "sin-negocio"`).
En vez de la pantalla "Sin acceso", ve un formulario.

**Qué pide:**

| Campo | Reglas |
| --- | --- |
| Nombre del negocio | Obligatorio. Es el nombre que se muestra en la app y en el catálogo. |
| Teléfono público | Opcional (se puede cargar después). Lo usan los botones de WhatsApp del catálogo. |
| Slug / link público | Se **sugiere** desde el nombre (`Couture Boutique` → `couture-boutique`), editable. Minúsculas, números y guiones; el link final queda `/catalogo/<slug>`. Si ya está en uso, la base agrega `-2`, `-3`… o el formulario pide otro. |

**Qué pasa al enviar:**

1. `INSERT` en `negocios` con `dueno_id = auth.uid()` (RLS de la Fase 1).
2. El trigger `trg_mt_negocio_alta_dueno` crea la fila en `miembros_negocio`
   como `admin` activa.
3. El trigger `trg_negocios_slug` normaliza/garantiza el slug (Fase 2.1).
4. El formulario refresca el acceso y recarga en `/` (Dashboard). La app ya
   opera con el negocio nuevo.

**Si falta SQL:** si la base es anterior a la Fase 2.1, el negocio se crea
igual sin slug/teléfono y el formulario avisa que el catálogo público se
activará al aplicar ese SQL. Si falta la Fase 1, se muestra un error claro.

### ¿Y el middleware?

El middleware no participa de la creación del negocio: solo protege las
**páginas** con la cookie de sesión. El alta es un `INSERT` directo a Supabase
(RLS: `dueno_id = auth.uid()`) desde una pantalla que ya está autenticada, así
que no hay que agregar excepciones ni rutas nuevas. `/login` sigue siendo
pública y el SW nunca la cachea (ver abajo).

---

## 2. Cierre de sesión (fix del bucle)

`cerrarSesionCompleta()` es el único camino de salida (lo usan `/cuenta`,
`/login` y `SinPermiso`). Orden exacto:

1. `supabase.auth.signOut()` con un **tope de 4 s** (sin red no se cuelga).
2. Si la sesión local sigue viva (cookie vieja / PWA), fuerza
   `signOut({ scope: "local" })`, que no depende del servidor.
3. Limpia el estado local: acceso en memoria, cache del rol/negocio en
   IndexedDB, cuenta activa del dispositivo y marcas de sincronización.
4. **Recarga completa** con `window.location.href = "/login?salida=1"`.

El `?salida=1` es la segunda parte del arreglo: `/login` normalmente redirige a
la app si detecta sesión; con esa marca **no rebota** aunque quede una cookie
vieja, y muestra un aviso ("Cerraste sesión en este dispositivo").

Además, el service worker subió a **v5**:

- `/login` y `/registro` **no se cachean nunca** (siempre red); antes podían
  quedar en la caché y servir una copia vieja de la app.
- La versión nueva limpia las cachés anteriores al activarse.

**Si a alguien le sigue pasando:** cerrar la PWA del todo y abrirla de nuevo
(para que tome el SW v5), o en el navegador borrar datos del sitio. Es un
problema de caché del dispositivo, no de la sesión.

---

## 3. Panel de equipo: `/admin/equipo`

- **Quién entra:** solo la dueña (`admin`); empleadas y revendedoras ven "sin
  permiso" y el superadmin tampoco (no tiene negocio). El ítem no está en la
  barra inferior: se llega desde el botón **"Mi equipo"** del Balance (`/admin`).
- **Invitar:** correo + rol (Empleada o Revendedora). No se puede invitar como
  admin desde acá.
  - Si la cuenta **ya existe** (la persona entró alguna vez con Google), se crea
    o actualiza su membresía en `miembros_negocio` con `activo = true`.
  - Si **no existe**: *"Pídele que ingrese a la app con Google primero y avisame."*
    Cuando entre, volvés a invitarla desde el mismo panel.
  - Invitar de nuevo a alguien que ya está **actualiza su rol** (sirve para pasar
    de empleada a revendedora, etc.).
- **Lista:** dueña primero y después el equipo, con nombre/correo, rol y estado
  (Activa / Inactiva). La dueña no se puede modificar.
- **Comisión editable:** cada revendedora muestra su % de comisión acordado
  (editable inline, con guardado inmediato vía RPC `actualizar_comision_revendedora`).
- **Desactivar acceso:** `activo = false`. La persona deja de ver clientes,
  ventas y pagos de inmediato (RLS), pero **no se borra nada**: su historial y
  sus ventas siguen en la contabilidad. Se puede **reactivar** después.
- Protecciones: no se puede desactivar a la dueña, ni a uno mismo, ni a alguien
  que no sea del negocio; un miembro `admin` no se degrada por invitación.

> **Cron diario (Tramo C1):** el endpoint `GET /api/cron/mantenimiento` (programado
> en `vercel.json` con `0 7 * * *` UTC) ejecuta, con `service_role` y validando
> `Authorization: Bearer <CRON_SECRET>`, tres tareas de mantenimiento:
> 1. `f4_cerrar_founders_vencidos` — cierra Founders temporales expirados.
> 2. `f4_cerrar_creditos_pro_vencidos` — cierra créditos Pro vencidos.
> 3. `consolidar_referidos` — consolida referidos que pasaron la garantía y
>    otorga bloques de 10 (crédito Pro).
>
> Requiere configurar `CRON_SECRET` en Vercel (Settings → Environment Variables
> → Production). Sin el secreto el route responde `503`; con header inválido `401`.
> El cron **no** se ejecuta en local salvo que se seteen las variables; contra
> Supabase remoto, solo se invoca desde Vercel.

### Cómo invita la base (por qué hace falta SQL)

El cliente no puede leer `auth.users` de otras cuentas (ni debe). Las RPC
`SECURITY DEFINER` resuelven el correo del lado del servidor y validan que quien
llama sea la dueña/admin de ese negocio:

| RPC | Qué hace |
| --- | --- |
| `invitar_miembro(p_email text, p_rol text)` | Busca la cuenta por correo, crea/actualiza la membresía. Devuelve `{ok, motivo}` con `invitado`, `actualizado`, `no_existe`, `es_dueno`, `es_admin`, `no_admin`, `email_invalido`, `rol_invalido`, `sin_negocio`, `sin_sesion` o `error`. |
| `equipo_negocio(p_negocio_id uuid default null)` | Devuelve el negocio y sus miembros (correo, nombre, rol, estado, alta, si es dueña). Acepta `p_negocio_id` opcional (contexto multi-negocio). |
| `cambiar_estado_miembro(p_usuario_id uuid, p_activo boolean, p_negocio_id uuid default null)` | Activa/desactiva sin borrar. Acepta `p_negocio_id` opcional. |
| `actualizar_comision_revendedora(p_usuario_id uuid, p_porcentaje numeric, p_negocio_id uuid default null)` | Actualiza el % de comisión de una revendedora. |

Todas revocadas de `PUBLIC` y otorgadas solo a `authenticated` (y `service_role`
para las de mantenimiento); las tablas siguen protegidas por RLS.

---

## 4. Aplicar en producción (orden)

1. Backup de Supabase.
2. SQL Editor → `supabase/sql/fase3-equipo-invitaciones.sql` → Run.
3. Verificar que el diagnóstico final liste los miembros por negocio y que
   `invitar_miembro`, `equipo_negocio`, `cambiar_estado_miembro` y
   `actualizar_comision_revendedora` existan.
4. **Cron diario (Tramo C1):**
   - En Vercel → Settings → Environment Variables → agregar `CRON_SECRET` en
     **Production** (generar con `openssl rand -hex 32`).
   - Verificar `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en
     Production/Preview/Development.
   - Hacer **Redeploy** para que Vercel registre el cron de `vercel.json`.
5. Deploy del frontend. La primera recarga de cada dispositivo descarga el
   service worker v5.
6. Prueba de humo:
   - Con una cuenta nueva: iniciar sesión → "Crear mi negocio" → dashboard.
   - En `/admin/equipo`: invitar a alguien que ya haya entrado con Google.
   - En `/cuenta`: "Cerrar sesión" → debe quedar en `/login` sin rebotar.
   - Verificar que `/api/cron/mantenimiento` responde `200` con header
     `Authorization: Bearer <CRON_SECRET>` (en Vercel: Logs → Functions → cron).

---

## 5. Probar localmente

```powershell
# SQL (PostgreSQL 17 aislado del harness)
.\.pgtest\pg.ps1 reset -Name mt_eq
.\.pgtest\pg.ps1 exec -File supabase\tests\local\00_bootstrap.sql -Name mt_eq
.\.pgtest\pg.ps1 exec -File schema.sql -Name mt_eq
.\.pgtest\pg.ps1 exec -File supabase\tests\local\01_seed_datos.sql -Name mt_eq
.\.pgtest\pg.ps1 exec -File supabase\sql\multi-tenant-fase1.sql -Name mt_eq
.\.pgtest\pg.ps1 exec -File supabase\sql\fase2-1-catalogo-publico.sql -Name mt_eq
.\.pgtest\pg.ps1 exec -File supabase\sql\fase3-equipo-invitaciones.sql -Name mt_eq
.\.pgtest\pg.ps1 exec -File supabase\tests\local\50_equipo_invitaciones.sql -Name mt_eq

# Tramo D7 (comisiones/liquidaciones) — requiere migración 20270142020000_comisiones_devoluciones.sql
.\.pgtest\pg.ps1 exec -File supabase\sql\fase161-comisiones-devoluciones.sql -Name mt_eq

# Código
npm run typecheck
npm test
npm run build
```

> **Cron (Tramo C1):** para probar el endpoint localmente, seteá variables en
> `.env.local` (`CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`)
> y llamá a `GET /api/cron/mantenimiento` con `Authorization: Bearer <CRON_SECRET>`.
> Contra Supabase remoto, solo se invoca desde Vercel.

---

## 6. Límites conocidos

- No se envían emails automáticos (como pedía el alcance): la dueña avisa a la
  persona y la invita cuando ya entró una vez. Fase 3.1 puede sumar invitación
  por email con token + link directo.
- Un miembro puede pertenecer a más de un negocio en la base, pero la app
  resuelve **un** negocio activo (el suyo); no hay selector de negocio todavía.
- La dueña no puede cambiar su propio nombre/teléfono desde este panel: eso vive
  en Ajustes (el teléfono se sincroniza con `negocios.telefono`).
- Desactivar no revoca la sesión de Google de la persona: deja de ver los datos
  por RLS; si vuelve a entrar, la app le mostrará "Sin acceso".
- El superadmin no gestiona equipos desde acá (lo hace por SQL/soporte).
- **Tramo D7 (comisiones/liquidaciones):** el reintegro de una devolución se
  registra como egreso en `gastos` (categoría `reintegros`); no toca cierres de
  caja históricos. La revendedora ve su "Saldo a favor" si ya transfirió de más
  tras una devolución.
- **Tramo R4-B3 (ubicación):** cada producto muestra su ubicación/almacén en
  `/productos` y en `/ventas/nueva`; la dueña puede editarla inline (no toca
  stock ni precio).

## 7. Revertir (entorno de prueba)

```sql
drop function if exists public.invitar_miembro(text, text);
drop function if exists public.equipo_negocio();
drop function if exists public.cambiar_estado_miembro(uuid, boolean);
```

En producción, restaurar el backup previo.

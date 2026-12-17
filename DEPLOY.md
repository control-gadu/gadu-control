# Guía de despliegue — Paula M control

> **Acceso:** la app ahora exige iniciar sesión con Google. Las instrucciones de
> Supabase de esta guía siguen sirviendo para las tablas y RLS, pero el alta de
> cuentas es solo OAuth. Seguí [`AUTENTICACION-GOOGLE.md`](AUTENTICACION-GOOGLE.md)
> para habilitar Google y configurar las URLs.
>
> Para el **pase a producción real** (limpiar Supabase, variables definitivas y
> QA) usá [`PRODUCCION.md`](PRODUCCION.md). Esta guía queda como referencia de
> despliegue general.

Stack del proyecto: **Next.js 15 + Supabase + Vercel + PWA**.
Esta guía asume que ya tenés cuenta en GitHub, Vercel y Supabase.

> **Estado:** el bug de “Cargando datos / Cargando cifras” ya está corregido
> con timeout + reintentos + lectura directa de respaldo. Verificado en una
> instalación limpia y en un build de producción: la app abre con datos y las
> mutaciones (cobros) se reflejan sin recargar. El build de producción compila
> limpio (10 rutas).

---

## 0. Checklist previo (10 minutos)

- [ ] La app abre con datos en `http://localhost:3000` (no queda en “Cargando…”).
- [ ] `npm run typecheck` pasa.
- [ ] `npm run build` pasa en limpio. El proyecto fija `experimental.cpus = 1`
      para que también compile en una máquina de 8 GB sin quedarse sin RAM.
- [ ] Probaste crear una clienta, una venta, cobrar y anular un pago.
- [ ] Probaste la app en el celular a 390–430 px.
- [ ] Tenés un **respaldo JSON** de los datos locales que quieras conservar
      (Admin → Reportes → Descargar respaldo).
- [ ] No hay datos reales en un repositorio público.

### Qué NO se debe publicar

Quedaron **herramientas locales** en el proyecto:

- `public/vista-previa.html` (maqueta visual)
- `public/ver-en-movil.html` y `public/qr-vista-previa.png` (acceso por WiFi)
- `public/qa-data.html` y `public/qa-reset.html` (si todavía existen)

Ya están excluidas por `.gitignore` y por `.vercelignore`. Si usás Git para
desplegar, no se suben. **Nunca** subas `.env.local`.

---

## 1. Supabase

### 1.1 Crear el proyecto

1. Entrá a <https://supabase.com/dashboard> → **New project**.
2. Nombre: `paula-m-control` (o el que quieras).
3. Región: la más cercana (por ejemplo, South America / São Paulo).
4. Guardá la contraseña de la base.

### 1.2 Crear las tablas y la seguridad

1. En el proyecto: **SQL Editor → New query**.
2. Copiá **todo** el contenido de [`schema.sql`](schema.sql) y pegalo.
3. **Run**.
4. Deberías ver creadas: `profiles`, `clientes`, `productos`, `ventas`,
   `venta_items`, `cuotas`, `pagos`, RLS y el bucket `productos`.

> Ejecutá el SQL **una sola vez**. Las políticas `CREATE POLICY` no son
> idempotentes; si lo corrés dos veces, puede fallar. Si necesitás rehacerlo,
> usá un proyecto nuevo o borrá las políticas antes.

### 1.3 Configurar el acceso

1. **Authentication → Providers → Email**: habilitado.
2. Para probar rápido, **Authentication → Sign In / Providers → Email**:
   desactivá “Confirm email” (después podés volver a activarlo).
3. **Authentication → URL Configuration**:
   - Site URL: `https://TU-APP.vercel.app` (lo completás después de Vercel).
   - Redirect URLs: `https://TU-APP.vercel.app/**`.
4. **Project Settings → API**:
   - Copiá **Project URL**.
   - Copiá **anon / public**.
   - **No** copies `service_role` al frontend.

### 1.4 Puente GADU Turnos (Fases 109 y 115)

El link de reservas de la landing vive en `negocios.landing_url_turnos` y lo
exponen las RPC `mi_landing_propia`, `guardar_mi_landing` y `landing_publica`.
Aplicá los scripts en este orden:

1. [`supabase/sql/fase109-puente-turnos-landing.sql`](supabase/sql/fase109-puente-turnos-landing.sql):
   agrega la columna, el CHECK de https y las tres RPC con `url_turnos`.
2. [`supabase/sql/fase115-prueba-pro-15-dias.sql`](supabase/sql/fase115-prueba-pro-15-dias.sql):
   overlay de la prueba Pro. **No vuelve a crear la columna**; recrea las tres
   RPC y conserva `url_turnos`, por eso requiere la 109 aplicada antes.

El CHECK de `landing_url_turnos` exige entre **12 y 500 caracteres**.
`guardar_mi_landing` recorta a 500 y valida que sea https, pero no repite la
longitud mínima: una URL más corta la rechaza el CHECK de la tabla.

---

## 2. Variables de entorno

### 2.1 Local (para probar antes de publicar)

Editá `.env.local` (no se sube al repo):

```env
NEXT_PUBLIC_SUPABASE_URL=https://TU-PROYECTO.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=TU_ANON_KEY
NEXT_PUBLIC_APP_NAME="Paula M control"
NEXT_PUBLIC_DEFAULT_CURRENCY="ARS"
```

Reiniciá `npm run dev` después de cambiarlas.

### 2.2 Vercel

En **Settings → Environment Variables** agregá, para Production, Preview y
Development:

| Variable | Valor |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://TU-PROYECTO.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | tu anon key pública |
| `NEXT_PUBLIC_APP_NAME` | `Paula M control` (opcional) |
| `NEXT_PUBLIC_DEFAULT_CURRENCY` | `ARS` (opcional) |
| `NEXT_PUBLIC_GADU_TURNOS_URL` | `https://TU-TURNOS.vercel.app` (opcional) |
| `NEXT_PUBLIC_GADU_TURNOS_SUPERADMIN_URL` | `https://TU-TURNOS.vercel.app/superadmin` (opcional) |

Si cambiás una variable, hacé **Redeploy**.

### 2.3 GADU Turnos (opcional)

Ambas URLs se validan como `https://`; si faltan o son inválidas, la app las
trata como `null` y **oculta** los enlaces correspondientes (no inventa rutas):

- `NEXT_PUBLIC_GADU_TURNOS_URL`: link público de Turnos. Habilita “Reservar
  turno”/“Volver a GADU Turnos” y el bloque de ecosistema de `/inicio`.
- `NEXT_PUBLIC_GADU_TURNOS_SUPERADMIN_URL`: panel de SuperAdmin de Turnos.
  Habilita el salto entre paneles; no comparte sesión ni tokens.

El build las inlinea: después de cambiarlas hay que redeployar.

### 2.4 Cron diario de mantenimiento (Tramo C1)

`vercel.json` programa `GET /api/cron/mantenimiento` todos los días a las
`0 7 * * *` (UTC; 04:00 en Argentina). El endpoint ejecuta, con
`service_role`, tres tareas existentes: barrido de Founders temporales
vencidos, cierre de créditos Pro vencidos y consolidación de referidos
(`p_limit: 200`).

1. Generá un secreto aleatorio, por ejemplo `openssl rand -hex 32`.
2. En Vercel → **Settings → Environment Variables** agregá `CRON_SECRET` en
   **Production** (sin prefijo `NEXT_PUBLIC_`). Verificá también
   `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (sólo servidor).
3. Hacé **Redeploy**. Vercel Cron manda automáticamente
   `Authorization: Bearer <CRON_SECRET>`.

Sin `CRON_SECRET` el route responde `503`; con header ausente o incorrecto,
`401`. Si alguna RPC falla, sigue con las demás y responde `500`; si las tres
terminan bien, `200` con los conteos. La respuesta nunca incluye secretos ni
datos de negocios.

Para probarlo a mano:

```powershell
# Sin header: debe responder 401
curl.exe -i "https://TU-APP.vercel.app/api/cron/mantenimiento"

# Con el secreto cargado en la terminal (nunca escribirlo en el repo)
curl.exe -i -H "Authorization: Bearer $env:CRON_SECRET" "https://TU-APP.vercel.app/api/cron/mantenimiento"
```

> El cron no requiere migración SQL nueva: las tres RPC ya existen y sólo
> `service_role` puede ejecutarlas. No se corre en local salvo que se seteen
> las variables; contra Supabase remoto, ejecutar sólo desde Vercel.

---

## 3. GitHub

### 3.1 Crear el repositorio

1. GitHub → **New repository**.
2. Nombre: `paula-m-control`.
3. **Private** (recomendado: es una app financiera).
4. No lo inicialices con README (el proyecto ya tiene uno).

### 3.2 Revisar qué se va a subir

```bash
git status
git check-ignore -v .env.local public/vista-previa.html
git ls-files public/sw.js
```

- `.env.local` **no** debe aparecer en `git status`.
- `public/sw.js` **sí** debe estar versionado (es el service worker propio).
  Si no aparece, ejecutá `git add public/sw.js`.
- `public/vista-previa.html`, `ver-en-movil.html` y `qr-*` están ignorados.

### 3.3 Primer commit y push

```bash
# opcional: descartar logs/temporales que no van
Remove-Item build*.log, postcss.config.zip -ErrorAction SilentlyContinue

git add .
git commit -m "feat: Paula M control v0.2 - rediseño, temas y PWA"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/paula-m-control.git
git push -u origin main
```

Si el remoto ya existe:

```bash
git remote set-url origin https://github.com/TU-USUARIO/paula-m-control.git
git push -u origin main
```

> Antes del `git add .`, revisá `git status` y asegurate de que no estén
> `node_modules`, `.next`, `.env.local` ni las herramientas locales. Si el
> repo es público, no subas `docs/`, `DIAGNOSTICO*.md` ni capturas internas:
> no son necesarias para la app.

---

## 4. Vercel

1. <https://vercel.com/new> → **Import Git Repository**.
2. Elegí `paula-m-control`.
3. Configuración:
   - **Framework Preset:** Next.js (se detecta solo).
   - **Root Directory:** `./` (la raíz del repo).
   - **Build Command:** `npm run build`.
   - **Output Directory:** `.next` (por defecto).
   - **Install Command:** `npm install`.
   - **Node.js Version:** 22.x.
4. Agregá las variables de entorno del paso 2.2.
5. **Deploy**.
6. Cuando termine, copiá la URL (`https://....vercel.app`) y volvé a Supabase →
   Authentication → URL Configuration para poner esa URL como **Site URL**.
7. Si cambiás el dominio o las variables, **Redeploy**.

### Si usás Vercel CLI en lugar de Git

```bash
npm i -g vercel
vercel --prod
```

El proyecto incluye `.vercelignore` para no subir previews/QA/docs. Aun así,
Git + Vercel es más reproducible.

---

## 5. Pasar los datos locales al deploy

Los datos de `localhost:3000` viven en **IndexedDB de ese origen**. Al abrir
`https://tu-app.vercel.app` es otro origen: **no aparecen automáticamente**.

1. En la app local (cuando cargue bien): **Admin → Reportes → Descargar respaldo**.
2. En la app publicada: iniciá sesión con la cuenta de la dueña.
3. **Admin → Reportes → Restaurar respaldo** y elegí el JSON.
4. Verificá clientas, ventas, cuotas y pagos.

También podés cargar todo desde cero; la demo solo se siembra si la base está
vacía y no hay sesión de Supabase.

---

## 6. Verificación post-deploy

### Funcional

- [ ] Abre `https://TU-APP.vercel.app/` sin quedar en “Cargando…”.
- [ ] Crear cuenta / iniciar sesión.
- [ ] Crear una clienta, un producto y una venta.
- [ ] Cobrar una cuota completa y una parcial.
- [ ] Ver la ficha y el historial; anular el pago.
- [ ] Descargar un respaldo y volver a restaurarlo.
- [ ] Probar en el celular (misma URL, HTTPS).

### PWA

- [ ] `/manifest.json` responde 200 con `Paula M control`.
- [ ] `/sw.js` responde 200 (no 404). Debe estar commiteado.
- [ ] `/offline.html` responde 200.
- [ ] Instalar en pantalla de inicio (Android/iOS).
- [ ] Abrir una vez online, luego offline: la app shell carga.

### Supabase / RLS

- [ ] La cuenta puede leer y escribir sus propios datos.
- [ ] Con otra cuenta no se ven los datos de la primera.
- [ ] La tabla `profiles` tiene el perfil de la dueña.
- [ ] No hay claves `service_role` en el frontend ni en el repo.

---

## 7. Problemas frecuentes

| Síntoma | Causa probable | Solución |
|---|---|---|
| “Cargando datos” por unos segundos | Primera apertura/migración de IndexedDB | Es normal la primera vez; el fix reintenta y muestra datos en segundos |
| “Cargando datos” infinito | Otra pestaña bloqueó la base o IndexedDB no abre | Cerrar otras pestañas de la app y recargar; el aviso de bloqueo permite reintentar |
| `Failed to fetch` al login | URL/anon key mal o Supabase caído | Revisar env y redeploy |
| El login dice credenciales inválidas | Email sin confirmar o contraseña | Confirmar email / recrear usuario |
| `/sw.js` 404 | Estaba ignorado por `.gitignore` | `git add public/sw.js` y redeploy |
| PWA con nombre viejo | Manifest/SW cacheados | Cerrar y reabrir; borrar datos del sitio; reinstalar |
| Datos no sincronizan | Sin sesión / RLS / cola pendiente | Iniciar sesión, “Sincronizar ahora”, revisar consola |
| El respaldo no restaura | Archivo de otra app/versión | Usar un respaldo generado por esta app |
| Build falla en Vercel | Node/Next o un error de tipos | `npm run build` local; fijar Node 22 |

---

## 8. Seguridad y backups

- RLS está en todas las tablas principales; no la desactives.
- La `anon key` es pública: no es un secreto. La `service_role` **sí** y nunca
  debe ir al cliente.
- Hacé un respaldo JSON antes de cada actualización importante.
- Si el repo es público, revisá que no haya datos de clientas ni claves.
- Recomendado: repo privado + Supabase con confirmación de email.
- Antes de invitar a una empleada, agregar roles/PIN (pendiente en el backlog).

---

## 9. Comandos útiles

```bash
npm run dev
npm run typecheck
npm run build
npm run start

git status
git add public/sw.js
git commit -m "fix: incluir service worker"
git push

vercel --prod
```

---

## 10. Orden recomendado

1. Corregir el bloqueante de “Cargando…”.
2. Probar en un navegador limpio.
3. Crear el proyecto Supabase y ejecutar `schema.sql`.
4. Configurar `.env.local` y probar login/sync local.
5. `npm run build` limpio.
6. Crear el repo GitHub privado y pushear.
7. Importar en Vercel, cargar env y deploy.
8. Actualizar Site URL en Supabase.
9. Instalar la PWA y restaurar el respaldo.
10. Probar RLS con una segunda cuenta.

Con eso queda online. Si querés, el siguiente paso lo puedo hacer yo: revisar
el bloqueante de carga, dejar el build limpio y recién ahí preparar el commit
de despliegue.

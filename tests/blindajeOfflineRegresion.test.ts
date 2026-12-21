import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  accesoOfflineVigente,
  decidirArranqueOffline,
  esRutaOfflineBloqueada,
  esRutaOfflinePermitida,
} from "../src/lib/offline.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const gate = leer("src/components/auth/AuthGate.tsx");
const accesoProvider = leer("src/components/auth/AccesoProvider.tsx");
const sessionGuard = leer("src/components/auth/SessionGuard.tsx");
const middleware = leer("src/middleware.ts");
const sw = leer("public/sw.js");
const pwa = leer("src/components/common/PwaRegistration.tsx");

/**
 * Blindaje anti-skeleton, recarga completa offline → online.
 *
 * Regresión de los huecos que dejaban la app en esqueleto o expulsaban una
 * sesión válida por un timeout transitorio:
 * - un timeout/red nunca es logout ni borra cache;
 * - al volver online se revalidan usuario y acceso;
 * - middleware acota la RPC de soporte y sólo abre offline la allowlist;
 * - el SW nuevo invalida caches viejos y RSC nunca recibe offline.html.
 */

test("recarga completa offline: sesión local + acceso cacheado habilitan sólo la allowlist", () => {
  const pathname = "/ventas/nueva";
  assert.equal(
    decidirArranqueOffline({
      haySesionLocal: true,
      hayAccesoCache: true,
      falloRed: true,
      pathname,
    }),
    "offline",
  );
  // Tras la recarga no hay memoria en JS: todo sale de la sesión guardada y
  // del cache; sin acceso o sin fallo de red no se abre el shell.
  assert.equal(
    decidirArranqueOffline({
      haySesionLocal: true,
      hayAccesoCache: false,
      falloRed: true,
      pathname,
    }),
    "login",
  );
  assert.equal(
    decidirArranqueOffline({
      haySesionLocal: true,
      hayAccesoCache: true,
      falloRed: false,
      pathname,
    }),
    "login",
  );
  // Sesión vencida o cache > 7 días tampoco abre el modo local.
  assert.equal(accesoOfflineVigente(new Date(0).toISOString()), false);
});

test("AuthGate sostiene el modo offline con cache y revalida al volver online", () => {
  // La recarga completa vuelve a validar el usuario; el timeout no se toma
  // como sesión inválida sino que habilita el fallback local si el cache vale.
  assert.match(gate, /usuarioSesionDedupe\(\s*getSupabaseUserConEstado/);
  assert.match(gate, /resultado\.estado === "red" \|\| resultado\.estado === "timeout"/);
  assert.match(gate, /getSupabaseSessionConTiempo\(2500\)/);
  assert.match(gate, /leerAccesoCache\(\)/);
  assert.match(gate, /cache\?\.userId === sesion\?\.user\?\.id/);
  assert.match(gate, /sesionOfflineVigente\(sesion\?\.expires_at\)/);
  assert.match(gate, /const decision = decidirArranqueOffline\(/);
  assert.match(gate, /setOffline\(true\)/);
  assert.match(gate, /Sin conexión · estás viendo datos locales/);

  // `online` → revalidar() vuelve a pedir el usuario; si vuelve bien se baja
  // el modo offline y se coordina el sync. El listener se limpia al desmontar.
  assert.match(
    gate,
    /const alVolverOnline = \(\) => \{\s*\n\s*if \(!cancelado\) void revalidar\(\);/,
  );
  assert.match(gate, /window\.addEventListener\("online", alVolverOnline\)/);
  assert.match(gate, /window\.removeEventListener\("online", alVolverOnline\)/);
  const revalidar = gate.slice(
    gate.indexOf("const revalidar = useCallback(async () => {"),
    gate.indexOf("useEffect(() => {", gate.indexOf("const revalidar = useCallback")),
  );
  assert.match(revalidar, /getSupabaseUserConEstado\(5000\)/);
  assert.match(revalidar, /setOffline\(false\)/);
  assert.match(revalidar, /setEstado\("adentro"\)/);
  assert.match(revalidar, /sincronizarUnaVez/);
});

test("SessionGuard no cierra sesión ni borra Bóveda por timeout/red; sólo si no hay sesión", () => {
  // Usa la misma verificación deduplicada de AuthGate (un getUser por ventana).
  assert.match(
    sessionGuard,
    /usuarioSesionDedupe\(\s*getSupabaseUserConEstado,\s*\{ timeoutMs: 5000 \}/,
  );
  assert.doesNotMatch(sessionGuard, /getSupabaseSessionConTiempo/);
  assert.match(
    sessionGuard,
    /verificacion\.estado === "red" \|\|\s*\n\s*verificacion\.estado === "timeout"/,
  );
  assert.match(sessionGuard, /if \(cancelado \|\| !verificacion\) return;/);

  // El early-return por red/timeout está ANTES de cualquier limpieza/logout.
  const corteRed = sessionGuard.indexOf('verificacion.estado === "red"');
  const limpiarBoveda = sessionGuard.indexOf("limpiarSesionBoveda()", corteRed);
  assert.ok(corteRed >= 0 && limpiarBoveda > corteRed);
  assert.match(
    sessionGuard.slice(corteRed, limpiarBoveda),
    /\{\s*\n\s*return;\s*\n\s*\}\s*\n\s*\n\s*const uid/,
    "el camino de red/timeout debe salir sin tocar la Bóveda ni redirigir",
  );

  // Sólo sin uid (sesión realmente ausente) limpia y va al login.
  assert.match(sessionGuard, /if \(!uid\) \{[\s\S]{0,260}limpiarSesionBoveda\(\)/);
  assert.match(sessionGuard, /irAlLogin\(\)/);
});

test("AccesoProvider revalida rol/negocio al recuperar conectividad", () => {
  const inicio = accesoProvider.indexOf('window.addEventListener("online"');
  assert.ok(inicio >= 0, "falta listener online en AccesoProvider");
  const bloque = accesoProvider.slice(Math.max(0, inicio - 500), inicio + 300);
  assert.match(bloque, /const alVolverOnline = \(\) => \{\s*\n\s*void refrescar\(\);/);
  assert.match(accesoProvider, /window\.addEventListener\("online", alVolverOnline\)/);
  assert.match(accesoProvider, /window\.removeEventListener\("online", alVolverOnline\)/);
  // El effect depende de refrescar (que arma watchdog y actualiza el cache).
  assert.match(accesoProvider, /\}, \[refrescar\]\);/);
});

test("allowlist offline: operación local sí; gastos, balance, admin y APIs no", () => {
  for (const ruta of ["/", "/ventas", "/ventas/nueva", "/clientes/abc", "/cuenta"]) {
    assert.equal(esRutaOfflinePermitida(ruta), true, ruta);
  }
  for (const ruta of [
    "/admin",
    "/admin/reportes",
    "/superadmin",
    "/mi-pagina",
    "/gastos",
    "/balance",
    "/caja",
    "/suscripcion",
    "/api/gadu/entitlement-turnos",
  ]) {
    assert.equal(esRutaOfflinePermitida(ruta), false, ruta);
    assert.equal(esRutaOfflineBloqueada(ruta), true, ruta);
  }
});

test("middleware: RSC acotado y allowlist sólo con cookie vigente; rutas sensibles a login", () => {
  // La RPC de soporte corre antes del atajo RSC: sin tope podía colgar todo.
  assert.match(middleware, /TIMEOUT_SESION_SOPORTE_MS = 1_500/);
  assert.match(
    middleware,
    /const \{ data, error \} = await conTimeout\(\s*\n?\s*supabase\.rpc\("validar_sesion_soporte"\),\s*\n?\s*TIMEOUT_SESION_SOPORTE_MS,/,
  );
  assert.match(middleware, /TIMEOUT_VALIDACION_SESION_MS = 4_000/);
  assert.match(middleware, /supabase\.auth\.getUser\(\)/);
  assert.match(middleware, /Promise\.race\(/);

  // El atajo RSC/prefetch exige cookie vigente; con sesión vencida se valida.
  assert.match(
    middleware,
    /if \(esPrefetch \|\| esRsc \|\| !esDocumento\) \{[\s\S]{0,220}const cookieVigente[\s\S]{0,80}if \(cookieVigente\) \{\s*\n\s*return NextResponse\.next\(\);/,
  );
  // Con fallo de red sólo se abre la allowlist y con cookie aún vigente.
  assert.match(
    middleware,
    /if \(cookieVigente && esRutaOfflinePermitida\(pathname\)\) \{\s*\n\s*return respuesta;/,
  );
  // Para el resto (sensibles/API) sin validación no hay shell: login o 503.
  assert.match(middleware, /return NextResponse\.redirect\(\s*\n?\s*new URL\(rutaDeIngreso\(pathname, search\), request\.url\),/);
});

test("SW cc-v16 invalida caches viejos y los RSC no caen en offline.html", () => {
  assert.match(sw, /const VERSION = "cc-v16"/);
  assert.match(sw, /const SHELL_CACHE = `credi-shell-\$\{VERSION\}`/);
  assert.match(sw, /const RUNTIME_CACHE = `credi-runtime-\$\{VERSION\}`/);
  // `activate`: borra todo cache que no sea de esta versión.
  assert.match(
    sw,
    /keys\s*\.filter\(\(key\) => key !== SHELL_CACHE && key !== RUNTIME_CACHE\)[\s\S]{0,120}caches\.delete\(key\)/,
  );
  // RSC: red con timeout, sin cache y sin fallback a offline.html.
  const desde = sw.indexOf("if (isRsc)");
  const hasta = sw.indexOf("if (isNavigation)", desde);
  assert.ok(desde >= 0 && hasta > desde);
  assert.match(sw.slice(desde, hasta), /networkFirst\(request, null, false\)/);
  assert.doesNotMatch(
    sw.slice(desde, hasta),
    /networkFirst\(request, "\/offline\.html"/,
  );
  assert.match(sw, /TIMEOUT_RED_MS = 8000/);

  // El SW nuevo queda esperando y el cartel “Actualizar” lo activa (skipWaiting)
  // → controllerchange → recarga. No hay activación silenciosa que rompa clic.
  assert.match(pwa, /Hay una versión nueva/);
  assert.match(pwa, /postMessage\(\{ type: "SKIP_WAITING" \}\)/);
  assert.match(sw, /event\.data\.type === "SKIP_WAITING"/);
  assert.doesNotMatch(sw, /await self\.skipWaiting\(\);/);
});

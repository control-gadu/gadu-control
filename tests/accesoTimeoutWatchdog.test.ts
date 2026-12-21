import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const accesoNube = leer("src/lib/accesoNube.ts");
const accesoProvider = leer("src/components/auth/AccesoProvider.tsx");
const rutaPorRol = leer("src/components/auth/RutaPorRol.tsx");
const reservas = leer("src/hooks/useReservasEncargo.ts");
const ventaNueva = leer("src/app/ventas/nueva/page.tsx");
const useData = leer("src/hooks/useData.ts");

/**
 * P0/P1 acceso colgado: una red móvil lenta no puede dejar la app en esqueleto
 * para siempre. La sesión y las consultas de rol/membresía tienen tope y
 * aborto; el watchdog del provider libera `cargando` con error + reintento.
 */

test("la lectura de sesión distingue timeout de una sesión inexistente", () => {
  assert.match(accesoNube, /TIEMPO_MAXIMO_SESION_ACCESO_MS = 6_000/);
  assert.match(accesoNube, /leerSesionParaAcceso\(\)/);
  assert.match(accesoNube, /agotado: true/);
  assert.match(
    accesoNube,
    /if \(lectura\.agotado\) throw new Error\(MENSAJE_TIMEOUT_ACCESO\)/,
  );

  const inicio = accesoNube.indexOf("const lectura = await leerSesionParaAcceso();");
  const fin = accesoNube.indexOf("if (!usuarioId)", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const tramo = accesoNube.slice(inicio, fin);

  // El catch devuelve cache o error: nunca `sin-sesion` (no se borra el cache).
  assert.match(tramo, /const cache = await leerAccesoCache\(\)/);
  assert.match(tramo, /estado: cache \? "listo" : "error"/);
  assert.match(tramo, /acceso: cache/);
  assert.doesNotMatch(tramo, /estado: "sin-sesion"/);
});

test("leerMembresia y leerRolCuenta usan timeout con AbortSignal", () => {
  const inicioRol = accesoNube.indexOf("export async function leerRolCuenta");
  const finRol = accesoNube.indexOf("async function leerMembresia(", inicioRol);
  assert.ok(inicioRol >= 0 && finRol > inicioRol);
  const rol = accesoNube.slice(inicioRol, finRol);
  assert.match(rol, /conTimeoutYAborto\(/);
  assert.match(rol, /\.abortSignal\(signal\)/);
  assert.match(rol, /MENSAJE_TIMEOUT_ACCESO/);
  assert.match(rol, /throw error;/);

  const inicioMem = accesoNube.indexOf("async function leerMembresia(");
  const finMem = accesoNube.indexOf("interface NegocioPropio", inicioMem);
  assert.ok(inicioMem >= 0 && finMem > inicioMem);
  const mem = accesoNube.slice(inicioMem, finMem);
  assert.match(mem, /abortSignal\(signal\)/);
  assert.match(mem, /conTimeoutYAborto\(/);
  assert.match(mem, /TIEMPO_MAXIMO_CONSULTA_ACCESO_MS = |TIEMPO_MAXIMO_CONSULTA_ACCESO_MS/);
  assert.match(mem, /const inicioConsulta = Date\.now\(\)/);
  assert.match(mem, /const restante =/);
  assert.match(mem, /if \(restante <= 0\) throw new Error\(MENSAJE_TIMEOUT_ACCESO\)/);
  assert.match(mem, /restante,\s*\n\s*MENSAJE_TIMEOUT_ACCESO/);

  assert.match(accesoNube, /TIEMPO_MAXIMO_CONSULTA_ACCESO_MS = 7_000/);
});

test("un timeout de membresía cae al cache existente, no a limpiar el cache", () => {
  const inicio = accesoNube.indexOf("export async function consultarAccesoNube");
  const fin = accesoNube.indexOf("export async function sincronizarAcceso", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const cuerpo = accesoNube.slice(inicio, fin);

  // El catch de la consulta de membresía conserva el último acceso bueno.
  const catchMembresia = cuerpo.lastIndexOf("  } catch (error) {");
  assert.ok(catchMembresia >= 0);
  const tramo = cuerpo.slice(catchMembresia, catchMembresia + 900);
  assert.match(tramo, /const cache = await leerAccesoCache\(\)/);
  assert.match(tramo, /if \(cache\)/);
  assert.match(tramo, /return \{ estado: "listo", acceso: cache \}/);
  assert.doesNotMatch(tramo, /limpiarAccesoCache/);
});

test("sincronizarAcceso no bloquea el retorno esperando guardarAccesoCache", () => {
  assert.doesNotMatch(accesoNube, /await guardarAccesoCache\(/);
  assert.match(
    accesoNube,
    /void guardarAccesoCache\(resultado\.acceso\)\.catch\(\(\) => undefined\)/,
  );
  // Las limpiezas confirmadas (sin sesión / sin negocio) sí se conservan.
  assert.match(accesoNube, /await limpiarAccesoCache\(\)/);
});

test("AccesoProvider libera cargando al pintar con cache válida", () => {
  const inicio = accesoProvider.indexOf("const cache = await leerAccesoCache();");
  assert.ok(inicio >= 0);
  const tramo = accesoProvider.slice(inicio, inicio + 800);
  assert.match(tramo, /setAccesoActual\(cache\)/);
  assert.match(tramo, /setEstado\("listo"\)/);
  assert.match(tramo, /setCargando\(false\)/);
});

test("AccesoProvider tiene watchdog de ~9 s con error recuperable y reintento", () => {
  assert.match(accesoProvider, /TIEMPO_MAXIMO_WATCHDOG_ACCESO_MS = 9_000/);
  assert.match(accesoProvider, /const programarWatchdogAcceso = React\.useCallback/);
  assert.match(accesoProvider, /watchdogAccesoRef\.current = setTimeout\(/);
  assert.match(
    accesoProvider,
    /const hayAcceso = getAccesoActual\(\) !== null;/,
  );
  assert.match(accesoProvider, /if \(!hayAcceso\) return "error";/);
  assert.match(
    accesoProvider,
    /return actual === "cargando" \? "listo" : actual;/,
  );
  assert.match(
    accesoProvider,
    /setError\(\(actual\) => actual \?\? MENSAJE_WATCHDOG_ACCESO\)/,
  );
  assert.match(accesoProvider, /TIEMPO_MAXIMO_WATCHDOG_ACCESO_MS\);/);

  // Se arma en el arranque y en cada reintento (`refrescar`).
  const armados = accesoProvider.match(/programarWatchdogAcceso\(\);/g) ?? [];
  assert.ok(armados.length >= 2, "watchdog debe armarse en arranque y reintento");
  assert.match(accesoProvider, /const refrescar = React\.useCallback\(async \(\) => \{[\s\S]{0,300}programarWatchdogAcceso\(\);/);

  // Al resolver o desmontar se cancela para no mostrar un error falso.
  assert.match(accesoProvider, /const cancelarWatchdogAcceso = React\.useCallback/);
  assert.match(accesoProvider, /clearTimeout\(watchdogAccesoRef\.current\)/);
  assert.match(accesoProvider, /cancelarWatchdogAcceso\(\);\s*\n\s*desuscribir\(\)/);
  assert.match(accesoProvider, /const aplicarResultado = React\.useCallback\([\s\S]{0,300}cancelarWatchdogAcceso\(\)/);

  // El error tiene salida concreta: RutaPorRol muestra "Reintentar" y refresca.
  assert.match(rutaPorRol, /No pudimos verificar tu acceso/);
  assert.match(rutaPorRol, /onClick=\{\(\) => void refrescar\(\)\}/);
});

test("el watchdog se arma ANTES de leerAccesoCache (cubre un cuelgue de Dexie)", () => {
  // El call-site del arranque debe quedar antes del primer await del effect.
  const inicio = accesoProvider.indexOf(
    "programarWatchdogAcceso();\n\n    const desuscribir = subscribeAcceso(",
  );
  assert.ok(inicio >= 0, "el watchdog debe armarse al inicio del effect");
  const leeCache = accesoProvider.indexOf(
    "const cache = await leerAccesoCache();",
    inicio,
  );
  assert.ok(leeCache > inicio, "leerAccesoCache debe quedar después del watchdog");
  const inicioEffect = accesoProvider.lastIndexOf(
    "React.useEffect(() => {",
    inicio,
  );
  assert.ok(inicioEffect >= 0, "el arranque del watchdog debe estar dentro del effect");

  // Ya no se arma recién al llegar a la consulta de Supabase.
  const antesDeLeer = accesoProvider.slice(inicioEffect, leeCache);
  assert.equal(
    (antesDeLeer.match(/programarWatchdogAcceso\(\);/g) ?? []).length,
    1,
  );
});

test("leerAccesoCache está acotada a ~1,5 s y cubre lectura y borrado", () => {
  assert.match(accesoNube, /const TIEMPO_MAXIMO_CACHE_ACCESO_MS = 1_500;/);
  const inicio = accesoNube.indexOf("export async function leerAccesoCache");
  const fin = accesoNube.indexOf("async function guardarAccesoCache", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const cache = accesoNube.slice(inicio, fin);

  assert.match(cache, /return await conTimeout\(/);
  assert.match(cache, /TIEMPO_MAXIMO_CACHE_ACCESO_MS/);
  assert.match(cache, /db\.settings\.get\(ACCESO_SETTINGS_KEY\)/);
  assert.match(cache, /db\.settings\.delete\(ACCESO_SETTINGS_KEY\)/);
  // La lectura (y el borrado de cache vencida si hace falta) corren dentro
  // del mismo promise acotado por conTimeout.
  assert.match(
    cache,
    /conTimeout\([\s\S]*db\.settings\.get\(ACCESO_SETTINGS_KEY\)[\s\S]*db\.settings\.delete\(ACCESO_SETTINGS_KEY\)[\s\S]*TIEMPO_MAXIMO_CACHE_ACCESO_MS/,
  );
  // Al vencer, el catch existente devuelve null y no deja el arranque colgado.
  assert.match(cache, /\} catch \{\s*return null;\s*\}/);
});

test("useRadarDelDia incluye acceso.cargando en isLoading (sin $0 mientras carga el rol)", () => {
  const inicio = useData.indexOf("export function useRadarDelDia");
  const fin = useData.indexOf("export function useClientes", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const radar = useData.slice(inicio, fin);

  assert.match(
    radar,
    /const \{ acceso, soloPropios, cargando: cargandoAcceso \} = useAcceso\(\);/,
  );
  assert.match(radar, /isLoading: isLoading \|\| cargandoAcceso,/);
  // El cálculo sigue devolviendo radar vacío con acceso nulo, pero ahora la
  // pantalla queda en loading hasta que el rol se resuelva.
  assert.match(radar, /if \(!acceso \|\| acceso\.rol === "superadmin"\)/);
  assert.equal(
    (radar.match(/isLoading: isLoading \|\| cargandoAcceso,/g) ?? []).length,
    1,
  );

  // Mismo criterio en las dos listas que mostraban “vacías” durante la carga.
  assert.equal(
    (useData.match(/isLoading: isLoading \|\| cargandoAcceso,/g) ?? []).length,
    3,
  );
  assert.equal(
    (useData.match(/cargando: cargandoAcceso/g) ?? []).length,
    3,
  );
});

test("useReservasEncargo consulta con timeout para no quedar cargando siempre", () => {
  assert.doesNotMatch(reservas, /from "dexie-react-hooks"/);
  assert.match(reservas, /useDexieLiveQueryWithTimeout\(/);
  assert.match(reservas, /timeoutMs: 4_000, maxRetries: 0/);
  assert.match(reservas, /const reservasCrudas = consultaReservas\.data/);
  assert.match(reservas, /const cargando = consultaReservas\.isLoading/);
});

test("ventas/nueva no bloquea la revisión esperando cargandoReservas", () => {
  assert.doesNotMatch(ventaNueva, /cargandoReservas/);
  assert.match(
    ventaNueva,
    /\(dependenciasPrecarga\.clientes && cargandoClientes\) \|\|\s*\n\s*\(dependenciasPrecarga\.productos && cargandoProductos\)\s*\n\s*\)\s*\{\s*\n\s*return;/,
  );
  // Las reservas se aplican en vivo porque alimentan la memo de la revisión.
  assert.match(ventaNueva, /reservas: reservasEncargo/);
  assert.match(ventaNueva, /const revisionPrecarga = useMemo\(/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Contrato de M3 (cache de la landing) y M2 (borrado local de la cuenta).
 *
 * Son tests de fuente: no importan Next, Dexie ni React. Protegen las cuatro
 * decisiones acordadas para que una edición futura no las revierta sin querer.
 */

const raiz = new URL("../", import.meta.url);
const leer = (ruta: string) => readFileSync(new URL(ruta, raiz), "utf8");

test("M3: /inicio sigue dinámica y lee planes/videos por el cache server-side", () => {
  const pagina = leer("src/app/inicio/page.tsx");
  const cache = leer("src/lib/landingCache.ts");

  assert.match(pagina, /export const dynamic = "force-dynamic"/);
  assert.match(pagina, /cargarPlanesLanding\(\)/);
  assert.match(pagina, /cargarVideosLanding\(\)/);
  assert.match(cache, /unstable_cache/);
  assert.match(cache, /PLANES_LANDING_REVALIDATE_SECONDS/);
  assert.match(cache, /VIDEOS_LANDING_REVALIDATE_SECONDS/);
  // Decisión: sin revalidateTag adicional en esta tanda.
  assert.doesNotMatch(pagina + cache, /revalidateTag\s*\(/);
});

test("M3: planes_publicos queda stable en SQL y migración", () => {
  const normalizar = (sql: string) =>
    sql.toLowerCase().replace(/\s+/g, " ");

  for (const ruta of [
    "supabase/sql/fase91-planes-usd-base.sql",
    "supabase/migrations/20270136000000_planes_usd_base.sql",
  ]) {
    const plano = normalizar(leer(ruta));
    assert.match(plano, /language sql stable security definer/, ruta);
    assert.match(plano, /precio_base_usd numeric/, ruta);
  }
});

test("M2: el borrado local es sólo de la cuenta actual y no toca el motor", () => {
  const limpieza = leer("src/lib/limpiezaLocal.ts");

  assert.match(limpieza, /db\.sync_queue/);
  assert.match(limpieza, /contarPendientesDeCola/);
  assert.match(limpieza, /getDbNameForUser/);
  assert.match(limpieza, /db\.delete\(\)/);
  // La zona protegida del motor de sync no se importa ni se modifica.
  assert.doesNotMatch(limpieza, /syncEngine/);
});

test("M2: la acción de /cuenta valida pendientes antes de borrar y salir", () => {
  const salida = leer("src/lib/sesionSalida.ts");
  const cuenta = leer("src/app/cuenta/page.tsx");

  assert.match(salida, /cerrarSesionYBorrarDatosLocales/);
  assert.match(salida, /prepararBorradoLocal\(\)/);
  assert.match(salida, /saltarCacheAcceso: true/);
  assert.match(cuenta, /Cerrar sesión y borrar datos locales/);
  assert.match(cuenta, /Sólo se borra esta cuenta en este dispositivo/);
  assert.match(cuenta, /resultado\.motivo === "pendientes"/);
});

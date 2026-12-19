import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { esApiMaquina, esRutaPublica } from "../src/lib/authRoutes.ts";

/**
 * PUENTE-1 — rate limit dedicado para los endpoints máquina (Turnos/Cron).
 *
 * El limitador global de /api (60/min por IP) también contaba a
 * `/api/gadu/entitlement-turnos` y podía devolver 429 a llamadas legítimas de
 * GADU Turnos. Ahora esos dos endpoints exactos usan un bucket propio de
 * 600/min; el resto de /api mantiene el límite global.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const middleware = leer("src/middleware.ts");

test("esApiMaquina acepta sólo las dos rutas máquina exactas", () => {
  for (const ruta of [
    "/api/gadu/entitlement-turnos",
    "/api/gadu/entitlement-turnos/",
    "/api/gadu/entitlement-turnos?x=1",
    "/api/cron/mantenimiento",
    "/api/cron/mantenimiento/",
  ]) {
    assert.equal(esApiMaquina(ruta), true, `esperaba máquina: ${ruta}`);
  }

  for (const ruta of [
    "/api/gadu/entitlement-turnos/extra",
    "/api/gadu/otro",
    "/api/cron",
    "/api/cron/otro",
    "/api/cron/mantenimiento/extra",
    "/api/admin/eventos",
    "/api/superadmin/demo",
    "/login",
    "/",
  ]) {
    assert.equal(esApiMaquina(ruta), false, `no debe ser máquina: ${ruta}`);
  }
});

test("las rutas máquina siguen siendo públicas para el middleware", () => {
  // El cambio de bucket no toca la autorización: el route sigue siendo el dueño.
  assert.equal(esRutaPublica("/api/gadu/entitlement-turnos"), true);
  assert.equal(esRutaPublica("/api/cron/mantenimiento"), true);
});

test("el middleware tiene bucket máquina de 600/min y mantiene el global de 60/min", () => {
  assert.match(
    middleware,
    /import\s*\{[\s\S]*?\besApiMaquina\b[\s\S]*?\}\s*from\s*"@\/lib\/authRoutes"/,
  );
  assert.match(
    middleware,
    /const limitadorApi = crearLimitador\(\{\s*limite: 60,\s*ventanaMs: 60 \* 1000,?\s*\}\)/,
  );
  assert.match(
    middleware,
    /const limitadorMaquina = crearLimitador\(\{\s*limite: 600,\s*ventanaMs: 60 \* 1000,?\s*\}\)/,
  );

  const inicio = middleware.indexOf("function limitarPeticion");
  const fin = middleware.indexOf("interface ConfigSupabase", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no encontré limitarPeticion");
  const bloque = middleware.slice(inicio, fin);

  assert.match(bloque, /const esMaquina = esApi && esApiMaquina\(pathname\);/);
  assert.match(
    bloque,
    /const alcance = esAuth \? "auth" : esMaquina \? "maquina" : "api";/,
  );
  assert.match(bloque, /limitadorMaquina/);
  // El limitador se aplica antes del atajo de rutas públicas.
  assert.ok(
    middleware.indexOf("limitarPeticion(request)") <
      middleware.indexOf("if (esRutaPublica(pathname))"),
    "el límite debe correr antes de esRutaPublica",
  );
});

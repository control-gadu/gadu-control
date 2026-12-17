import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { esRutaPublica } from "../src/lib/authRoutes.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P0.1: las APIs que no usan cookie de sesión no deben rebotar al login.
 * El route sigue siendo el dueño de su autorización.
 */

test("el endpoint del puente es público para el middleware, no para cualquiera", () => {
  assert.equal(esRutaPublica("/api/gadu/entitlement-turnos"), true);
  assert.equal(esRutaPublica("/api/gadu/otro-endpoint"), false);
  assert.equal(esRutaPublica("/api/superadmin/demo"), false);

  const route = leer("src/app/api/gadu/entitlement-turnos/route.ts");
  assert.match(route, /secretoConfigurado/);
  assert.match(route, /verificarSecreto/);
  assert.match(route, /firmaValida/);
});

test("la API pública de eventos queda fuera del login sin abrir el resto del catálogo", () => {
  assert.equal(esRutaPublica("/api/catalogo/eventos/couture-boutique"), true);
  assert.equal(esRutaPublica("/api/catalogo/eventos"), false);
  assert.equal(esRutaPublica("/api/catalogo/otro"), false);

  const route = leer("src/app/api/catalogo/eventos/[slug]/route.ts");
  assert.match(route, /export async function GET/);
  assert.match(route, /catalogo_eventos_activos/);
});

test("el cron diario es público sólo en su ruta exacta y autoriza con CRON_SECRET", () => {
  assert.equal(esRutaPublica("/api/cron/mantenimiento"), true);
  assert.equal(esRutaPublica("/api/cron"), false);
  assert.equal(esRutaPublica("/api/cron/otro"), false);
  assert.equal(esRutaPublica("/api/cron/mantenimiento/otro"), false);
  assert.equal(esRutaPublica("/api/cron/mantenimiento/"), true);

  const route = leer("src/app/api/cron/mantenimiento/route.ts");
  assert.match(route, /export async function GET/);
  assert.match(route, /process\.env\.CRON_SECRET/);
  assert.match(route, /autorizacionCronValida/);
  assert.match(route, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
});

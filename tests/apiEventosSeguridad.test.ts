import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * H-03 — la API de eventos valida productos con service_role.
 * La vista productos_equipo usa auth.uid() y no sirve para service_role.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const apiEventos = leer("src/lib/apiEventos.ts");
const apiAdmin = leer("src/app/api/admin/eventos/route.ts");

test("productosPertenecenAlNegocio no usa la vista de usuario", () => {
  assert.doesNotMatch(apiEventos, /\.from\("productos_equipo"\)/);
  assert.match(
    apiEventos,
    /\.from\("productos"\)\s*\.select\("id"\)\s*\.eq\("negocio_id"/,
  );
});

test("la API de eventos sigue siendo service-role y valida membersía", () => {
  assert.match(apiAdmin, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(apiAdmin, /validarPermisos/);
  assert.match(apiAdmin, /productosPertenecenAlNegocio/);
});

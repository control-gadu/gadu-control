import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.11-D2: suscripción y landing deben llevar el negocio activo a la RPC,
 * pero omitir el parámetro cuando no hay negocio (superadmin / sin sesión).
 */

test("la migración elimina las firmas viejas y agrega p_negocio_id", () => {
  const sql = leer(
    "supabase/migrations/20270141650000_suscripcion_landing_contexto.sql",
  );

  assert.match(sql, /drop function if exists public\.mi_suscripcion\(\)/);
  assert.match(sql, /drop function if exists public\.mi_landing_propia\(\)/);
  assert.match(sql, /drop function if exists public\.guardar_mi_landing\(jsonb\)/);
  assert.match(sql, /mi_suscripcion\(p_negocio_id uuid default null\)/);
  assert.match(sql, /mi_landing_propia\(p_negocio_id uuid default null\)/);
  assert.match(
    sql,
    /guardar_mi_landing\(p_config jsonb, p_negocio_id uuid default null\)/,
  );
  assert.match(sql, /public\.f4_negocio_del_usuario\(p_negocio_id\)/);
  assert.equal(
    sql,
    leer("supabase/sql/fase130-suscripcion-landing-contexto.sql"),
  );
});

test("los helpers TS pasan p_negocio_id sólo cuando hay negocio activo", () => {
  const suscripcion = leer("src/lib/suscripcionNube.ts");
  const landing = leer("src/lib/landingNube.ts");

  assert.match(suscripcion, /getAccesoActual\(\)\?\.negocioId/);
  assert.match(suscripcion, /p_negocio_id: negocioId/);
  assert.match(suscripcion, /await cliente\.rpc\("mi_suscripcion"\)/);

  assert.match(landing, /getAccesoActual\(\)\?\.negocioId/);
  assert.match(landing, /p_negocio_id: negocioId/);
  assert.match(landing, /await cliente\.rpc\("mi_landing_propia"\)/);
  assert.match(landing, /await cliente\.rpc\("guardar_mi_landing", \{ p_config: pConfig \}\)/);
  assert.doesNotMatch(landing + suscripcion, /p_negocio_id: null/);
});

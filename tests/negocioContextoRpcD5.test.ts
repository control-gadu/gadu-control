import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.11-D5: el entitlement de Turnos debe viajar con el negocio activo y
 * conservar el fallback cuando no hay negocio.
 */

test("la migración elimina la firma vieja y agrega p_negocio_id", () => {
  const sql = leer("supabase/migrations/20270141680000_entitlement_contexto.sql");

  assert.match(sql, /drop function if exists public\.mi_entitlement_turnos\(\)/);
  assert.match(
    sql,
    /mi_entitlement_turnos\(p_negocio_id uuid default null\)/,
  );
  assert.match(sql, /public\.f4_negocio_del_usuario\(p_negocio_id\)/);
  assert.equal(
    sql,
    leer("supabase/sql/fase133-entitlement-contexto.sql"),
  );
});

test("el cliente manda p_negocio_id sólo cuando existe", () => {
  const ts = leer("src/lib/entitlementTurnosNube.ts");

  assert.match(ts, /getAccesoActual\(\)\?\.negocioId/);
  assert.match(ts, /p_negocio_id: negocioId/);
  assert.match(ts, /await cliente\.rpc\("mi_entitlement_turnos"\)/);
  assert.doesNotMatch(ts, /p_negocio_id: null/);
});

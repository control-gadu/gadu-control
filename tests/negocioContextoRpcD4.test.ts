import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.11-D4: las RPC de comisiones deben resolver el negocio activo y
 * conservar el fallback histórico cuando no se informa.
 */

test("la migración reemplaza las firmas y valida negocio_contexto", () => {
  const sql = leer("supabase/migrations/20270141670000_comisiones_contexto.sql");

  assert.match(sql, /drop function if exists public\.calcular_rendimiento_revendedora\(uuid\)/);
  assert.match(sql, /drop function if exists public\.rendimiento_revendedoras\(\)/);
  assert.match(
    sql,
    /drop function if exists public\.registrar_liquidacion_revendedora\(uuid, numeric, text\)/,
  );
  assert.match(sql, /drop function if exists public\.mis_liquidaciones_revendedora\(\)/);
  assert.match(
    sql,
    /drop function if exists public\.actualizar_comision_revendedora\(uuid, numeric\)/,
  );
  assert.match(sql, /drop function if exists public\.comisiones_equipo\(\)/);
  assert.match(sql, /p_negocio_id uuid default null/);
  assert.match(sql, /public\.negocio_contexto\(p_negocio_id\)/);
  assert.match(sql, /public\.es_superadmin_aal2\(\)/);
  assert.match(sql, /devuelto_total/);
  assert.equal(
    sql,
    leer("supabase/sql/fase132-comisiones-contexto.sql"),
  );
});

test("rendimientoNube envía el negocio activo sólo si existe", () => {
  const ts = leer("src/lib/rendimientoNube.ts");

  assert.match(ts, /getAccesoActual\(\)\?\.negocioId/);
  assert.match(ts, /function argsConNegocio/);
  assert.match(ts, /argsConNegocio\(\{ p_revendedora_id: revendedoraId \}\)/);
  assert.match(ts, /p_negocio_id: negocioId/);
  assert.doesNotMatch(ts, /p_negocio_id: null/);
});

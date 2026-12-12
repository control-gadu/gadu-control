import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.5: la revendedora comisiona sobre el neto de la venta, no sobre el total
 * original cuando hubo una devolución total o parcial.
 */

test("la comisión usa total menos devuelto_total y conserva la atribución", () => {
  const sql = leer("supabase/migrations/20270141620000_comisiones_netas.sql");

  assert.match(sql, /coalesce\(v\.total, 0\) - coalesce\(v\.devuelto_total, 0\)/);
  assert.match(sql, /greatest\(0, coalesce\(v\.total/);
  assert.match(sql, /v\.creado_por = p_revendedora_id/);
  assert.match(sql, /v\.origen_ref = p_revendedora_id/);
  assert.match(sql, /public\.es_superadmin_aal2\(\)/);
});

test("la migración y su espejo son idénticos", () => {
  assert.equal(
    leer("supabase/migrations/20270141620000_comisiones_netas.sql"),
    leer("supabase/sql/fase127-comisiones-netas.sql"),
  );
});

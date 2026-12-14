import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("F-05: trigger financiero existe para pagos, ventas y cuotas", () => {
  const sql = leer("supabase/migrations/20270141880000_finanzas_update_no_admin.sql");

  assert.match(sql, /create or replace function public\.proteger_cambios_financieros/);
  assert.match(sql, /tg_table_name = 'pagos'/);
  assert.match(sql, /tg_table_name = 'ventas'/);
  assert.match(sql, /tg_table_name = 'cuotas'/);
  assert.match(sql, /before update on public\.pagos/);
  assert.match(sql, /before update on public\.ventas/);
  assert.match(sql, /before update on public\.cuotas/);
  assert.match(sql, /new\.monto is distinct from old\.monto/);
  assert.match(sql, /new\.total is distinct from old\.total/);
  assert.match(sql, /new\.estado = 'completada'|old\.estado = 'activa'/);
  assert.match(sql, /current_query\(\)/);
  assert.match(sql, /pg_trigger_depth\(\) > 1/);
});

test("F-05: la app deja que el trigger del pago recalcule la cuota", () => {
  const useData = leer("src/hooks/useData.ts");
  assert.match(useData, /La cuota no se encola/);
  assert.match(useData, /Igual que al registrar/);
});

test("F-05: existe test SQL local para empleada/revendedora/dueña", () => {
  const sql = leer("supabase/tests/local/638_finanzas_update_no_admin.sql");
  assert.match(sql, /empleada|Empleada/i);
  assert.match(sql, /revendedora|Revendedora/i);
  assert.match(sql, /dueña|dueña/i);
  assert.match(sql, /insufficient_privilege/);
  assert.match(sql, /rollback;/i);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { mensajeErrorPro } from "../src/lib/proCupos.ts";

/**
 * Tramo C — transiciones de plan y entitlement.
 *
 * Se protege el contrato SQL y el mensaje de error de UI. La prueba semántica
 * con datos vive en `supabase/tests/local/623_plan_transiciones_entitlement.sql`.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase142-plan-transiciones-entitlement.sql");
const migracion = leer(
  "supabase/migrations/20270141770000_plan_transiciones_entitlement.sql",
);

test("contratar_plan_pro bloquea Premium → Pro", () => {
  assert.match(sql, /if coalesce\(v_plan_actual, 'freemium'\) = 'premium' then/);
  assert.match(sql, /'motivo', 'no_downgrade'/);
  assert.match(sql, /contratar_plan_pro_base/);
});

test("admin_marcar_plan pausa excedentes también al bajar a Pro", () => {
  assert.match(
    sql,
    /perform public\.marcar_excedentes_productos\(\s*p_negocio_id, v_limite_destino\s*\)/,
  );
  assert.match(sql, /v_codigo <> 'founder'/);
});

test("el entitlement pago usa fecha_vencimiento como corte real", () => {
  assert.match(
    sql,
    /v_valid_until := coalesce\(v_fecha_vencimiento, v_fecha_visible\)/,
  );
  assert.match(sql, /Fase 142: el beneficio dura hasta el corte real/);
  assert.match(sql, /mi_entitlement_turnos\(uuid\)/);
  assert.match(sql, /_entitlement_turnos_de\(uuid, uuid\)/);
});

test("la migración es espejo del SQL", () => {
  assert.equal(migracion, sql);
});

test("la UI traduce no_downgrade", () => {
  assert.match(mensajeErrorPro("no_downgrade"), /Premium/);
  assert.match(mensajeErrorPro("no_downgrade"), /Pro/);
});

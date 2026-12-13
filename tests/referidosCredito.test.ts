import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Fase 147 — bloques de 10 y crédito Pro.
 * La semántica con datos vive en supabase/tests/local/628_referidos_credito.sql.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase147-referidos-credito.sql");
const migracion = leer(
  "supabase/migrations/20270141820000_referidos_credito.sql",
);
const helper = leer("src/lib/referidoNegocioNube.ts");
const tarjeta = leer("src/components/cuenta/tarjeta-referidos.tsx");

test("migración y espejo SQL", () => {
  assert.equal(migracion, sql);
});

test("un beneficio único por bloque de 10", () => {
  assert.match(sql, /create table if not exists public\.referidos_beneficios/);
  assert.match(sql, /unique \(referente_negocio_id, bloque\)/);
  assert.match(sql, /floor\(v_total \/ 10\.0\)/);
  assert.match(sql, /pro_credito_desde/);
  assert.match(sql, /pro_credito_hasta/);
  assert.match(sql, /pro_credito_beneficio_id/);
});

test("el crédito no toca cupos, precios ni pagos", () => {
  assert.doesNotMatch(sql, /(insert\s+into|update)\s+public\.pro_cupos/i);
  assert.doesNotMatch(sql, /(insert\s+into|update)\s+public\.suscripcion_pagos/i);
  assert.match(sql, /no_aplicable/);
});

test("el overlay se aplica a plan, panel, landing y Turnos", () => {
  assert.match(sql, /f4_aplicar_credito_json/);
  assert.match(sql, /f4_aplicar_credito_entitlement/);
  assert.match(sql, /v_credito/);
  assert.match(sql, /plan_id = \(select p\.id from public\.planes p where p\.codigo = 'freemium'/);
  assert.match(sql, /proteger_plan_negocio/);
});

test("cierre limpio al vencer el crédito", () => {
  assert.match(sql, /function public\.f4_cerrar_credito_pro_vencido/);
  assert.match(sql, /function public\.f4_cerrar_creditos_pro_vencidos/);
  assert.match(sql, /landing_publicada = false/);
  assert.match(sql, /marcar_excedentes_productos\(p_negocio_id, 30\)/);
});

test("TS/UI muestran beneficios y crédito", () => {
  assert.match(helper, /beneficios/);
  assert.match(helper, /pro_credito_hasta/);
  assert.match(tarjeta, /beneficios|crédito/i);
});

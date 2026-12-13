import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Fase 146 — referidos: pago Pro, garantía y reversión.
 * La prueba con datos vive en supabase/tests/local/627_referidos_garantia.sql.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase146-referidos-garantia.sql");
const migracion = leer(
  "supabase/migrations/20270141810000_referidos_garantia.sql",
);
const helper = leer("src/lib/referidoNegocioNube.ts");
const tarjeta = leer("src/components/cuenta/tarjeta-referidos.tsx");

test("migración y espejo SQL", () => {
  assert.equal(migracion, sql);
});

test("el pago Pro transiciona a pro_pago con garantía", () => {
  assert.match(sql, /create trigger trg_referido_pago_pro/);
  assert.match(sql, /after insert on public\.suscripcion_pagos/);
  assert.match(sql, /new\.tipo <> 'alta'/);
  assert.match(sql, /estado = 'pro_pago'/);
  assert.match(sql, /garantia_hasta/);
  assert.match(sql, /interval '20 days'/);
  assert.match(sql, /pago_id = new\.id/);
});

test("consolida recién después de la garantía", () => {
  assert.match(sql, /function public\.consolidar_referidos/);
  assert.match(sql, /r\.estado = 'pro_pago'/);
  assert.match(sql, /r\.garantia_hasta <= timezone/);
  assert.match(sql, /estado = 'consolidado'/);
  assert.match(sql, /'consolidados'/);
});

test("reversión manual y por reembolso", () => {
  assert.match(sql, /create trigger trg_referido_reembolso/);
  assert.match(sql, /new\.tipo <> 'reembolso'/);
  assert.match(sql, /r\.pago_id = new\.reembolso_de/);
  assert.match(sql, /estado = 'revertido'/);
  assert.match(sql, /function public\.admin_revertir_referido/);
  assert.match(sql, /referido_revertido_manual/);
});

test("no otorga crédito de 3 meses en este tramo", () => {
  assert.doesNotMatch(sql, /pro_credito_hasta/);
  assert.doesNotMatch(sql, /create table.*referidos_beneficios/i);
});

test("la UI muestra en garantía y consolidados", () => {
  assert.match(helper, /enGarantia/);
  assert.match(helper, /consolidados/);
  assert.match(helper, /en_garantia/);
  assert.match(tarjeta, /En garantía/);
  assert.match(tarjeta, /garantía de 20 días/);
});

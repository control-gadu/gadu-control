import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase148-referidos-superadmin.sql");
const migracion = leer(
  "supabase/migrations/20270141830000_referidos_superadmin.sql",
);
const helper = leer("src/lib/referidosAdminNube.ts");
const panel = leer("src/components/superadmin/referidos-panel.tsx");
const nav = leer("src/app/superadmin/layout.tsx");

test("migración y espejo SQL", () => {
  assert.equal(migracion, sql);
});

test("el dashboard es AAL2 y no expone PII", () => {
  assert.match(sql, /es_superadmin_aal2/);
  assert.match(sql, /no_superadmin/);
  assert.match(sql, /admin_referidos_dashboard/);
  assert.doesNotMatch(sql, /u\.email|email\s*,|telefono\s*,/i);
  assert.doesNotMatch(sql, /mrr_usd|mrr_ars|suscripcion_pagos|precio_pactado/i);
});

test("métricas y filas esperadas", () => {
  assert.match(sql, /beneficios_acreditados/);
  assert.match(sql, /creditos_activos/);
  assert.match(sql, /en_garantia/);
  assert.match(sql, /consolidados/);
  assert.match(sql, /pro_credito_hasta/);
  assert.match(sql, /referente_nombre/);
  assert.match(sql, /referido_nombre/);
});

test("UI y helper usan el dashboard y la reversión", () => {
  assert.match(helper, /admin_referidos_dashboard/);
  assert.match(helper, /admin_revertir_referido/);
  assert.match(panel, /Cargando/);
  assert.match(panel, /Atribuciones/);
  assert.match(panel, /Beneficios por bloque/);
  assert.match(panel, /no muestra emails ni teléfonos/);
  assert.match(nav, /\/superadmin\/referidos/);
  assert.match(nav, /Referidos/);
});

test("helper expone consolidarReferidosAdmin y panel tiene botón Consolidar ahora", () => {
  assert.match(helper, /consolidarReferidosAdmin/);
  assert.match(helper, /consolidar_referidos/);
  assert.match(helper, /ConsolidarReferidosResultado/);
  assert.match(panel, /Consolidar ahora/);
  assert.match(panel, /consolidarReferidosAdmin/);
  assert.match(panel, /consolidar\(\s*\)/);
});

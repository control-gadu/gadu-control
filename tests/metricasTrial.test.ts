import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tramo A — contrato de métricas trial y alertas.
 *
 * El trial es un overlay sobre Freemium (Fase 115): no cambia
 * `suscripciones.estado`. Por eso se protege que la métrica use
 * `es_prueba_pro_activa` y que las alertas usen `estadoEfectivo`.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase141-metricas-trial.sql");
const migracion = leer(
  "supabase/migrations/20270141760000_metricas_trial.sql",
);
const commandCenter = leer(
  "src/components/superadmin/overview/command-center.tsx",
);
const metricasUi = leer("src/components/superadmin/metricas-saas.tsx");
const bloquesPro = leer("src/components/superadmin/pro/bloques-pro.tsx");

test("la métrica trial usa es_prueba_pro_activa y no estado='trial'", () => {
  assert.match(sql, /public\.es_prueba_pro_activa\(s\.negocio_id\)/);
  assert.match(sql, /'negocios_trial',\s+v_trial/);
  assert.doesNotMatch(sql, /where\s+s\.estado\s*=\s*'trial'/i);
});

test("trial se excluye de activos, MRR, planes y tramos", () => {
  const activos = sql.match(
    /select count\(\*\)[\s\S]*?into v_activos[\s\S]*?public\.es_prueba_pro_activa\(s\.negocio_id\)/,
  );
  assert.ok(activos, "v_activos debe excluir trial");
  assert.match(
    sql,
    /into v_mrr[\s\S]*?not public\.es_prueba_pro_activa\(s\.negocio_id\)/,
  );
  assert.match(
    sql,
    /into v_planes[\s\S]*?not public\.es_prueba_pro_activa\(s\.negocio_id\)/,
  );
  assert.match(
    sql,
    /into v_tramos[\s\S]*?not public\.es_prueba_pro_activa\(c\.negocio_id\)/,
  );
});

test("vencidos se recalcula sin negativos y sin doble conteo", () => {
  assert.match(
    sql,
    /v_vencidos := greatest\(0, v_total - v_activos - v_trial - v_founders\)/,
  );
});

test("la migración es espejo del SQL", () => {
  assert.equal(migracion, sql);
});

test("las alertas de trial usan estadoEfectivo", () => {
  assert.match(commandCenter, /sus\.estadoEfectivo === "trial"/);
  assert.doesNotMatch(commandCenter, /sus\.estado === "trial"/);
});

test("las etiquetas distinguen MRR total, ARR y MRR Pro", () => {
  assert.match(commandCenter, /etiqueta="MRR total"/);
  assert.match(commandCenter, /etiqueta="ARR estimado"/);
  assert.match(metricasUi, />\s*MRR total\s*</);
  assert.match(bloquesPro, /MRR Pro de cupos/);
});

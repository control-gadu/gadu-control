import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Fase 143 — Founder temporal y cierre limpio.
 *
 * Test de contrato: la semántica con datos se cubre en
 * `supabase/tests/local/624_founder_temporal.sql`.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase143-founder-temporal-cierre.sql");
const migracion = leer(
  "supabase/migrations/20270141780000_founder_temporal_cierre.sql",
);

test("agrega duración Founder y backfill de vitalicios", () => {
  assert.match(sql, /add column if not exists founder_tipo text/);
  assert.match(sql, /add column if not exists founder_hasta timestamptz/);
  assert.match(sql, /add column if not exists founder_invitacion_id uuid/);
  assert.match(
    sql,
    /set founder_tipo = 'lifetime'[\s\S]*?where coalesce\(s\.es_lifetime, false\)/,
  );
});

test("el cierre exige temporal vencido y devuelve a Freemium", () => {
  assert.match(sql, /v_susc\.founder_tipo is distinct from 'temporal'/);
  assert.match(sql, /v_susc\.founder_hasta > timezone\('utc'::text, now\(\)\)/);
  assert.match(sql, /set plan_id = v_plan_freemium/);
  assert.match(sql, /es_lifetime = false/);
  assert.match(sql, /founder_tipo = null/);
  assert.match(sql, /founder_hasta = null/);
});

test("el cierre despublica landing y pausa productos sin borrar equipo", () => {
  assert.match(sql, /landing_publicada_previa =/);
  assert.match(sql, /landing_publicada = false/);
  assert.match(sql, /perform public\.marcar_excedentes_productos\(p_negocio_id, 30\)/);
  assert.doesNotMatch(sql, /delete from public\.miembros_negocio/);
  assert.doesNotMatch(sql, /delete from public\.productos/);
});

test("no toca cupos ni pagos y limpia precio al volver a Free", () => {
  assert.doesNotMatch(sql, /update public\.pro_cupos/i);
  assert.doesNotMatch(sql, /delete from public\.suscripcion_pagos/i);
  assert.match(sql, /precio_pactado_ars = null/);
});

test("la reconciliación perezosa envuelve el helper central", () => {
  assert.match(sql, /rename to f4_asegurar_suscripcion_base/);
  assert.match(sql, /create or replace function public\.f4_asegurar_suscripcion/);
  assert.match(sql, /perform public\.f4_cerrar_founder_temporal\(p_negocio_id\)/);
  assert.match(sql, /f4_cerrar_founders_vencidos/);
});

test("la migración es espejo del SQL", () => {
  assert.equal(migracion, sql);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Fase 155 — Reparación de cupones_prepago.plan_id.
 *
 * La columna ya existía en la Fase 80, pero la analítica global de catálogo la
 * consume (c.plan_id). Esta migración aditiva la garantiza en bases que no la
 * tengan, sin tocar datos ni redefinir RPC.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const MIGRACION =
  "supabase/migrations/20270141960000_cupones_prepago_plan_id.sql";
const ESPEJO = "supabase/sql/fase155-cupones-prepago-plan-id.sql";

const migracion = leer(MIGRACION);
const espejo = leer(ESPEJO);

test("la migración de reparación y su espejo son idénticos", () => {
  assert.equal(migracion, espejo);
});

test("agrega cupones_prepago.plan_id de forma idempotente y transaccional", () => {
  assert.match(migracion, /begin;/i);
  assert.match(migracion, /commit;/i);
  assert.match(
    migracion,
    /alter table public\.cupones_prepago add column if not exists plan_id uuid references public\.planes\(id\) on delete set null;/i,
  );
  assert.match(
    migracion,
    /comment on column public\.cupones_prepago\.plan_id is/i,
  );
  assert.match(migracion, /notify pgrst, 'reload schema';/i);

  const inicio = migracion.indexOf("begin;");
  const alter = migracion.indexOf("alter table public.cupones_prepago");
  const commit = migracion.indexOf("commit;");
  assert.ok(inicio >= 0 && alter > inicio && commit > alter);
});

test("la reparación no redefine la RPC ni toca datos o funciones", () => {
  assert.match(migracion, /plan que activa el código al canjearse/i);
  assert.doesNotMatch(migracion, /create or replace function/i);
  assert.doesNotMatch(
    migracion,
    /drop function|drop table|delete from|truncate|update public\./i,
  );
});

test("la Fase 80 ya declaraba la columna; este tramo solo la garantiza", () => {
  const fase80 = leer(
    "supabase/migrations/20270125000000_cupones_con_plan.sql",
  );
  assert.match(
    fase80,
    /alter table public\.cupones_prepago\s+add column if not exists plan_id uuid references public\.planes\(id\) on delete set null;/i,
  );
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const migracion = leer(
  "supabase/migrations/20270141970000_panel_founder_guard.sql",
);
const espejo = leer("supabase/sql/fase156-panel-founder-guard.sql");

test("Fase 156: migración y espejo idénticos", () => {
  assert.equal(migracion, espejo);
  assert.match(migracion, /^\s*begin;/m);
  assert.match(migracion, /notify pgrst, 'reload schema';/);
  assert.match(migracion, /commit;\s*$/);
});

test("Fase 156: guard no nulo y contrato Founder", () => {
  assert.match(
    migracion,
    /create or replace function public\.f4_panel_suscripcion_json\(p_negocio_id uuid\)/,
  );
  assert.match(
    migracion,
    /if v_panel is null or jsonb_typeof\(v_panel\) <> 'object' then/,
  );
  assert.match(
    migracion,
    /if v_susc\.id is null then[\s\S]{0,180}return v_panel;/,
  );
  assert.match(migracion, /if v_es_lifetime then/);
  assert.match(migracion, /'\{estado_efectivo\}'[\s\S]{0,80}'"activo"'/);
  assert.match(migracion, /'\{bloqueada\}'[\s\S]{0,80}'false'/);
  assert.match(migracion, /'\{motivo\}'[\s\S]{0,80}'"ok"'/);
  assert.match(migracion, /'\{plan,nombre\}'[\s\S]{0,80}'"Founder"'/);
});

test("Fase 156: admin_negocios conserva AAL2 y no pierde negocios", () => {
  assert.match(
    migracion,
    /create or replace function public\.admin_negocios\(\)/,
  );
  assert.match(migracion, /if not public\.es_superadmin_aal2\(\) then/);
  assert.match(migracion, /left join auth\.users u on u\.id = n\.dueno_id/);
  assert.match(migracion, /coalesce\(pan\.panel->'suscripcion', '\{\}'::jsonb\)/);
  assert.match(
    migracion,
    /grant execute on function public\.admin_negocios\(\) to authenticated;/,
  );
});

test("Fase 156: security definer, search_path y grants explícitos", () => {
  assert.match(migracion, /security definer/g);
  assert.match(migracion, /set search_path = public, pg_temp/g);
  assert.match(
    migracion,
    /revoke all on function public\.f4_panel_suscripcion_json\(uuid\)[\s\S]{0,100}from public, anon, authenticated;/,
  );
  assert.match(
    migracion,
    /grant execute on function public\.f4_panel_suscripcion_json\(uuid\)[\s\S]{0,80}to service_role;/,
  );
});

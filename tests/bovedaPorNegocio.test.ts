import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("F-01: Bóveda usa negocioId y limpia estado al cambiar de negocio", () => {
  const boveda = leer("src/components/balance/balance-vault.tsx");
  const proveedor = leer("src/components/auth/AccesoProvider.tsx");
  const sesion = leer("src/lib/bovedaSesion.ts");

  assert.match(sesion, /pm\.boveda\.unlocked\.\$\{usuarioId\}\.\$\{negocioId\}/);
  assert.match(boveda, /sesionNegocio/);
  assert.match(boveda, /limpiarEstadoBoveda\(\)/);
  assert.match(boveda, /limpiarClavesBovedaLegadasEnNavegador\(\)/);
  assert.match(boveda, /estadoPinSeguridad\(negocioId\)/);
  assert.match(boveda, /verificarPinSeguridad\(pin, negocioId\)/);
  assert.match(boveda, /actualizarPinSeguridad\(pin, negocioId\)/);
  assert.match(boveda, /biometriaRegistrada\(usuarioId, negocioId\)/);
  assert.match(proveedor, /limpiarEstadoBoveda\(\)/);
});

test("F-01: el cliente de PIN pasa p_negocio_id", () => {
  const pin = leer("src/lib/pinNube.ts");
  assert.match(pin, /rpc\("estado_pin_seguridad", \{[\s\S]*p_negocio_id: negocioParaRpc\(negocioId\)/);
  assert.match(pin, /rpc\("verificar_pin_seguridad", \{[\s\S]*p_negocio_id: negocioParaRpc\(negocioId\)/);
  assert.match(pin, /rpc\("actualizar_pin_seguridad", \{[\s\S]*p_negocio_id: negocioParaRpc\(negocioId\)/);
});

test("F-01: las RPC exigen admin del negocio y rechazan ambigüedad", () => {
  const sql = leer("supabase/migrations/20270141900000_boveda_pin_por_negocio.sql");
  assert.match(sql, /create or replace function public\.resolver_negocio_pin/);
  assert.match(sql, /p_negocio_id uuid default null/);
  assert.match(sql, /m\.rol = 'admin'/);
  assert.match(sql, /m\.activo/);
  assert.match(sql, /v_cuantos > 1/);
  assert.match(sql, /negocio_requerido/);
  assert.match(sql, /drop function if exists public\.verificar_pin_seguridad\(text\)/);
  assert.match(sql, /drop function if exists public\.actualizar_pin_seguridad\(text\)/);
  assert.match(sql, /drop function if exists public\.estado_pin_seguridad\(\)/);
});

test("F-01: existe test SQL local con dos negocios y PIN cruzado", () => {
  const sql = leer("supabase/tests/local/640_boveda_pin_negocio.sql");
  assert.match(sql, /F640 Negocio A/);
  assert.match(sql, /F640 Negocio B/);
  assert.match(sql, /p_negocio_id => v_a/);
  assert.match(sql, /p_negocio_id => v_b/);
  assert.match(sql, /negocio_requerido/);
  assert.match(sql, /rollback;/i);
});

test("Fase 157: las RPC de PIN incluyen extensions en el search_path", () => {
  const sql = leer(
    "supabase/migrations/20270141980000_boveda_pin_search_path.sql",
  );
  const espejo = leer("supabase/sql/fase157-boveda-pin-search-path.sql");

  assert.equal(sql, espejo, "el espejo debe ser idéntico a la migración");
  assert.match(sql, /create extension if not exists pgcrypto with schema extensions;/);
  assert.match(
    sql,
    /alter function public\.verificar_pin_seguridad\(text, uuid\)\s+set search_path = public, extensions, pg_temp;/,
  );
  assert.match(
    sql,
    /alter function public\.actualizar_pin_seguridad\(text, uuid\)\s+set search_path = public, extensions, pg_temp;/,
  );
  assert.match(sql, /notify pgrst, 'reload schema';/);
  assert.doesNotMatch(sql, /set search_path = public, pg_temp;/);
});

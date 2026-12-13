import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parsearCuerpo } from "../src/lib/entitlementTurnosServer.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.11-F: el endpoint puede recibir el negocio de Control para desambiguar
 * un mismo email con A Pro y B Freemium.
 */

test("parsearCuerpo acepta control_negocio_id y negocio_id", () => {
  for (const campo of ["control_negocio_id", "controlNegocioId", "negocio_id", "negocioId"]) {
    const r = parsearCuerpo(JSON.stringify({ email: "a@b.com", [campo]: A }));
    assert.equal(r.ok, true, campo);
    if (r.ok) assert.equal(r.cuerpo.controlNegocioId, A, campo);
  }
});

test("parsearCuerpo rechaza negocio_id con formato inválido", () => {
  const r = parsearCuerpo(
    JSON.stringify({ email: "a@b.com", control_negocio_id: "no-es-uuid" }),
  );
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.detalle, /negocio_id/);
});

test("sin negocio conserva compatibilidad email-only", () => {
  const r = parsearCuerpo(JSON.stringify({ email: "a@b.com" }));
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.cuerpo.controlNegocioId, null);
});

test("el servidor y la route pasan el negocio a la RPC", () => {
  const server = leer("src/lib/entitlementTurnosServer.ts");
  const route = leer("src/app/api/gadu/entitlement-turnos/route.ts");

  assert.match(server, /negocioId: string \| null = null/);
  assert.match(server, /p_negocio_id: negocioId/);
  assert.match(route, /cuerpo\.cuerpo\.controlNegocioId/);
});

test("la migración elimina las firmas viejas y valida el negocio", () => {
  const sql = leer(
    "supabase/migrations/20270141690000_entitlement_email_contexto.sql",
  );

  assert.match(sql, /drop function if exists public\.entitlement_turnos_por_email\(text\)/);
  assert.match(sql, /drop function if exists public\._entitlement_turnos_de\(uuid\)/);
  assert.match(sql, /entitlement_turnos_por_email\(p_email text, p_negocio_id uuid default null\)/);
  assert.match(sql, /_entitlement_turnos_de\(p_uid uuid, p_negocio_id uuid default null\)/);
  assert.match(sql, /raise exception 'negocio_no_autorizado'/);
  assert.equal(
    sql,
    leer("supabase/sql/fase134-entitlement-email-contexto.sql"),
  );
});

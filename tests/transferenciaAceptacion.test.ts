import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parsearResultadoOferta } from "../src/lib/transferenciaOferta.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("parsea la aceptación de la oferta", () => {
  const r = parsearResultadoOferta({
    ok: true,
    estado: "aceptada",
    negocio_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    transferencia_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  });
  assert.equal(r.ok, true);
  assert.equal(r.estado, "aceptada");
  assert.equal(r.transferenciaId, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  assert.equal(r.oferta, null);
});

test("la aceptación viaja por RPC y no por dueno_id del cliente", () => {
  const red = leer("src/lib/transferenciaOfertaNube.ts");
  assert.match(red, /aceptar_transferencia_negocio/);
  assert.match(red, /p_transferencia_id: transferenciaId/);
  assert.doesNotMatch(red, /p_dueno_id|new_dueno|dueno_id\s*:/);
});

test("la migración bloquea oferta/negocio y audita sin PIN", () => {
  const sql = leer(
    "supabase/migrations/20270141730000_transferencia_aceptacion.sql",
  );
  assert.match(sql, /create or replace function public\.aceptar_transferencia_negocio/);
  assert.match(sql, /for update/);
  assert.match(sql, /gadu\.transferencia_aceptacion/);
  assert.match(sql, /gadu\.transferencia_titularidad/);
  assert.match(sql, /pin_contabilidad = null/);
  assert.match(sql, /negocio_transferencia_aceptada/);
  assert.match(sql, /invitaciones_pendientes/);
  assert.doesNotMatch(sql, /delete\s+from\s+auth\.users/i);
  assert.doesNotMatch(sql, /pin_contabilidad\s*,/i);
  assert.equal(
    sql,
    leer("supabase/sql/fase138-transferencia-aceptacion.sql"),
  );
});

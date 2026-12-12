import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.3: un pago de alta no puede generar dos reembolsos, ni siquiera después
 * de recontratar Pro y resetear la garantía.
 */

test("hay un índice único por pago reembolsado", () => {
  const sql = leer("supabase/migrations/20270141600000_reembolso_unico.sql");

  assert.match(sql, /create unique index if not exists uq_suscripcion_pagos_reembolso_unico/);
  assert.match(sql, /where tipo = 'reembolso'/);
  assert.match(sql, /reembolso_de is not null/);
  assert.match(sql, /reembolsos_duplicados/);
});

test("la función vigente saltea altas ya reembolsadas y exige AAL2", () => {
  const sql = leer("supabase/migrations/20270141600000_reembolso_unico.sql");

  assert.match(sql, /public\.es_superadmin_aal2\(\)/);
  assert.match(sql, /and not exists \(/);
  assert.match(sql, /r\.reembolso_de = p\.id/);
  assert.match(sql, /'ya_reembolsado'/);
  assert.equal(
    sql,
    leer("supabase/sql/fase125-reembolso-unico.sql"),
  );
});

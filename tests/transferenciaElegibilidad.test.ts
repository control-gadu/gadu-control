import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parsearElegibilidad } from "../src/lib/transferenciaElegibilidad.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("parsea Pro/Premium elegibles y conserva el negocio explícito", () => {
  const pro = parsearElegibilidad({
    ok: true,
    puede_transferir: true,
    motivo: "ok",
    negocio_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    plan_codigo: "pro",
    plan_nombre: "Pro",
    vence_en: "2027-01-01T00:00:00Z",
    es_lifetime: false,
    es_prueba_pro: false,
  });

  assert.equal(pro.ok, true);
  assert.equal(pro.puedeTransferir, true);
  assert.equal(pro.motivo, "ok");
  assert.equal(pro.planCodigo, "pro");
  assert.equal(pro.negocioId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");

  const premium = parsearElegibilidad({
    ok: true,
    puede_transferir: true,
    motivo: "ok",
    plan_codigo: "premium",
  });
  assert.equal(premium.puedeTransferir, true);
  assert.equal(premium.planCodigo, "premium");
});

test("bloquea Freemium, Prueba Pro, vencido y Founder con motivo", () => {
  for (const caso of [
    ["plan_no_elegible", "freemium"],
    ["prueba_pro", "freemium"],
    ["plan_vencido", "pro"],
    ["founder", "premium"],
  ] as const) {
    const estado = parsearElegibilidad({
      ok: true,
      puede_transferir: false,
      motivo: caso[0],
      plan_codigo: caso[1],
      es_lifetime: caso[0] === "founder",
      es_prueba_pro: caso[0] === "prueba_pro",
    });
    assert.equal(estado.puedeTransferir, false, caso[0]);
    assert.equal(estado.motivo, caso[0]);
  }
});

test("mantiene errores de sesión, negocio, dueño y SQL", () => {
  for (const motivo of ["sin_sesion", "sin_negocio", "no_dueno", "sin_sql"] as const) {
    const estado = parsearElegibilidad({ ok: false, motivo });
    assert.equal(estado.ok, false, motivo);
    assert.equal(estado.motivo, motivo);
    assert.equal(estado.puedeTransferir, false);
  }
});

test("la RPC se llama con p_negocio_id, sin fallback al más antiguo", () => {
  const ts = leer("src/lib/transferenciaNegocioNube.ts");
  assert.match(ts, /getAccesoActual\(\)\?\.negocioId/);
  assert.match(ts, /rpc\("puede_transferir_negocio", \{\s*p_negocio_id: negocioId/);
  assert.doesNotMatch(ts, /negocios\.plan_pro/);
  assert.doesNotMatch(ts, /mi_entitlement_turnos/);
});

test("la migración y su espejo son idénticos y no mutan dueno_id", () => {
  const sql = leer(
    "supabase/migrations/20270141710000_transferencia_elegibilidad.sql",
  );
  assert.match(sql, /negocio_plan_pago_activo\(p_negocio_id uuid\)/);
  assert.match(sql, /puede_transferir_negocio\(p_negocio_id uuid\)/);
  assert.match(sql, /es_prueba_pro_activa/);
  assert.match(sql, /p\.codigo in \('pro', 'premium'\)/);
  assert.doesNotMatch(sql, /update\s+public\.negocios/i);
  assert.equal(
    sql,
    leer("supabase/sql/fase136-transferencia-elegibilidad.sql"),
  );
});

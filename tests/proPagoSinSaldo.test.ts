import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { evaluarSuscripcion } from "../src/lib/suscripcion.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.2: `contratar_plan_pro` activa Pro sin cargar saldo prepago. El panel no
 * debe convertir eso en "sin_saldo"; el evaluador offline debe hacer lo mismo.
 */

test("el panel exceptúa Pro/Premium del bloqueo por saldo prepago", () => {
  const sql = leer("supabase/migrations/20270141590000_pro_pago_sin_saldo.sql");

  assert.match(sql, /create or replace function public\.f4_panel_suscripcion_json/);
  assert.match(
    sql,
    /coalesce\(v_plan\.codigo, ''\) not in \('pro', 'premium'\)/,
  );
  assert.match(sql, /and v_susc\.saldo_disponible <= 0/);
  assert.equal(
    sql,
    leer("supabase/sql/fase124-pro-pago-sin-saldo.sql"),
  );
});

test("el evaluador offline también deja operar a Pro/Premium con saldo 0", () => {
  const ahora = new Date("2026-12-11T12:00:00.000Z");
  for (const planCodigo of ["pro", "premium"]) {
    const r = evaluarSuscripcion(
      {
        estado: "activo",
        fechaVencimiento: "2027-01-10T12:00:00.000Z",
        saldoDisponible: 0,
        planCodigo,
      },
      ahora,
    );
    assert.equal(r.bloqueada, false);
    assert.equal(r.motivo, "ok");
  }
});

test("un plan prepago/legacy sigue bloqueado con saldo 0", () => {
  const r = evaluarSuscripcion(
    {
      estado: "activo",
      fechaVencimiento: "2027-01-10T12:00:00.000Z",
      saldoDisponible: 0,
      planCodigo: "basico",
    },
    new Date("2026-12-11T12:00:00.000Z"),
  );
  assert.equal(r.bloqueada, true);
  assert.equal(r.motivo, "sin_saldo");
});

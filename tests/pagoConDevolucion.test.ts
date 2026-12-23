import { test } from "node:test";
import assert from "node:assert/strict";

import { planificarPago } from "../src/lib/domain.ts";

function crearCuotas() {
  return [1, 2, 3].map((numero) => ({
    id: `c${numero}`,
    numero_cuota: numero,
    monto: 1000,
    monto_pagado: 0,
    estado: "pendiente" as const,
  }));
}

test("planificarPago 3x1000 con devuelto_total=1500 reparte contra el saldo neto", () => {
  // Netos: c1 = 0, c2 = 500, c3 = 1000. Un cobro de 1000 debe ir a c2+c3.
  const plan = planificarPago(crearCuotas(), 1000, 1500);

  assert.equal(plan.ok, true);
  assert.equal(plan.aplicadoTotal, 1000);
  assert.equal(plan.restante, 0);
  assert.deepEqual(
    plan.aplicaciones.map((aplicacion) => [
      aplicacion.numeroCuota,
      aplicacion.aplicado,
    ]),
    [
      [2, 500],
      [3, 500],
    ],
  );
});

test("planificarPago 3x1000 con devuelto_total=1500 salda todo el saldo neto con 1500", () => {
  const plan = planificarPago(crearCuotas(), 1500, 1500);

  assert.equal(plan.ok, true);
  assert.equal(plan.aplicadoTotal, 1500);
  assert.equal(plan.restante, 0);
  assert.deepEqual(
    plan.aplicaciones.map((aplicacion) => [
      aplicacion.numeroCuota,
      aplicacion.aplicado,
    ]),
    [
      [2, 500],
      [3, 1000],
    ],
  );
});

test("planificarPago con devolución menor reparte primero la cuota más antigua con saldo neto", () => {
  const plan = planificarPago(crearCuotas(), 700, 500);

  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.aplicaciones.map((aplicacion) => [
      aplicacion.numeroCuota,
      aplicacion.aplicado,
    ]),
    [
      [1, 500],
      [2, 200],
    ],
  );
  assert.equal(plan.restante, 0);
});

test("planificarPago sin devolución conserva el reparto por orden de cuota", () => {
  const plan = planificarPago(crearCuotas(), 1000);

  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.aplicaciones.map((aplicacion) => [
      aplicacion.numeroCuota,
      aplicacion.aplicado,
    ]),
    [[1, 1000]],
  );
});

test("planificarPago no cobra cuando la devolución ya cubrió todo el saldo", () => {
  const plan = planificarPago(crearCuotas(), 100, 3000);

  assert.equal(plan.ok, false);
  assert.equal(plan.aplicadoTotal, 0);
  assert.match(plan.error ?? "", /saldo pendiente/i);
});

test("planificarPago devuelve como restante lo que excede el saldo neto", () => {
  const plan = planificarPago(crearCuotas(), 2000, 1500);

  assert.equal(plan.ok, true);
  assert.equal(plan.aplicadoTotal, 1500);
  assert.equal(plan.restante, 500);
  assert.deepEqual(
    plan.aplicaciones.map((aplicacion) => aplicacion.aplicado),
    [500, 1000],
  );
});

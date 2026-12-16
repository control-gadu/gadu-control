import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  cuotaDesdeGanancia,
  gananciaCuotasDesdePlan,
  gananciaDesdePrecio,
  precioDesdeGanancia,
  redondear2,
} from "../src/lib/margenProducto.ts";

/**
 * Calculadora de ganancia sobre costo (markup), no margen sobre venta.
 * Ejemplo: costo 100 y 20% de ganancia => precio 120 (margen sobre venta 17%).
 */

test("redondear2 deja centavos y redondea mitad hacia arriba", () => {
  assert.equal(redondear2(36.666666666666664), 36.67);
  assert.equal(redondear2(120), 120);
  assert.equal(redondear2(10.005), 10.01);
  assert.equal(redondear2(1.234), 1.23);
  assert.equal(redondear2(0), 0);
});

test("precioDesdeGanancia aplica markup sobre el costo", () => {
  assert.equal(precioDesdeGanancia(100, 20), 120);
  assert.equal(precioDesdeGanancia(250, 35.5), 338.75);
  assert.equal(precioDesdeGanancia(99.99, 10), 109.99);
  assert.equal(precioDesdeGanancia(100, 0), 100);
  assert.equal(precioDesdeGanancia(100, -10), 90);
});

test("cuotaDesdeGanancia reparte el total con ganancia en las cuotas", () => {
  assert.equal(cuotaDesdeGanancia(100, 20, 3), 40);
  assert.equal(cuotaDesdeGanancia(100, 10, 3), 36.67);
  assert.equal(cuotaDesdeGanancia(100, 20, 8), 15);
  // La cantidad se trunca a entero: 3.9 cuotas son 3.
  assert.equal(cuotaDesdeGanancia(100, 20, 3.9), 40);
});

test("gananciaDesdePrecio invierte el precio de contado", () => {
  assert.equal(gananciaDesdePrecio(100, 120), 20);
  assert.equal(gananciaDesdePrecio(100, 90), -10);
  assert.equal(gananciaDesdePrecio(100, 0), -100);
  assert.equal(gananciaDesdePrecio(100, 133.33), 33.33);
});

test("gananciaCuotasDesdePlan usa el total cantidad x monto", () => {
  assert.equal(gananciaCuotasDesdePlan(100, 3, 40), 20);
  assert.equal(gananciaCuotasDesdePlan(100, 8, 15), 20);
  assert.equal(gananciaCuotasDesdePlan(100, 3, 45), 35);
  assert.equal(gananciaCuotasDesdePlan(100, 3, 0), -100);
});

test("ida y vuelta: precio y plan recuperan el porcentaje original", () => {
  const precio = precioDesdeGanancia(100, 20);
  assert.ok(precio !== null);
  assert.equal(gananciaDesdePrecio(100, precio), 20);

  const cuota = cuotaDesdeGanancia(100, 20, 3);
  assert.ok(cuota !== null);
  assert.equal(gananciaCuotasDesdePlan(100, 3, cuota), 20);
});

test("el redondeo de la cuota puede mover el % inverso 1 centésimo", () => {
  // 110 / 3 = 36.666... => se guarda 36.67; 3 x 36.67 = 110.01.
  const cuota = cuotaDesdeGanancia(100, 10, 3);
  assert.equal(cuota, 36.67);
  assert.equal(gananciaCuotasDesdePlan(100, 3, cuota as number), 10.01);
});

test("precioDesdeGanancia devuelve null con costo inválido o no finito", () => {
  for (const costo of [0, -1, -0.01, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(precioDesdeGanancia(costo, 20), null);
  }
  for (const pct of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ]) {
    assert.equal(precioDesdeGanancia(100, pct), null);
  }
});

test("cuotaDesdeGanancia devuelve null con costo, cantidad o % inválidos", () => {
  assert.equal(cuotaDesdeGanancia(0, 20, 3), null);
  assert.equal(cuotaDesdeGanancia(-100, 20, 3), null);
  assert.equal(cuotaDesdeGanancia(Number.NaN, 20, 3), null);
  assert.equal(cuotaDesdeGanancia(100, Number.NaN, 3), null);
  assert.equal(cuotaDesdeGanancia(100, Number.POSITIVE_INFINITY, 3), null);
  assert.equal(cuotaDesdeGanancia(100, 20, 0), null);
  assert.equal(cuotaDesdeGanancia(100, 20, -3), null);
  assert.equal(cuotaDesdeGanancia(100, 20, 0.5), null);
  assert.equal(cuotaDesdeGanancia(100, 20, Number.NaN), null);
  assert.equal(cuotaDesdeGanancia(100, 20, Number.POSITIVE_INFINITY), null);
});

test("gananciaDesdePrecio devuelve null con costo inválido o precio no finito", () => {
  assert.equal(gananciaDesdePrecio(0, 120), null);
  assert.equal(gananciaDesdePrecio(-100, 120), null);
  assert.equal(gananciaDesdePrecio(Number.NaN, 120), null);
  assert.equal(gananciaDesdePrecio(100, Number.NaN), null);
  assert.equal(gananciaDesdePrecio(100, Number.POSITIVE_INFINITY), null);
});

test("gananciaCuotasDesdePlan devuelve null con datos inválidos", () => {
  assert.equal(gananciaCuotasDesdePlan(0, 3, 40), null);
  assert.equal(gananciaCuotasDesdePlan(-100, 3, 40), null);
  assert.equal(gananciaCuotasDesdePlan(100, 0, 40), null);
  assert.equal(gananciaCuotasDesdePlan(100, -3, 40), null);
  assert.equal(gananciaCuotasDesdePlan(100, Number.NaN, 40), null);
  assert.equal(gananciaCuotasDesdePlan(100, 3, Number.NaN), null);
  assert.equal(gananciaCuotasDesdePlan(100, 3, Number.POSITIVE_INFINITY), null);
});

test("el helper es puro: sin React, Supabase ni acceso a red", () => {
  const fuente = readFileSync(
    new URL("../src/lib/margenProducto.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(fuente, /from\s+["']react/);
  assert.doesNotMatch(fuente, /supabase/i);
  assert.doesNotMatch(fuente, /\bfetch\s*\(/);
});

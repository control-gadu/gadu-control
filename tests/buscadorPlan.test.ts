import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const buscador = readFileSync(
  new URL("../src/components/landing/buscador-plan.tsx", import.meta.url),
  "utf8",
);

test("BuscadorPlan deriva opciones de los límites reales de planes", () => {
  assert.match(buscador, /"use client";/);
  for (const campo of [
    "limiteProductos",
    "limiteEmpleados",
    "limiteRevendedores",
  ]) {
    assert.match(buscador, new RegExp(`opcionesUnicas\\([^\\n]*"${campo}"`));
  }
  assert.match(buscador, /new Set\(planes\.map\(\(plan\) => plan\[campo\]\)\)/);
  assert.match(buscador, /const recomendado = ordenados\.find/);
  assert.match(buscador, /No inventamos un plan a medida/);
});

test("BuscadorPlan toma el precio Pro del contador y la prueba del flag", () => {
  assert.match(buscador, /import \{[^}]*precioMensualPro[^}]*\} from "@\/lib\/planProLanding";/);
  assert.match(buscador, /precioMensualPro\(contador, recomendado\)/);
  assert.match(buscador, /contador\.siguienteCupo/);
  assert.match(buscador, /contador\.tramoEtiqueta/);
  assert.match(buscador, /recomendado\.precioArs/);
  assert.match(buscador, /pruebaProHabilitada/);
  assert.match(buscador, /Pago por transferencia o saldo prepago\. Activación manual con código\./);
});

test("BuscadorPlan no escribe precios ni topes de planes a mano", () => {
  assert.doesNotMatch(buscador, /\b(?:15[_.]?000|35[_.]?000|70[_.]?000)\b/);
  assert.doesNotMatch(buscador, /\b(?:30|300|1000|1\.000)\s+productos\b/i);
  assert.doesNotMatch(buscador, /limiteProductos:\s*\d/);
  assert.match(buscador, /aria-pressed=\{activo\}/);
  assert.match(buscador, /min-h-\[44px\]/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { costoFaltante } from "../src/lib/productoIndicadores.ts";

/**
 * P3 — Alerta de costo faltante. Es exclusiva de dueña/admin: para empleada o
 * revendedora el helper debe devolver false siempre, aun con valores crudos.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const pagina = leer("src/app/productos/page.tsx");

test("costoFaltante solo aplica a admin y detecta null, 0, vacío e inválido", () => {
  assert.equal(costoFaltante({ precio_costo: 0 }, true), true);
  assert.equal(costoFaltante({ precio_costo: null }, true), true);
  assert.equal(costoFaltante({ precio_costo: undefined }, true), true);
  assert.equal(costoFaltante({ precio_costo: "" }, true), true);
  assert.equal(costoFaltante({ precio_costo: "   " }, true), true);
  assert.equal(costoFaltante({ precio_costo: -10 }, true), true);
  assert.equal(costoFaltante({ precio_costo: Number.NaN }, true), true);
  assert.equal(costoFaltante({ precio_costo: 1200 }, true), false);
});

test("costoFaltante nunca alerta a empleada ni revendedora", () => {
  assert.equal(costoFaltante({ precio_costo: 0 }, false), false);
  assert.equal(costoFaltante({ precio_costo: null }, false), false);
  assert.equal(costoFaltante({ precio_costo: 1200 }, false), false);
  assert.equal(costoFaltante(null, false), false);
});

test("la tarjeta usa el helper con verPrecioCosto y muestra el aviso Sin costo", () => {
  assert.match(pagina, /const sinCosto = costoFaltante\(producto, verPrecioCosto\)/);
  assert.match(pagina, /sinCosto && "border-amber\/60 bg-amber-soft\/20"/);
  assert.match(pagina, /Sin costo/);
  assert.match(pagina, /Cargá el costo para ver margen/);
  assert.doesNotMatch(pagina, /sinCosto = costoFaltante\(producto, true\)/);
});

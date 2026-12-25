import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const demo = leer("src/components/landing/demo-pago-inicio.tsx");
const inicio = leer("src/app/inicio/page.tsx");

test("la demo de contado/cuotas es cliente, usa datos de demo y no iframe", () => {
  assert.match(demo, /"use client";/);
  assert.match(demo, /DEMO_PRODUCTOS/);
  assert.match(demo, /cartera-roja-cuero/);
  assert.match(demo, /useState<"contado" \| "cuotas">\("contado"\)/);
  assert.match(demo, /setModo\(siguiente\)/);
  assert.match(demo, /setMostrarMensaje\(true\)/);
  assert.match(demo, /setMostrarMensaje\(false\)/);
  assert.doesNotMatch(demo, /<iframe/i);
  assert.doesNotMatch(inicio, /<iframe/i);
  assert.match(inicio, /<DemoPagoInicio demoHref=\{demoHref\} \/>/);
});

test("calcula contado, cuotas, ahorro y mensaje de consulta desde el producto", () => {
  assert.match(demo, /producto\.precioOferta \?\? producto\.precio/);
  assert.match(demo, /producto\.precioCuotas \?\? precioLista/);
  assert.match(demo, /Math\.round\(totalCuotas \/ cantidadCuotas\)/);
  assert.match(demo, /Ahorrás/);
  assert.match(demo, /Total financiado/);
  assert.match(demo, /Ver ejemplo de consulta/);
  assert.match(demo, /me interesa \$\{producto\.nombre\}/);
  assert.match(demo, /Los importes son ficticios/);
});

test("controles y mensaje son accesibles y respetan reduced-motion", () => {
  assert.match(demo, /aria-pressed=\{esContado\}/);
  assert.match(demo, /disabled=\{!tieneCuotas\}/);
  assert.match(demo, /aria-live="polite"/);
  assert.match(demo, /min-h-\[44px\]/);
  assert.match(demo, /motion-reduce:transition-none/);
});

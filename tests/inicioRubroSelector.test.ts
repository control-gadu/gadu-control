import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const selector = leer("src/components/landing/selector-rubro.tsx");
const inicio = leer("src/app/inicio/page.tsx");

test("SelectorRubro es una isla cliente con 3 casos de uso accesibles", () => {
  assert.match(selector, /"use client";/);
  assert.match(selector, /export function SelectorRubro/);
  assert.match(selector, /"Catálogo y cuotas"/);
  assert.match(selector, /"WhatsApp y reventa"/);
  assert.match(selector, /"Servicios \/ GADU Turnos"/);
  assert.match(selector, /aria-pressed=\{activoBoton\}/);
  assert.match(selector, /min-h-\[44px\]/);
  assert.match(selector, /overflow-x-auto/);
  assert.match(selector, /aria-live="polite"/);
});

test("con ?origen=turnos arranca en servicios y no reescribe la URL", () => {
  assert.match(
    selector,
    /origen === "turnos" \? "servicios" : "catalogo"/,
  );
  assert.match(selector, /setRubro\(origen === "turnos" \? "servicios" : "catalogo"\)/);
  assert.doesNotMatch(selector, /router\.|history\.|location\.search|searchParams/);
});

test("/inicio monta SelectorRubro con el origen validado y conserva ?origen=turnos", () => {
  assert.match(
    inicio,
    /import \{ SelectorRubro \} from "@\/components\/landing\/selector-rubro";/,
  );
  assert.match(inicio, /<SelectorRubro origen=\{origen\} \/>/);
  assert.match(
    inicio,
    /const origen = normalizarOrigenGadu\(consulta\.origen\);/,
  );
  assert.match(inicio, /<PlanesLanding[\s\S]*origen=\{origen\}/);
});

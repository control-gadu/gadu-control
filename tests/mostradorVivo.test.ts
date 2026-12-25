import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const mostrador = leer("src/components/landing/mostrador-vivo.tsx");
const inicio = leer("src/app/inicio/page.tsx");

test("MostradorVivo usa datos de demo, no iframe y tiene las cuatro etapas", () => {
  assert.match(mostrador, /"use client";/);
  assert.match(mostrador, /from "@\/lib\/demoData"/);
  assert.match(mostrador, /DEMO_PRODUCTOS/);
  assert.match(mostrador, /DEMO_CAJA/);
  assert.match(mostrador, /DEMO_NEGOCIO/);
  assert.doesNotMatch(mostrador, /<iframe/i);
  assert.doesNotMatch(inicio, /<iframe/i);

  const etapas = mostrador.slice(
    mostrador.indexOf("const ETAPAS = ["),
    mostrador.indexOf("type Etapa"),
  );
  assert.equal((etapas.match(/\n  \{ id: "/g) ?? []).length, 4);
  for (const etapa of ["elegir", "consulta", "venta", "cierre"]) {
    assert.match(etapas, new RegExp(`id: "${etapa}"`));
  }
  assert.match(mostrador, /setEtapa\(ETAPAS\[numeroEtapa \+ 1\]\.id\)/);
  assert.match(mostrador, /setEtapa\(ETAPAS\[numeroEtapa - 1\]\.id\)/);
});

test("el mostrador está rotulado, mide con precio de demo y reduce movimiento", () => {
  assert.match(mostrador, /Mostrador de ejemplo · datos ficticios/);
  assert.match(mostrador, /Solo lectura/);
  assert.match(mostrador, /formatMoney\(precio\)/);
  assert.match(mostrador, /DEMO_CAJA\.saldo/);
  assert.match(mostrador, /motion-safe:animate-rise motion-reduce:animate-none/);
  assert.match(mostrador, /motion-reduce:transition-none/);
  assert.match(mostrador, /aria-live="polite"/);
  assert.match(mostrador, /aria-pressed=/);
  assert.match(mostrador, /min-h-\[44px\]/);
});

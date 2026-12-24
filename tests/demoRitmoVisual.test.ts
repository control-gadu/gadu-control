import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const page = leer("src/app/demo/page.tsx");
const panel = leer("src/components/demo/demo-panel.tsx");
const catalogo = leer("src/components/demo/demo-catalogo.tsx");
const consulta = leer("src/components/demo/demo-consulta.tsx");

test("/demo deja el relieve y las migas de 11px; pestañas con subrayado", () => {
  for (const fuente of [page, panel, catalogo, consulta]) {
    assert.doesNotMatch(fuente, /neu-|data-neu/);
    assert.doesNotMatch(fuente, /text-\[|text-xs/);
  }
  assert.match(panel, /border-b-2/);
  assert.match(panel, /border-transparent/);
  assert.doesNotMatch(panel, /rounded-full/);
});

test("Ventas reemplaza tarjetas por totales tabulares y tabla que se adapta en móvil", () => {
  assert.match(panel, /<table className="w-full text-left text-sm">/);
  assert.match(panel, /tabular whitespace-nowrap/);
  assert.match(panel, /sm:table-cell/);
  assert.match(panel, /lg:table-cell/);
  assert.doesNotMatch(panel, /min-w-\[620px\]/);
});

test("Caja se pliega en filas planas y la barra sticky reserva espacio inferior", () => {
  assert.match(panel, /<dl className="border-y border-line">/);
  assert.match(panel, /tabular font-display text-title text-ink/);
  assert.match(catalogo, /items\.length > 0 && "pb-24"/);
  assert.match(catalogo, /sticky bottom-3/);
  assert.match(catalogo, /className="group flex flex-col overflow-hidden border-t border-line pt-2"/);
});

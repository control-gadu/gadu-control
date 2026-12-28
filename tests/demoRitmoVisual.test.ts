import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const page = leer("src/app/demo/page.tsx");
const panel = leer("src/components/demo/demo-panel.tsx");
const catalogo = leer("src/components/demo/demo-catalogo.tsx");
const consulta = leer("src/components/demo/demo-consulta.tsx");
const eventos = leer("src/components/catalogo/EventosCatalogo.tsx");

test("/demo usa la nueva identidad editorial y un marco propio de demo", () => {
  const sistema = [page, panel, catalogo, consulta, eventos].join("\n");
  for (const color of ["#f4f1e9", "#191712", "#2d4fe3", "#233fb1", "#d8f36a"]) {
    assert.ok(sistema.includes(color), color);
  }
  assert.doesNotMatch(sistema, /#ff5a36|#d94726|#9b3a24|#ffe3ca|#7d3c18/);
  assert.match(page, /font-display/);
  assert.match(page, /<LogoGadu/);
  assert.match(page, /sticky top-0 z-40/);
  assert.match(page, /Probá la caja\./);
  assert.match(page, /Desde adentro\./);
  assert.match(page, /bg-\[#0f1e2e\]/);
  assert.match(page, /text-\[#d8f36a\]/);
  assert.match(panel, /border-2 border-\[#191712\]/);
  assert.match(panel, /shadow-\[10px_10px_0_#2d4fe3\]/);
  assert.doesNotMatch(page, /buttonVariants/);
  assert.doesNotMatch(panel, /buttonVariants/);
});

test("el panel tiene tabs segmentadas y Ventas con totales coherentes y tabla adaptable", () => {
  assert.match(panel, /role="tablist"/);
  assert.match(panel, /aria-label="Secciones de la demo"/);
  assert.match(panel, /bg-\[#f0ece1\]/);
  assert.match(panel, /bg-\[#2d4fe3\] text-\[#fcfaf5\]/);
  assert.match(panel, /Ventas del día/);
  assert.match(panel, /Efectivo/);
  assert.match(panel, /Transferencias/);
  assert.match(panel, /Movimientos de ejemplo/);
  assert.doesNotMatch(panel, /Ticket promedio/);
  assert.match(panel, /<table className="w-full text-left text-sm">/);
  assert.match(panel, /tabular whitespace-nowrap/);
  assert.match(panel, /sm:table-cell/);
  assert.match(panel, /lg:table-cell/);
  assert.doesNotMatch(panel, /min-w-\[620px\]/);
});

test("Caja mantiene el cierre en tarjeta tinta y la demo conserva solo lectura", () => {
  assert.match(panel, /bg-\[#191712\] p-5 text-\[#f4f1e9\]/);
  assert.match(panel, /Cierre de caja/);
  assert.match(panel, /DEMO_CAJA\.saldo/);
  assert.match(panel, /DEMO_CAJA\.gastos/);
  assert.match(panel, /Cifras de ejemplo para mostrar el cierre/);
  assert.match(panel, /No se guardan cambios ni se escribe en\s+la base real/);
});

test("el catálogo separa controles y escaparate, con tarjetas y barra de consulta nuevas", () => {
  assert.match(catalogo, /lg:grid-cols-\[250px_minmax\(0,1fr\)\]/);
  assert.match(catalogo, /lg:sticky lg:top-24/);
  assert.match(catalogo, /aria-expanded=\{filtrosMovilesAbiertos\}/);
  assert.match(catalogo, /aria-controls="demo-mas-filtros"/);
  assert.match(catalogo, /id="demo-mas-filtros"/);
  assert.match(catalogo, /!filtrosMovilesAbiertos && "hidden lg:block"/);
  assert.match(catalogo, /id="demo-busqueda"/);
  assert.match(catalogo, /rounded-\[22px\] border border-\[#d5d2cb\] bg-\[#f4f1e9\]/);
  assert.match(catalogo, /rounded-\[18px\] border border-\[#d5d2cb\] bg-\[#fcfaf5\]/);
  assert.match(catalogo, /bg-\[#d8f36a\]/);
  assert.match(catalogo, /variante="editorial"/);
  assert.match(catalogo, /items\.length > 0 && "pb-24"/);
  assert.match(catalogo, /sticky bottom-3/);
  assert.match(catalogo, /shadow-\[6px_6px_0_#2d4fe3\]/);
  assert.match(eventos, /variante\?: "clasico" \| "editorial"/);
  assert.match(consulta, /rounded-\[18px\] border border-\[#d5d2cb\]/);
  assert.match(consulta, /bg-\[#d8f36a\]/);
  assert.match(consulta, /bg-\[#fcfaf5\]/);
});

test("la banda de cierre conecta con registro y planes, sin comisión", () => {
  assert.match(page, /id="demo-cierre-titulo"/);
  assert.match(page, /Tu negocio también puede verse así de ordenado\./);
  assert.match(page, /href=\{registroHref\}/);
  assert.match(page, /href=\{preciosHref\}/);
  assert.match(page, /Volver a los planes/);
  assert.doesNotMatch(page, /0% comisión|comisión por venta/);
});

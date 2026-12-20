import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const recibo = leer("src/lib/receiptGenerator.ts");
const modal = leer("src/components/receipt/ReciboPreviewModal.tsx");
const venta = leer("src/app/ventas/nueva/page.tsx");

/**
 * Fase 173 — diagnóstico de latencia del comprobante.
 *
 * Las tres esperas (fuentes, logo y <img> del nodo) pasan de seriales a un
 * solo `Promise.all`: el techo baja de la suma (~5,7 s) al máximo (~2,5 s).
 * Los techos individuales, `imageTimeout: 4_000` y el watchdog de 9 s quedan
 * intactos. Además se agregan `performance.mark` best-effort para medir en
 * móvil real (no hay runner DOM: tests estáticos, como el resto del repo).
 */

test("las tres esperas del recibo corren dentro de un solo Promise.all", () => {
  const bloque = recibo.match(
    /await Promise\.all\(\[([\s\S]*?)\]\);\s*\n\s*marcarRecibo\("recibo:esperas:fin"\);/,
  );
  assert.ok(bloque, "no se encontró el Promise.all de esperas + su mark");
  const interior = bloque[1];
  assert.match(interior, /esperarFuentes\(1_200\)/);
  assert.match(interior, /esperarImagen\(data\.negocioFoto, 2_500\)/);
  assert.match(interior, /esperarImagenesDelNodo\(nodo, 2_000\)/);
  // Las condiciones del logo se conservan (sólo se espera si es data/http).
  assert.match(interior, /data\.negocioFoto && \/\^\(data:image\\\/\|https\?:\\\/\\\/\)\/i\.test\(data\.negocioFoto\)/);

  // Ya no quedan las esperas seriales sueltas.
  assert.doesNotMatch(recibo, /await esperarFuentes\(1_200\);/);
  assert.doesNotMatch(recibo, /await esperarImagen\(data\.negocioFoto, 2_500\);/);
  assert.doesNotMatch(recibo, /await esperarImagenesDelNodo\(nodo, 2_000\);/);
});

test("los techos individuales, imageTimeout y el watchdog quedan intactos", () => {
  assert.match(recibo, /esperarFuentes\(1_200\)/);
  assert.match(recibo, /esperarImagen\(data\.negocioFoto, 2_500\)/);
  assert.match(recibo, /esperarImagenesDelNodo\(nodo, 2_000\)/);
  assert.match(recibo, /imageTimeout: 4_000/);
  assert.match(modal, /const RECIBO_TIMEOUT_MS = 9_000;/);
  assert.match(recibo, /async function esperarFuentes\(ms = 1_200\)/);
});

test("receiptGenerator marca inicio, fin de esperas, fin de html2canvas y fin del blob en orden", () => {
  const marcas = [
    'marcarRecibo("recibo:inicio")',
    'marcarRecibo("recibo:esperas:fin")',
    'marcarRecibo("recibo:html2canvas:fin")',
    'marcarRecibo("recibo:blob:fin")',
  ];
  const indices = marcas.map((marca) => recibo.indexOf(marca));
  for (let i = 0; i < marcas.length; i += 1) {
    assert.ok(indices[i] >= 0, `falta la marca ${marcas[i]}`);
    if (i > 0) assert.ok(indices[i] > indices[i - 1], `${marcas[i]} debe ir después`);
  }
  // El fin de html2canvas se marca después de la captura, no antes.
  assert.ok(recibo.indexOf(marcas[2]) > recibo.indexOf("const canvas = await html2canvas(nodo"));
});

test("los marks son seguros (guard de performance y try/catch) en los tres archivos", () => {
  for (const fuente of [recibo, modal, venta]) {
    assert.match(fuente, /typeof performance !== "undefined"/);
    assert.match(fuente, /typeof performance\.mark === "function"/);
    assert.match(fuente, /performance\.mark\(nombre\)/);
    assert.match(fuente, /catch \{/);
  }
});

test("ReciboPreviewModal: marcas al iniciar generación y al obtener el blob + measure opcional", () => {
  assert.match(modal, /marcarModal\("recibo:modal:inicio"\)/);
  assert.match(modal, /marcarModal\("recibo:blob:listo"\)/);
  assert.match(
    modal,
    /medirModal\("recibo:total", "recibo:modal:inicio", "recibo:blob:listo"\)/,
  );
  assert.match(modal, /performance\.measure\(nombre, desde, hasta\)/);
  assert.ok(
    modal.indexOf('marcarModal("recibo:modal:inicio")') <
      modal.indexOf('marcarModal("recibo:blob:listo")'),
  );
});

test("ventas/nueva: las cuatro marcas de confirmarVenta están dentro de la función y en orden", () => {
  const desde = venta.indexOf("const confirmarVenta = async () => {");
  const hasta = venta.indexOf("const etiquetaCuotas", desde);
  assert.ok(desde >= 0 && hasta > desde);
  const fn = venta.slice(desde, hasta);

  const marcas = [
    "venta:confirmar:inicio",
    "venta:local:fin",
    "venta:reservas:fin",
    "venta:recibo:set",
  ];
  const indices = marcas.map((marca) => fn.indexOf(`marcarVenta("${marca}")`));
  for (let i = 0; i < marcas.length; i += 1) {
    assert.ok(indices[i] >= 0, `falta la marca ${marcas[i]} dentro de confirmarVenta`);
    if (i > 0) assert.ok(indices[i] > indices[i - 1], `${marcas[i]} debe ir después`);
  }
  // guardado → reservas → setReciboVenta (el recibo se dispara al final).
  assert.ok(fn.indexOf('marcarVenta("venta:local:fin")') > fn.indexOf("await crearVentaACreditoLocal"));
  assert.ok(fn.indexOf('marcarVenta("venta:recibo:set")') < fn.indexOf("setReciboVenta(datosBoleta)"));
});

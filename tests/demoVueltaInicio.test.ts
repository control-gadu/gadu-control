import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const page = leer("src/app/demo/page.tsx");
const panel = leer("src/components/demo/demo-panel.tsx");
const catalogo = leer("src/components/demo/demo-catalogo.tsx");
const consulta = leer("src/components/demo/demo-consulta.tsx");
const data = leer("src/lib/demoData.ts");

test("/demo muestra Pro con el mismo criterio de cupo vigente que /inicio", () => {
  assert.match(page, /import \{ cargarContadorPro \} from "@\/lib\/contadorProServidor";/);
  assert.match(page, /import \{ precioMensualPro \} from "@\/lib\/planProLanding";/);
  assert.match(page, /cargarContadorPro\(\),/);
  assert.match(
    page,
    /const precioPro = planPro \? precioMensualPro\(contador, planPro\) : null;/,
  );
  assert.match(page, /formatMoney\(precioPro \?\? planPro\.precioArs\)\}/);
  assert.doesNotMatch(
    page,
    /Después, Pro desde\s*\{formatMoney\(planPro\.precioArs\)\}/,
  );
  assert.match(page, /Cupo \{contador\.siguienteCupo\} · \{contador\.tramoEtiqueta\}/);
  assert.match(page, /Tarifa estándar/);
});

test("/demo vuelve a /inicio#precios conservando ?origen=turnos", () => {
  assert.match(page, /searchParams\?: Promise<Record</);
  assert.match(page, /const nextBruto = primerValor\(consulta\.next\);/);
  assert.match(
    page,
    /normalizarOrigenGadu\(primerValor\(consulta\.origen\)\) \?\?\s+origenDeBusqueda\(nextBruto \?\? ""\)/,
  );
  assert.match(page, /destinoDeIngreso\(nextBruto\)/);
  assert.match(
    page,
    /normalizarCodigoReferidoNegocio\(primerValor\(consulta\.ref\)\)/,
  );
  assert.match(page, /contextoRegistro\.set\("origen", origen\)/);
  assert.match(page, /contextoRegistro\.set\("next", nextSeguro\)/);
  assert.match(page, /contextoRegistro\.set\("ref", ref\)/);
  assert.match(page, /const hrefConOrigen = \(ruta: string\) =>/);
  assert.match(page, /rutaConOrigen\(ruta, origen\)/);
  assert.match(page, /const inicioHref = hrefConOrigen\("\/inicio"\);/);
  assert.match(page, /const preciosHref = hrefConOrigen\("\/inicio#precios"\);/);
  assert.equal((page.match(/href=\{preciosHref\}/g) ?? []).length, 1);
  assert.match(page, /Volver a los planes/);
  assert.doesNotMatch(page, /Ver los planes/);
  assert.match(page, /href=\{inicioHref\}/);
  assert.match(page, /href=\{loginHref\}/);
  assert.match(page, /href=\{registroHref\}/);
  assert.match(
    page,
    /<DemoPanel\s+demoPublicado=\{demoPublicado\}\s+registroHref=\{registroHref\}\s*\/>/,
  );
  assert.match(page, /etiquetaOrigen\(origen\)/);
  assert.doesNotMatch(page, /href="\/(?:inicio|login|registro)/);
  assert.match(panel, /registroHref\?: string;/);
  assert.match(panel, /registroHref = "\/registro"/);
  assert.match(panel, /href=\{registroHref\}/);
  assert.match(page, /hrefConOrigen\("\/terminos"\)/);
});

test("/demo unifica sus CTA a Crear mi cuenta gratis", () => {
  assert.equal((page.match(/Crear mi cuenta gratis/g) ?? []).length, 2);
  assert.match(panel, /Crear mi cuenta gratis/);
  assert.doesNotMatch(page, /Empezar gratis/);
  assert.doesNotMatch(panel, /Empezar gratis/);
});

test("/demo encuadra la vista y cierra con CTA a registro", () => {
  assert.match(page, /Probá la caja\./);
  assert.match(page, /Desde adentro\./);
  assert.match(page, /Catálogo, ventas y cierre en dos toques\./);
  assert.match(page, /src="\/inicio\/capturas\/demo-ventas-390x520\.png"/);
  assert.match(page, /Crear mi cuenta gratis/);
  assert.doesNotMatch(page, /0% comisión|comisión por venta/);
});

test("la demo mantiene las fotos rotuladas y el tono neutral", () => {
  assert.match(page, /Demo para comercios/);
  assert.match(page, /Solo lectura · fotos y datos de ejemplo/);
  assert.match(page, /Probá la caja\./);
  assert.match(page, /Desde adentro\./);
  assert.match(page, /Probá el catálogo como cliente/);
  assert.match(panel, /Fotos y datos de ejemplo/);
  assert.match(catalogo, /function FotoDemo\(\)/);
  assert.ok((catalogo.match(/<FotoDemo \/>/g) ?? []).length >= 3);
  assert.match(consulta, /Fotos y datos de ejemplo/);
  assert.match(consulta, /Foto demo: \$\{item\.producto\.nombre\}/);
  for (const fuente of [page, panel, catalogo, consulta, data]) {
    assert.doesNotMatch(fuente, /boutique|clienta/i);
  }
});

test("la demo no agrega features excluidas", () => {
  for (const fuente of [page, panel, catalogo, consulta, data]) {
    assert.doesNotMatch(
      fuente,
      /prueba\s+Pro|100\s+productos|pausa|garant[ií]a|devoluci[oó]n/i,
    );
  }
});

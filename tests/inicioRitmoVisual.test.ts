import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const demo = leer("src/components/landing/demo-pago-inicio.tsx");

test("el nuevo sistema visual usa la paleta y las fuentes de la referencia", () => {
  for (const color of ["#f7f8f4", "#10251e", "#d8f36a", "#176b4e", "#ffbd59"]) {
    assert.ok(inicio.includes(color), color);
  }
  assert.match(inicio, /from "next\/font\/google"/);
  assert.match(inicio, /Manrope\(/);
  assert.match(inicio, /DM_Sans\(/);
  assert.match(inicio, /"--font-display": "var\(--font-manrope\)"/);
  assert.match(inicio, /"--font-sans": "var\(--font-dm-sans\)"/);
});

test("un solo bloque oscuro (hero); el resto baja el contraste", () => {
  assert.match(inicio, /<section className="relative overflow-hidden bg-\[#10251e\]/);
  assert.equal((inicio.match(/<section[^>]*bg-\[#10251e\]/g) ?? []).length, 1);
  assert.match(inicio, /className="bg-\[#d8f36a\] py-4 text-\[#10251e\]"/);
  const precios = inicio.slice(inicio.indexOf('id="precios"'), inicio.indexOf("<DemoPagoInicio"));
  assert.doesNotMatch(precios, /bg-\[#10251e\]/);
  const cierre = inicio.slice(
    inicio.indexOf('id="cierre"'),
    inicio.indexOf("</section>", inicio.indexOf('id="cierre"')),
  );
  assert.match(cierre, /bg-\[#edf4e9\]/);
  assert.doesNotMatch(cierre, /bg-\[#d8f36a\]/);
  assert.match(inicio, /sticky top-0 z-40/);
});

test("secciones intermedias sin cajas pesadas y seguridad resumida con detalle plegado", () => {
  const funciones = inicio.slice(
    inicio.indexOf('id="funciones"'),
    inicio.indexOf('id="seguridad"'),
  );
  assert.doesNotMatch(funciones, /bg-\[#10251e\]|rounded-\[24px\]|shadow-\[/);

  const seguridad = inicio.slice(
    inicio.indexOf('id="seguridad"'),
    inicio.indexOf('id="precios"'),
  );
  const abre = seguridad.indexOf("<details");
  const cierra = seguridad.indexOf("</details>");
  assert.ok(abre > 0 && cierra > abre);
  const resumen = seguridad.slice(0, abre);
  const detalle = seguridad.slice(abre, cierra);
  assert.match(resumen, /Cerrá la caja con números que cuadran/);
  assert.match(resumen, /soporte entra solo con tu aprobación/);
  assert.doesNotMatch(
    resumen,
    /IndexedDB|Bóveda|segundo factor|Registro de Accesos|solo en escritura|15 minutos/,
  );
  assert.match(detalle, /aria-label="Prueba real verificable"/);
  assert.match(detalle, /IndexedDB no está cifrada/i);
  assert.match(detalle, /Bóveda/);
  assert.match(detalle, /segundo factor/);
  assert.match(detalle, /solo en escritura/i);
});

test("las tarjetas de precios son claras, sin sombra ni elevación extra", () => {
  const precios = inicio.slice(
    inicio.indexOf('id="precios"'),
    inicio.indexOf("<DemoPagoInicio"),
  );
  assert.doesNotMatch(precios, /shadow-\[|lg:-translate-y-2|rounded-\[23px\]/);
  assert.match(precios, /border-\[#b8cf63\] bg-\[#f8fbe9\]/);
  assert.match(precios, /flex flex-col rounded-\[20px\] border bg-white/);
  assert.match(precios, /Cupo \{contador\.siguienteCupo\} · \{contador\.tramoEtiqueta\}/);
  assert.match(precios, /Tarifa estándar/);
});

test("tres dolores, cinco pasos y cuatro funciones en datos separados", () => {
  const dolencias = inicio.slice(
    inicio.indexOf("const DOLORES = ["),
    inicio.indexOf("const PASOS = ["),
  );
  assert.equal((dolencias.match(/\n    numero: "/g) ?? []).length, 3);
  for (const titulo of [
    "¿Quién debe y cuánto?",
    "¿Dónde está la mercadería?",
    "¿Por qué no cierra la caja?",
  ]) {
    assert.ok(dolencias.includes(titulo), titulo);
  }
  assert.match(inicio, /GADU junta todo en una sola libreta digital/);

  const pasos = inicio.slice(
    inicio.indexOf("const PASOS = ["),
    inicio.indexOf("const FUNCIONES = ["),
  );
  assert.equal((pasos.match(/\n    titulo: "/g) ?? []).length, 5);
  for (const titulo of ["Cargás", "Publicás", "Compartís", "Cobrás", "Cerrás"]) {
    assert.ok(pasos.includes(`titulo: "${titulo}"`), titulo);
  }

  const funciones = inicio.slice(
    inicio.indexOf("const FUNCIONES = ["),
    inicio.indexOf("function Etiqueta("),
  );
  assert.equal((funciones.match(/\n    id: "/g) ?? []).length, 4);
  for (const nombre of ["Venta", "Cobros", "Equipo", "Stock"]) {
    assert.ok(funciones.includes(`nombre: "${nombre}"`), nombre);
  }
  assert.doesNotMatch(funciones, /oscura:/);
});

test("la demo de contado/cuotas reemplaza al mostrador anterior", () => {
  assert.match(demo, /"use client";/);
  assert.match(demo, /useState<"contado" \| "cuotas">\("contado"\)/);
  assert.match(demo, /setMostrarMensaje\(false\)/);
  assert.match(demo, /setMostrarMensaje\(true\)/);
  assert.match(demo, /Total financiado/);
  assert.match(demo, /Los importes son ficticios/);
  assert.match(demo, /motion-reduce:transition-none/);
  assert.doesNotMatch(inicio, /MostradorVivo|BuscadorPlan|ModoOffline|SelectorRubro/);
  assert.doesNotMatch(inicio, /ACTOS\.map|ESCENAS_DIA/);
});

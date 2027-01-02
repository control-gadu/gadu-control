import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const fuentes = leer("src/lib/fonts.ts");
const demo = leer("src/components/landing/demo-pago-inicio.tsx");

test("identidad Bullion: marfil, pino, oro, noche y fuentes locales", () => {
  for (const color of ["#f7f6f2", "#121f1a", "#0f2e26", "#184237", "#0b1311", "#c9a45c"]) {
    assert.ok(inicio.includes(color), color);
  }
  for (const obsoleto of [
    "#2d4fe3",
    "#233fb1",
    "#e7e9f3",
    "#0f1e2e",
    "#d8f36a",
    "#f4efe4",
    "#14251f",
    "#ff5a36",
    "#d94726",
    "#0c5c46",
    "#08402f",
    "#e4eee7",
  ]) {
    assert.ok(!inicio.includes(obsoleto), `${obsoleto} no debería seguir en la landing`);
  }
  assert.match(inicio, /import \{ displayFont, sansFont \} from "@\/lib\/fonts";/);
  assert.match(inicio, /displayFont\.variable/);
  assert.match(inicio, /sansFont\.variable/);
  assert.match(fuentes, /Fraunces-Variable\.woff2/);
  assert.match(fuentes, /InstrumentSans-Variable\.woff2/);
  assert.doesNotMatch(inicio, /next\/font\/google|Manrope\(|DM_Sans\(/);
});

test("alternancia de bandas: hero noche, transición a papel, cierre noche", () => {
  assert.match(
    inicio,
    /<section className="relative overflow-hidden bg-\[#0b1311\] text-\[#f7f6f2\]/,
  );
  assert.match(
    inicio,
    /id="como-funciona"[\s\S]{0,160}rounded-t-\[30px\] bg-\[#f7f6f2\]/,
  );
  assert.match(
    inicio,
    /id="precios"\s+className="scroll-mt-24 bg-\[#f7f6f2\]/,
  );
  const cierre = inicio.slice(
    inicio.indexOf('id="cierre"'),
    inicio.indexOf("</section>", inicio.indexOf('id="cierre"')),
  );
  assert.match(cierre, /bg-\[#0b1311\]/);
  assert.match(inicio, /sticky top-0 z-40/);
});

test("la oferta tiene un Pro destacado en tinta y CTA alineado", () => {
  const precios = inicio.slice(
    inicio.indexOf('id="precios"'),
    inicio.indexOf('id="seguridad"'),
  );
  assert.match(precios, /grid items-stretch gap-5 lg:grid-cols-3/);
  assert.match(precios, /bg-\[#0f2e26\] text-\[#f7f6f2\]/);
  assert.match(precios, /tono=\{esDestacado \? "claro" : "principal"\}/);
  assert.match(precios, /mt-auto w-full/);
  assert.match(precios, /Cupo \{contador\.siguienteCupo\} · \{contador\.tramoEtiqueta\}/);
  assert.match(precios, /Tarifa estándar/);
});

test("la seguridad queda en dos líneas criollas y el detalle técnico se pliega", () => {
  const seguridad = inicio.slice(
    inicio.indexOf('id="seguridad"'),
    inicio.indexOf('id="preguntas"'),
  );
  const abre = seguridad.indexOf("<details");
  const cierra = seguridad.indexOf("</details>");
  assert.ok(abre > 0 && cierra > abre);
  const resumen = seguridad.slice(0, abre);
  const detalle = seguridad.slice(abre, cierra);

  assert.match(resumen, /Tu información es tuya\. Punto\./);
  assert.match(resumen, /Cerrá la caja con números que cuadran/);
  assert.match(
    resumen,
    /Cada negocio ve solo lo suyo\. El soporte entra solo con tu\s+aprobación y queda registrado\./,
  );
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

test("tres resultados claros reemplazan la densidad anterior", () => {
  for (const frase of [
    "Lo que vendiste, quién te debe",
    "y cuánto te queda.",
    "Todo vendido.",
    "Todo cobrado.",
    "Todo cuadrado.",
    "Catálogo, ofertas, cuotas y tu link de venta listo para compartir.",
  ]) {
    assert.ok(inicio.includes(frase), frase);
  }
  assert.match(inicio, /id="funciones" className="mt-8 grid border-y/);
  assert.doesNotMatch(inicio, /const ANTES_DESPUES = \[/);
  assert.doesNotMatch(inicio, /const PASOS = \[/);
  assert.doesNotMatch(inicio, /const FUNCIONES = \[/);
});

test("la demo suma producto con imagen y mantiene contado/cuotas", () => {
  assert.match(demo, /"use client";/);
  assert.match(demo, /import Image from "next\/image";/);
  assert.match(demo, /producto\.imagen/);
  assert.match(demo, /useState<"contado" \| "cuotas">\("contado"\)/);
  assert.match(demo, /setMostrarMensaje\(false\)/);
  assert.match(demo, /setMostrarMensaje\(true\)/);
  assert.match(demo, /Total financiado/);
  assert.match(demo, /Los importes son ficticios/);
  assert.match(demo, /motion-reduce:transition-none/);
  assert.match(demo, /Así llega a tu WhatsApp/);
  assert.doesNotMatch(inicio, /MostradorVivo|BuscadorPlan|ModoOffline|SelectorRubro/);
  assert.doesNotMatch(inicio, /ACTOS\.map|ESCENAS_DIA/);
});

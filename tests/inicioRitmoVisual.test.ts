import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const fuentes = leer("src/lib/fonts.ts");
const demo = leer("src/components/landing/demo-pago-inicio.tsx");

test("identidad editorial Azul Libreta: papel, tinta, cobalto, ámbar y fuentes locales", () => {
  for (const color of ["#f4f1e9", "#191712", "#2d4fe3", "#233fb1", "#e7e9f3", "#f6e9ce"]) {
    assert.ok(inicio.includes(color), color);
  }
  for (const obsoleto of [
    "#f4efe4",
    "#14251f",
    "#ff5a36",
    "#d8f36a",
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

test("alternancia de bandas: hero papel, método azul, cierre azul", () => {
  assert.match(inicio, /<section className="relative overflow-hidden bg-\[#f4f1e9\]/);
  assert.match(
    inicio,
    /id="como-funciona"[\s\S]{0,160}bg-\[#233fb1\] py-16 text-\[#f4f1e9\]/,
  );
  assert.match(
    inicio,
    /id="precios"\s+className="scroll-mt-24 bg-\[#f4f1e9\]/,
  );
  const cierre = inicio.slice(
    inicio.indexOf('id="cierre"'),
    inicio.indexOf("</section>", inicio.indexOf('id="cierre"')),
  );
  assert.match(cierre, /bg-\[#233fb1\]/);
  assert.match(inicio, /sticky top-0 z-40/);
});

test("la oferta tiene un Pro destacado en tinta y CTA alineado", () => {
  const precios = inicio.slice(
    inicio.indexOf('id="precios"'),
    inicio.indexOf('id="seguridad"'),
  );
  assert.match(precios, /grid items-stretch gap-5 lg:grid-cols-3/);
  assert.match(precios, /bg-\[#233fb1\] text-\[#f4f1e9\]/);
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

test("cuatro antes/después, cinco pasos y cuatro funciones en datos separados", () => {
  const problema = inicio.slice(
    inicio.indexOf("const ANTES_DESPUES = ["),
    inicio.indexOf("const PASOS = ["),
  );
  assert.equal((problema.match(/\n    antes: "/g) ?? []).length, 4);
  for (const frase of [
    "Buscás la cuota entre cuadernos y mensajes.",
    "Tu catálogo está perdido entre chats.",
    "La caja no cuadra y no sabés por qué.",
  ]) {
    assert.ok(problema.includes(frase), frase);
  }
  assert.match(inicio, /Dejá de perseguir\./);
  assert.match(inicio, /Empezá a vender\./);
  assert.match(inicio, /La ficha del cliente te dice cuánto debe y qué venció\./);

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
    inicio.indexOf("const ICONO_FUNCION ="),
  );
  assert.equal((funciones.match(/\n    id: "/g) ?? []).length, 4);
  for (const nombre of ["Venta", "Cobros", "Equipo", "Stock"]) {
    assert.ok(funciones.includes(`nombre: "${nombre}"`), nombre);
  }
  assert.match(inicio, /venta: ShoppingBag/);
  assert.match(inicio, /cobros: Wallet/);
  assert.match(inicio, /equipo: UsersRound/);
  assert.match(inicio, /stock: PackageCheck/);
  assert.match(inicio, /lg:col-span-7/);
  assert.match(inicio, /lg:col-span-5/);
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

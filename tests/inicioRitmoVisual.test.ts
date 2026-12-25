import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const mostrador = leer("src/components/landing/mostrador-vivo.tsx");
const modoOffline = leer("src/components/landing/modo-offline.tsx");
const planes = leer("src/components/landing/planes-landing.tsx");

test("el nuevo hero y los componentes no reintroducen blur ni gradientes", () => {
  for (const fuente of [inicio, mostrador, modoOffline]) {
    assert.doesNotMatch(fuente, /backdrop-blur|bg-gradient|glassmorphism/i);
  }
  assert.doesNotMatch(inicio, /shadow-paper|data-neu="on"/);
});

test("las bandas oscuras son sólo los cuatro momentos, Seguridad y el cierre", () => {
  const escenas = inicio.slice(
    inicio.indexOf("{/* CUATRO MOMENTOS"),
    inicio.indexOf("{/* CÓMO FUNCIONA"),
  );
  const seguridad = inicio.slice(
    inicio.indexOf('id="seguridad"'),
    inicio.indexOf("{/* MERCADERÍA"),
  );
  const cierre = inicio.slice(
    inicio.indexOf("{/* CIERRE"),
    inicio.indexOf("{/* FOOTER"),
  );
  assert.match(escenas, /bg-accent-ink/);
  assert.match(seguridad, /bg-ink/);
  assert.match(seguridad, /text-paper/);
  assert.match(seguridad, /PRUEBAS_HERO\.map/);
  assert.match(cierre, /bg-ink/);
  assert.match(cierre, /text-paper/);
  assert.equal((inicio.match(/\bbg-ink\b/g) ?? []).length, 2);
});

test("cuatro momentos bajo Lo conocés de memoria", () => {
  const escenas = inicio.slice(
    inicio.indexOf("{/* CUATRO MOMENTOS"),
    inicio.indexOf("{/* CÓMO FUNCIONA"),
  );
  assert.match(escenas, /id="escenas"/);
  assert.match(escenas, /Lo conocés de memoria\./);
  assert.match(escenas, /Cuatro escenas ilustrativas/);
  assert.match(escenas, /\{ESCENAS_DIA\.map\(\(escena\) => \(/);

  const datos = inicio.slice(
    inicio.indexOf("const ESCENAS_DIA = ["),
    inicio.indexOf("const ACTOS = ["),
  );
  assert.equal((datos.match(/\n    hora: "/g) ?? []).length, 4);
  for (const hora of ["09:20", "12:10", "17:30", "20:10"]) {
    assert.match(datos, new RegExp(hora.replace(":", "\\:")));
  }
  assert.equal((datos.match(/\n    dicho: "/g) ?? []).length, 4);
});

test("tres actos en #como-funciona: Vendé, Cobrá y Cerrá la caja", () => {
  const como = inicio.slice(
    inicio.indexOf("{/* CÓMO FUNCIONA"),
    inicio.indexOf("{/* PLAN FINDER + DETALLE"),
  );
  assert.match(como, /\{ACTOS\.map\(\(acto, indice\) => \(/);
  assert.match(como, /id="como-funciona"/);
  assert.match(como, /Una libreta\. Tres momentos\./);

  const datos = inicio.slice(
    inicio.indexOf("const ACTOS = ["),
    inicio.indexOf("const CAPACIDADES_INCLUIDAS"),
  );
  assert.equal((datos.match(/\n    numero: "/g) ?? []).length, 3);
  for (const verbo of ["Vendé.", "Cobrá.", "Cerrá la caja."]) {
    assert.match(datos, new RegExp(verbo.replace(".", "\\.")));
  }
  assert.doesNotMatch(inicio, /PASOS\.map|Tres PROFUNDIDADES|profundidades-titulo/);
  assert.doesNotMatch(inicio, /Tres cosas que un anotador no puede hacer/);
});

test("las cuatro objeciones están y el toggle offline vive en su isla cliente", () => {
  const objeciones = inicio.slice(
    inicio.indexOf("{/* OBJECIONES"),
    inicio.indexOf("{/* EVIDENCIA EXTENDIDA"),
  );
  assert.match(objeciones, /id="objeciones"/);
  assert.match(objeciones, /<ModoOffline \/>/);
  assert.match(objeciones, /no lee tu WhatsApp ni responde por vos/);
  assert.match(objeciones, /No hay una pausa autogestionada/);
  assert.match(objeciones, /Bajar de Premium a Pro no se hace desde el pago/);
  assert.match(objeciones, /¿Preferís que lo carguemos nosotros\?/);
  assert.match(objeciones, /No tiene precio fijo ni\s+plazo prometido en la app/);
  assert.match(objeciones, /data-carga-plegable="true"/);
  assert.match(objeciones, /id="carga-catalogo"/);
  assert.match(objeciones, /SolicitudCatalogoModal/);
  assert.equal(
    (inicio.match(/<details\s+data-carga-plegable="true"[\s\S]*?<\/details>/) ?? [null]).length,
    1,
  );

  assert.match(modoOffline, /"use client";/);
  assert.match(modoOffline, /aria-pressed=\{sinSenal\}/);
  assert.match(modoOffline, /hasta 7 días/);
  assert.match(modoOffline, /Los datos locales no están cifrados/);
  assert.match(modoOffline, /Planes, soporte, administración y catálogo público/);
  assert.match(modoOffline, /Con señal/);
  assert.match(modoOffline, /Sin señal/);

  assert.ok(
    inicio.indexOf('id="ecosistema-titulo"') > inicio.indexOf('id="preguntas"'),
    "Ecosistema GADU debe quedar después de la FAQ",
  );
  assert.ok(
    inicio.indexOf('id="ecosistema-titulo"') < inicio.indexOf("{/* VIDEO"),
    "Ecosistema GADU sigue siendo una referencia secundaria antes del video",
  );
});

test("los planes son columnas planas con Pro destacado y capacidades compartidas", () => {
  assert.doesNotMatch(planes, /plan-card-forward|neu-raised|shadow-paper/);
  assert.match(planes, /border-t-2/);
  assert.match(planes, /border-accent bg-accent-soft\/25/);
  assert.match(planes, /Todos los planes incluyen/);
  assert.equal((planes.match(/\{capacidades\.map\(\(capacidad\) => \(/g) ?? []).length, 1);
});

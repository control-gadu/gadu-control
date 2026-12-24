import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const selector = leer("src/components/landing/selector-rubro.tsx");
const planes = leer("src/components/landing/planes-landing.tsx");

const TAMANOS = [
  "text-display",
  "text-title",
  "text-h2",
  "text-body",
  "text-sm",
] as const;

function tamanosDe(fuente: string): string[] {
  return [
    ...new Set(
      fuente.match(
        /\b(?:[a-z]+:)?text-(?:display-sm|display|title|h2|body|sm|xs|base|lg|xl|2xl|3xl|4xl|micro|\[[^\]]+\])/g,
      ) ?? [],
    ),
  ];
}

test("/inicio usa exactamente cinco escalas tipográficas, sin 11px ni text-xs", () => {
  assert.deepEqual(tamanosDe(inicio).sort(), [...TAMANOS].sort());
  assert.doesNotMatch(inicio, /eyebrow/);
  for (const fuente of [selector, planes]) {
    for (const tamano of tamanosDe(fuente)) {
      assert.ok(
        (TAMANOS as readonly string[]).includes(tamano),
        `${tamano} fuera de la escala`,
      );
    }
  }
});

test("/inicio queda sin shadow-paper ni data-neu; Seguridad es el único bloque oscuro", () => {
  assert.ok((inicio.match(/shadow-paper/g) ?? []).length <= 3);
  assert.doesNotMatch(inicio, /data-neu="on"/);
  assert.equal((inicio.match(/\bbg-ink\b/g) ?? []).length, 1);
  const seguridad = inicio.slice(
    inicio.indexOf('id="seguridad"'),
    inicio.indexOf("{/* MERCADERÍA"),
  );
  assert.match(seguridad, /bg-ink/);
  assert.match(seguridad, /text-paper/);
  assert.match(seguridad, /PRUEBAS_HERO\.map/);
});

test("cuatro escenas cotidianas bajo El costo diario de no ordenar", () => {
  const escenas = inicio.slice(
    inicio.indexOf("{/* ESCENAS COTIDIANAS"),
    inicio.indexOf("{/* TRES MOMENTOS"),
  );
  assert.match(escenas, /id="escenas"/);
  assert.match(escenas, /El costo diario de no ordenar\./);
  assert.match(escenas, /Cuatro escenas ilustrativas/);
  assert.equal(
    (escenas.match(/<li className="grid gap-2 border-b border-line py-5/g) ??
      []).length,
    4,
  );
  for (const hora of ["09:20", "12:10", "17:30", "20:10"]) {
    assert.match(escenas, new RegExp(hora.replace(":", "\\:")));
  }
  assert.doesNotMatch(escenas, /rounded-|bg-surface|shadow-paper/);
});

test("tres momentos en #como-funciona, sin las viejas profundidades", () => {
  const como = inicio.slice(
    inicio.indexOf('id="como-funciona"'),
    inicio.indexOf("{/* SEGURIDAD Y SOPORTE"),
  );
  assert.match(como, /\{MOMENTOS\.map\(\(momento\) => \(/);
  assert.match(como, /border-t border-line pt-3/);
  const datos = inicio.slice(
    inicio.indexOf("const MOMENTOS:"),
    inicio.indexOf("const CAPACIDADES_INCLUIDAS"),
  );
  assert.equal((datos.match(/\n    titulo: "/g) ?? []).length, 3);
  for (const titulo of [
    "Organizá catálogo y stock",
    "Registrá ventas y cuotas",
    "Mirá el stock y controlá el cierre",
  ]) {
    assert.match(datos, new RegExp(titulo));
  }
  assert.doesNotMatch(inicio, /PASOS\.map|Tres PROFUNDIDADES|profundidades-titulo/);
  assert.doesNotMatch(inicio, /Tres cosas que un anotador no puede hacer/);
});

test("las cuatro objeciones son visibles y Ecosistema GADU queda como referencia secundaria", () => {
  const objeciones = inicio.slice(
    inicio.indexOf("{/* OBJECIONES"),
    inicio.indexOf("{/* FREEMIUM"),
  );
  assert.match(objeciones, /id="objeciones"/);
  assert.match(objeciones, /hasta 7 días/);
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

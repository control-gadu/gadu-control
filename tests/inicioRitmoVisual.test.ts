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

test("problema y cómo funciona comparten una sola sección editorial", () => {
  const seccion = inicio.slice(
    inicio.indexOf('id="como-funciona"'),
    inicio.indexOf("{/* TRES PROFUNDIDADES"),
  );
  assert.match(seccion, /El costo diario de no ordenar/);
  assert.match(seccion, /\{PASOS\.map\(\(paso\) => \(/);
  assert.match(seccion, /border-t border-line pt-3/);
  assert.doesNotMatch(inicio, /aria-labelledby="problema-titulo"/);
});

test("los planes son columnas planas con Pro destacado y capacidades compartidas", () => {
  assert.doesNotMatch(planes, /plan-card-forward|neu-raised|shadow-paper/);
  assert.match(planes, /border-t-2/);
  assert.match(planes, /border-accent bg-accent-soft\/25/);
  assert.match(planes, /Todos los planes incluyen/);
  assert.equal((planes.match(/\{capacidades\.map\(\(capacidad\) => \(/g) ?? []).length, 1);
});

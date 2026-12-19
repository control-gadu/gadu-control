import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  construirSerieMrr,
  conversionTrial,
  importeCompacto,
  negociosPagosActivos,
  variacionSerie,
} from "../src/components/superadmin/overview/serie.ts";

test("la serie de MRR tiene 12 puntos y termina en el MRR real", () => {
  const { puntos, demo } = construirSerieMrr(4500);
  assert.equal(puntos.length, 12);
  assert.equal(puntos[puntos.length - 1]?.valor, 4500);
  assert.equal(demo, false);
  assert.ok(puntos[0]!.valor < puntos[puntos.length - 1]!.valor);
});

test("sin MRR, la serie se marca como demo y no queda vacía", () => {
  const { puntos, demo } = construirSerieMrr(0);
  assert.equal(demo, true);
  assert.equal(puntos.length, 12);
  assert.ok(puntos.every((punto) => punto.valor > 0));
});

test("conversión trial y variación se calculan sin dividir por cero", () => {
  assert.equal(conversionTrial(6, 4), 60);
  assert.equal(conversionTrial(0, 0), 0);
  assert.equal(conversionTrial(0, 5), 0);
  assert.equal(variacionSerie([]), 0);
  assert.equal(
    variacionSerie([
      { etiqueta: "Ene", valor: 100 },
      { etiqueta: "Feb", valor: 150 },
    ]),
    50,
  );
});

test("conversión trial excluye Freemium del numerador y denominador", () => {
  const planes = [
    { nombre: "Freemium", precioUsd: 0, negocios: 100 },
    { nombre: "Pro", precioUsd: 35000, negocios: 5 },
    { nombre: "Premium", precioUsd: 70000, negocios: 2 },
  ];

  assert.equal(negociosPagosActivos(planes), 7);
  // 7 pagos / (7 pagos + 1 trial) = 87.5 -> 88; los 100 Freemium no suman.
  assert.equal(conversionTrial(negociosPagosActivos(planes), 1), 88);
  assert.equal(conversionTrial(7, 3), 70);
  assert.equal(conversionTrial(Number.NaN, 5), 0);
});

test("el Command Center usa pagos activos y no negociosActivos totales", () => {
  const commandCenter = readFileSync(
    new URL(
      "../src/components/superadmin/overview/command-center.tsx",
      import.meta.url,
    ),
    "utf8",
  );

  assert.match(
    commandCenter,
    /const pagosActivos = negociosPagosActivos\(metricas\?\.planes \?\? \[\]\);/,
  );
  assert.match(commandCenter, /conversionTrial\(pagosActivos, trial\)/);
  assert.doesNotMatch(commandCenter, /conversionTrial\(activos, trial\)/);
  assert.match(commandCenter, /pagos \+ trial\) · sin Freemium/);
});

test("los importes del eje se abrevian", () => {
  assert.equal(importeCompacto(0), "$ 0");
  assert.equal(importeCompacto(950), "$ 950");
  assert.equal(importeCompacto(4500), "$ 5k");
  assert.equal(importeCompacto(1_200_000), "$ 1.2M");
});

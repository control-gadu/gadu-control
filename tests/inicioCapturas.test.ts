import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const inicio = readFileSync(
  new URL("../src/app/inicio/page.tsx", import.meta.url),
  "utf8",
);

const actos = inicio.slice(
  inicio.indexOf("const ACTOS = ["),
  inicio.indexOf("const CAPACIDADES_INCLUIDAS"),
);

test("las tres placas actuales son los actos de Vendé, Cobrá y Cerrá", () => {
  assert.ok(inicio.indexOf('id="escenas"') < inicio.indexOf('id="como-funciona"'));
  assert.ok(inicio.indexOf('id="como-funciona"') < inicio.indexOf('id="precios"'));
  assert.match(inicio, /id="como-funciona"/);
  assert.match(inicio, /\{ACTOS\.map\(\(acto, indice\) => \(/);
  assert.match(inicio, /Ejemplo · datos ficticios/);
  assert.equal((actos.match(/\n    numero: "/g) ?? []).length, 3);
  assert.deepEqual(
    [...actos.matchAll(/imagen: "([^"]+)"/g)].map((match) => match[1]),
    [
      "/inicio/capturas/demo-catalogo-390x520.png",
      "/inicio/capturas/demo-ventas-390x520.png",
      "/inicio/capturas/demo-caja-390x520.png",
    ],
  );
  const alts = [...actos.matchAll(/alt: "([^"]+)"/g)].map((match) => match[1]);
  assert.equal(alts.length, 3);
  assert.ok(alts.every((alt) => alt.includes("demo de GADU Control")));
  assert.doesNotMatch(inicio, /docs\/capturas|Paula M control|Couture Boutique|noviembre/i);
});

test("las placas son PNG reales 390×520 y los originales 390×844 siguen", () => {
  const fuentes = [...actos.matchAll(/imagen: "([^"]+)"/g)].map((match) => match[1]);

  for (const fuente of fuentes) {
    const archivo = new URL(`../public${fuente}`, import.meta.url);
    assert.ok(existsSync(archivo), `${fuente} debe existir`);
    const bytes = readFileSync(archivo);
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(bytes.readUInt32BE(16), 390);
    assert.equal(bytes.readUInt32BE(20), 520);
    assert.ok(bytes.length > 20_000, `${fuente} no puede ser un placeholder`);

    const original = new URL(
      `../public${fuente.replace("-390x520.png", "-390.png")}`,
      import.meta.url,
    );
    assert.ok(existsSync(original), "los originales de 390×844 deben conservarse");
    const originalBytes = readFileSync(original);
    assert.equal(originalBytes.readUInt32BE(16), 390);
    assert.equal(originalBytes.readUInt32BE(20), 844);
  }
});

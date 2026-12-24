import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const inicio = readFileSync(
  new URL("../src/app/inicio/page.tsx", import.meta.url),
  "utf8",
);

const capturas = inicio.slice(
  inicio.indexOf("{/* PRODUCTO REAL: CAPTURAS DE LA DEMO"),
  inicio.indexOf("{/* SEGURIDAD Y SOPORTE"),
);

test("las capturas actuales de la demo viven entre Tres momentos y Seguridad", () => {
  assert.match(capturas, /<section\s+id="capturas"/);
  assert.ok(inicio.indexOf('id="como-funciona"') < inicio.indexOf('id="capturas"'));
  assert.ok(inicio.indexOf('id="capturas"') < inicio.indexOf('id="seguridad"'));
  assert.equal((capturas.match(/<figure\b/g) ?? []).length, 3);
  assert.equal((capturas.match(/Ejemplo · datos ficticios/g) ?? []).length, 3);
  assert.doesNotMatch(
    capturas,
    /docs\/capturas|Paula M control|Couture Boutique|noviembre/i,
  );
});

test("las tres imágenes son archivos PNG reales de 390×844 y tienen alt", () => {
  const fuentes = [...capturas.matchAll(/src="(\/inicio\/capturas\/demo-[a-z]+-390\.png)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(fuentes, [
    "/inicio/capturas/demo-catalogo-390.png",
    "/inicio/capturas/demo-ventas-390.png",
    "/inicio/capturas/demo-caja-390.png",
  ]);
  assert.equal((capturas.match(/alt="[^"]*demo de GADU Control/g) ?? []).length, 3);

  for (const fuente of fuentes) {
    const archivo = new URL(`../public${fuente}`, import.meta.url);
    assert.ok(existsSync(archivo), `${fuente} debe existir`);
    const bytes = readFileSync(archivo);
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(bytes.readUInt32BE(16), 390);
    assert.equal(bytes.readUInt32BE(20), 844);
    assert.ok(bytes.length > 20_000, `${fuente} no puede ser un placeholder`);
  }
});

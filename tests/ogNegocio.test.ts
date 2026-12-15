import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("la landing prioriza el logo del negocio y tiene fallback OG absoluto", () => {
  const fuente = leer("src/app/[slug]/page.tsx");

  assert.match(
    fuente,
    /imagenParaCompartir\(\s*\[landing\.logoUrl, landing\.portadaUrl\]/,
  );
  assert.match(fuente, /urlPublica\(MARCA\.logoCompartir\)/);
  assert.match(
    fuente,
    /images: \[\s*\{\s*url: imagen,\s*alt: landing\.nombreNegocio,\s*\.\.\.\(imagenNegocio \? \{\} : \{ width: 1200, height: 630 \}\),\s*\},/,
  );
  assert.doesNotMatch(fuente, /images: imagen\s*\?/);
});

test("el catálogo prioriza el logo y usa fallback público", () => {
  const fuente = leer("src/app/catalogo/[slug]/page.tsx");

  assert.match(fuente, /\[negocio\.logo_url, \.\.\.visibles/);
  assert.match(fuente, /urlPublica\(MARCA\.logoCompartir\)/);
  assert.match(fuente, /images: \[\{ url: imagen, alt: `Catálogo de/);
});

test("la ficha de producto prioriza el logo y descarta data URLs", () => {
  const fuente = leer("src/app/catalogo/[slug]/[producto_slug]/page.tsx");

  assert.match(
    fuente,
    /\[negocio\.logo_url,\s*producto\.imagen_url,\s*producto\.imagenes\?\.\[0\]\]/,
  );
  assert.match(fuente, /urlPublica\(MARCA\.logoCompartir\)/);
  assert.match(fuente, /images: \[\{ url: imagen, alt: producto\.nombre \}\]/);
});

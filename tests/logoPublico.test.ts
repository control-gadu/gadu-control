import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("el logo del negocio se sube a Storage como URL pública", () => {
  const storage = leer("src/lib/storageNegocio.ts");
  const perfil = leer("src/app/perfil/page.tsx");

  assert.match(storage, /subirImagenProducto/);
  assert.match(storage, /PREFIJO_LOGO = "logo"/);
  assert.match(storage, /formato: "jpeg"/);
  assert.match(storage, /subirLogoNegocioDesdeDataUrl/);
  assert.match(storage, /esLogoPublico/);
  assert.match(perfil, /subirLogoNegocio\(archivo, negocio\.id\)/);
  assert.match(perfil, /data:image\//);
  assert.match(perfil, /URL HTTPS pública/);
});

test("la landing exige una URL compartible y medidas Open Graph", () => {
  const page = leer("src/app/[slug]/page.tsx");
  const helpers = leer("src/components/catalogo/helpers.ts");

  assert.match(page, /imagenParaCompartir/);
  assert.match(page, /width: 1200/);
  assert.match(page, /height: 630/);
  assert.match(page, /urlPublica\(MARCA\.logoCompartir\)/);
  assert.match(helpers, /data:image/);
});

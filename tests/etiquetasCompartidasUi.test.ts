import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const modal = readFileSync(
  new URL("../src/components/productos/NuevoProductoModal.tsx", import.meta.url),
  "utf8",
);
const nube = readFileSync(
  new URL("../src/lib/etiquetasComercialesNube.ts", import.meta.url),
  "utf8",
);

test("el editor carga y sugiere etiquetas compartidas sin datalist", () => {
  assert.match(modal, /listarEtiquetasComerciales/);
  assert.match(modal, /etiquetasSugeridasDeProductos/);
  assert.match(modal, /combinarSugerenciasEtiquetas/);
  assert.match(modal, /Sugerencias compartidas/);
  assert.match(modal, /agregarEtiquetaSugerida/);
  assert.doesNotMatch(modal, /<datalist/);
});

test("las sugerencias usan la RPC de la migración", () => {
  assert.match(nube, /etiquetas_comerciales_listar/);
  assert.match(nube, /normalizarSugerenciasEtiquetas/);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  combinarSugerenciasEtiquetas,
  etiquetasSugeridasDeProductos,
  normalizarSugerenciasEtiquetas,
} from "../src/lib/etiquetasComerciales.ts";

test("normaliza sugerencias compartidas y excluye base e internas", () => {
  assert.deepEqual(
    normalizarSugerenciasEtiquetas([
      "Nuevo",
      "EDICIÓN LIMITADA",
      "temporada",
      "ocasion:navidad",
      "edición limitada",
      "regalo corporativo",
    ]),
    ["edición limitada", "regalo corporativo"],
  );
});

test("compara sugerencias sin duplicar las ya elegidas", () => {
  assert.deepEqual(
    combinarSugerenciasEtiquetas(
      ["Edición limitada", "regalo corporativo", "nuevo"],
      ["edición limitada"],
    ),
    ["regalo corporativo"],
  );
});

test("filtra sugerencias por el texto escrito", () => {
  assert.deepEqual(
    combinarSugerenciasEtiquetas(
      ["edición limitada", "regalo corporativo", "otra cosa"],
      [],
      "EDICIÓN",
    ),
    ["edición limitada"],
  );
});

test("toma respaldo local de las etiquetas de los productos", () => {
  assert.deepEqual(
    etiquetasSugeridasDeProductos([
      { etiquetas: ["nuevo", "edición limitada"] },
      { etiquetas: ["ocasion:navidad", "REGALO CORPORATIVO"] },
      {},
    ]),
    ["edición limitada", "regalo corporativo"],
  );
});

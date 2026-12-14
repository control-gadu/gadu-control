import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  esProductoOcultoVigente,
  filtrarProductosPorVista,
} from "../src/lib/producto.ts";

/**
 * P2 — Ocultos fuera de la vista principal.
 * `oculto_hasta` vencido vuelve a publicados; un producto oculto no se mezcla
 * con la papelera ni con los pausados.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const pagina = leer("src/app/productos/page.tsx");

const productos = [
  { id: "visible", nombre: "Visible", activo: true },
  { id: "oculto", nombre: "Oculto", activo: true, oculto: true },
  {
    id: "oculto-hasta",
    nombre: "Oculto hasta",
    activo: true,
    oculto: true,
    oculto_hasta: "2026-12-31",
  },
  {
    id: "vencido",
    nombre: "Vencido",
    activo: true,
    oculto: true,
    oculto_hasta: "2026-12-01",
  },
];

test("un oculto vencido vuelve a publicados y uno vigente permanece oculto", () => {
  assert.equal(esProductoOcultoVigente({ oculto: true }, "2026-12-14"), true);
  assert.equal(
    esProductoOcultoVigente(
      { oculto: true, oculto_hasta: "2026-12-31" },
      "2026-12-14",
    ),
    true,
  );
  assert.equal(
    esProductoOcultoVigente(
      { oculto: true, oculto_hasta: "2026-12-01" },
      "2026-12-14",
    ),
    false,
  );
  assert.equal(esProductoOcultoVigente({ oculto: false }, "2026-12-14"), false);
});

test("filtrarProductosPorVista separa publicados de ocultos vigentes", () => {
  assert.deepEqual(
    filtrarProductosPorVista(productos, "publicados", "2026-12-14").map(
      (producto) => producto.id,
    ),
    ["visible", "vencido"],
  );
  assert.deepEqual(
    filtrarProductosPorVista(productos, "ocultos", "2026-12-14").map(
      (producto) => producto.id,
    ),
    ["oculto", "oculto-hasta"],
  );
});

test("la página usa la vista publicados/ocultos y no muestra ocultos por defecto", () => {
  assert.match(pagina, /type VistaCatalogoProductos/);
  assert.match(pagina, /useState<VistaCatalogoProductos>\("publicados"\)/);
  assert.match(pagina, /filtrarProductosPorVista\(productos, vistaCatalogo\)/);
  assert.match(pagina, /Publicados \(\{productosPublicadosCount\}\)/);
  assert.match(pagina, /Ocultos \(\{productosOcultos\.length\}\)/);
  assert.match(pagina, /esOculto && "border-dashed bg-surface-2\/40"/);
});

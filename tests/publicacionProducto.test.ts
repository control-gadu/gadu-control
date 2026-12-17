import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { resumenPublicacionProducto } from "../src/lib/producto.ts";

/**
 * Tramo D8 — Republicación con pocos clics.
 *
 * `resumenPublicacionProducto` decide el estado de publicación y si
 * corresponde el atajo "Mostrar ahora" (sólo oculto F56). Pausado por plan y
 * papelera tienen su flujo específico: no exponen acción rápida.
 */

const HOY = "2026-12-17";

const ACTIVO = {
  activo: true,
  pausado_por_plan: false,
  oculto: false,
  oculto_hasta: null as string | null,
  stock_actual: 3,
};

test("producto activo, visible y con stock → publicado", () => {
  const resumen = resumenPublicacionProducto(ACTIVO, HOY);
  assert.equal(resumen.estado, "publicado");
  assert.equal(resumen.visible, true);
  assert.equal(resumen.etiqueta, "Publicado");
  assert.equal(resumen.accionRapida, null);
  assert.equal(resumen.nota, null);
});

test("producto oculto (sin fecha) → oculto con acción rápida mostrar", () => {
  const resumen = resumenPublicacionProducto(
    { ...ACTIVO, oculto: true },
    HOY,
  );
  assert.equal(resumen.estado, "oculto");
  assert.equal(resumen.visible, false);
  assert.equal(resumen.accionRapida, "mostrar");
  assert.match(resumen.etiqueta, /oculto/i);
});

test("oculto con oculto_hasta futura sigue oculto", () => {
  const resumen = resumenPublicacionProducto(
    { ...ACTIVO, oculto: true, oculto_hasta: "2026-12-31" },
    HOY,
  );
  assert.equal(resumen.estado, "oculto");
  assert.equal(resumen.accionRapida, "mostrar");
});

test("oculto con oculto_hasta vencida se considera publicado (sin acción)", () => {
  for (const hasta of ["2026-12-01", HOY]) {
    const resumen = resumenPublicacionProducto(
      { ...ACTIVO, oculto: true, oculto_hasta: hasta },
      HOY,
    );
    assert.equal(resumen.estado, "publicado");
    assert.equal(resumen.visible, true);
    assert.equal(resumen.accionRapida, null);
  }
});

test("papelera: sin acción rápida y con su flujo específico", () => {
  const resumen = resumenPublicacionProducto(
    { ...ACTIVO, activo: false, oculto: true },
    HOY,
  );
  assert.equal(resumen.estado, "papelera");
  assert.equal(resumen.visible, false);
  assert.equal(resumen.accionRapida, null);
  assert.match(resumen.nota ?? "", /Papelera/i);
});

test("pausado por plan: sin acción rápida y con su flujo específico", () => {
  const resumen = resumenPublicacionProducto(
    {
      ...ACTIVO,
      activo: false,
      pausado_por_plan: true,
      oculto: true,
      stock_actual: 0,
    },
    HOY,
  );
  assert.equal(resumen.estado, "pausado_plan");
  assert.equal(resumen.visible, false);
  assert.equal(resumen.accionRapida, null);
  assert.match(resumen.nota ?? "", /Productos pausados/);
});

test("pausado por plan gana sobre papelera y oculto (prioridad)", () => {
  assert.equal(
    resumenPublicacionProducto(
      { ...ACTIVO, activo: false, pausado_por_plan: true, oculto: true },
      HOY,
    ).estado,
    "pausado_plan",
  );
  assert.equal(
    resumenPublicacionProducto(
      { ...ACTIVO, activo: false, oculto: true },
      HOY,
    ).estado,
    "papelera",
  );
  assert.equal(
    resumenPublicacionProducto({ ...ACTIVO, oculto: true }, HOY).estado,
    "oculto",
  );
});

test("sin stock (o stock no finito) → sin_stock, sin acción rápida", () => {
  for (const stock_actual of [0, -2, null, undefined, Number.NaN]) {
    const resumen = resumenPublicacionProducto(
      { ...ACTIVO, stock_actual: stock_actual as number | null | undefined },
      HOY,
    );
    assert.equal(resumen.estado, "sin_stock");
    assert.equal(resumen.visible, false);
    assert.equal(resumen.accionRapida, null);
  }
});

test("sólo el estado oculto habilita la acción rápida mostrar", () => {
  const casos = [
    ACTIVO,
    { ...ACTIVO, oculto: true },
    { ...ACTIVO, stock_actual: 0 },
    { ...ACTIVO, activo: false },
    { ...ACTIVO, activo: false, pausado_por_plan: true },
  ];
  for (const caso of casos) {
    const resumen = resumenPublicacionProducto(caso, HOY);
    assert.equal(
      resumen.accionRapida === "mostrar",
      resumen.estado === "oculto",
    );
  }
});

/* -------------------------------------------------------------------------- */
/* Estáticos: componentes usan el helper y no fuerzan otros flujos            */
/* -------------------------------------------------------------------------- */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const revisar = leer("src/components/productos/revisar-catalogo.tsx");
const ocultar = leer("src/components/productos/ocultar-producto.tsx");
const devolver = leer("src/components/ventas/devolver-venta-sheet.tsx");

test("Revisar catálogo ofrece 'Mostrar ahora' sólo si el helper lo habilita", () => {
  assert.match(revisar, /resumenPublicacionProducto/);
  assert.match(revisar, /publicacion\.accionRapida === "mostrar"/);
  assert.match(revisar, /Mostrar ahora/);
  assert.match(revisar, /actualizarVisibilidadProducto\(producto\.id, false, null\)/);
  assert.match(revisar, /publicacion\.nota/);
  // No intenta resolver papelera ni pausados por su cuenta.
  assert.doesNotMatch(revisar, /restaurarProductoLocal|reactivarProductoPausado/);
});

test("OcultarProductoModal prioriza 'Mostrar ahora' y no fuerza papelera/pausados", () => {
  assert.match(ocultar, /resumenPublicacionProducto/);
  assert.match(ocultar, /publicacion\.estado === "oculto"/);
  assert.match(ocultar, /requiereFlujoEspecifico/);
  assert.match(
    ocultar,
    /publicacion\.estado === "papelera" \|\|\s*publicacion\.estado === "pausado_plan"/,
  );
  assert.match(
    ocultar,
    /variant="primary"\s+onClick=\{\(\) => void ejecutar\(false, null\)\}/,
  );
  assert.match(ocultar, /variant=\{yaOculto \? "outline" : "primary"\}/);
  assert.match(ocultar, /Producto oculto en el catálogo/);
  assert.match(ocultar, /publicacion\.nota/);
  assert.doesNotMatch(ocultar, /restaurarProductoLocal|reactivarProductoPausado/);
});

test("DevolverVentaSheet ofrece mostrar productos ocultos tras la devolución", () => {
  assert.match(devolver, /resumenPublicacionProducto/);
  assert.match(devolver, /actualizarVisibilidadProducto/);
  assert.match(devolver, /db\.productos\.bulkGet/);
  assert.match(devolver, /setResultadoDevolucion/);
  assert.match(devolver, /accionRapida === "mostrar"/);
  assert.match(devolver, /Mostrar ahora/);
  assert.match(devolver, /estado !== "publicado"/);
  // El cierre directo queda sólo cuando no hay productos que avisar.
  assert.match(
    devolver,
    /if \(productosConAviso\.length > 0\) \{[\s\S]*?setResultadoDevolucion\([\s\S]*?\} else \{\s*onClose\(\);/,
  );
  // No republica por su cuenta pausados ni papelera.
  assert.doesNotMatch(
    devolver,
    /restaurarProductoLocal|reactivarProductoPausado/,
  );
});

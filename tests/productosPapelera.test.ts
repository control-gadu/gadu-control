import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  esProductoEnPapelera,
  estadoProductoCatalogo,
  filtrarProductosPapelera,
} from "../src/lib/productosPapelera.ts";

/**
 * P1 — Papelera.
 * La papelera es `activo=false` sin `pausado_por_plan`; no mezcla ocultos ni
 * pausados por plan. Los tests de fuente protegen el cableado admin-only.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const useData = leer("src/hooks/useData.ts");
const pagina = leer("src/app/productos/page.tsx");

test("la papelera excluye activos, ocultos, pausados y de otros estados", () => {
  assert.equal(estadoProductoCatalogo({ activo: true, oculto: true }), "activo");
  assert.equal(
    estadoProductoCatalogo({ activo: false, pausado_por_plan: true }),
    "pausado_plan",
  );
  assert.equal(
    estadoProductoCatalogo({ activo: true, pausado_por_plan: true }),
    "pausado_plan",
  );
  assert.equal(estadoProductoCatalogo({ activo: false }), "papelera");
  assert.equal(
    estadoProductoCatalogo({ activo: false, oculto: true, pausado_por_plan: false }),
    "papelera",
  );
  assert.equal(estadoProductoCatalogo({}), "activo");
  assert.equal(esProductoEnPapelera({ activo: false, pausado_por_plan: false }), true);
  assert.equal(esProductoEnPapelera({ activo: false, pausado_por_plan: true }), false);
});

test("filtrarProductosPapelera conserva el producto original y su tipo", () => {
  const productos = [
    { id: "activo", nombre: "Activo", activo: true, precio_costo: 10 },
    { id: "pausado", nombre: "Pausado", activo: false, pausado_por_plan: true },
    { id: "papelera", nombre: "Papelera", activo: false, pausado_por_plan: false, precio_costo: 20 },
    { id: "papelera-sin-flag", nombre: "Sin flag", activo: false },
  ];

  const filtrados = filtrarProductosPapelera(productos);
  assert.deepEqual(
    filtrados.map((producto) => producto.id),
    ["papelera", "papelera-sin-flag"],
  );
  // No muta ni convierte el objeto original.
  assert.equal(filtrados[0]?.precio_costo, 20);
});

test("useProductosPapelera solo devuelve productos para admin", () => {
  assert.match(useData, /export function useProductosPapelera/);
  const inicio = useData.indexOf("export function useProductosPapelera");
  const fin = useData.indexOf("/** Historial completo de ventas", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const hook = useData.slice(inicio, fin);

  assert.match(hook, /if \(!esAdminActual\) return \[\]/);
  assert.match(hook, /filtrarProductosPapelera/);
  assert.match(hook, /producto\.negocio_id === negocioId/);
  assert.doesNotMatch(hook, /useProductos\(/);
});

test("restaurarProductoLocal exige admin, estado de papelera y tope de plan", () => {
  const inicio = useData.indexOf("export async function restaurarProductoLocal");
  const fin = useData.indexOf("export async function eliminarProductoLocal", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const accion = useData.slice(inicio, fin);

  assert.match(accion, /Solo la dueña o un admin puede republicar productos/);
  assert.match(accion, /esProductoEnPapelera\(actual\)/);
  assert.match(accion, /activos >= limiteProductos/);
  assert.match(accion, /activo: true/);
  assert.match(accion, /pausado_por_plan: false/);
  assert.match(accion, /intentarSincronizarEnSegundoPlano\(\)/);
});

test("la página muestra Papelera solo a admin y restaura desde la vista", () => {
  assert.match(pagina, /useProductosPapelera\(\)/);
  assert.match(pagina, /vistaPapelera/);
  assert.match(pagina, /republicarProducto/);
  assert.match(pagina, /restaurarProductoLocal\(/);
  assert.match(pagina, /{esAdmin \? \(/);
  assert.match(pagina, /La papelera está vacía/);
});

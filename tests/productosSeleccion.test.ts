import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * P2 — Selección múltiple y baja lógica en lote.
 * Solo dueña/admin; no hay DELETE físico ni se tocan ventas.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const pagina = leer("src/app/productos/page.tsx");
const useData = leer("src/hooks/useData.ts");

function bloqueBulk(): string {
  const inicio = useData.indexOf("export async function eliminarProductosLocal");
  const fin = useData.indexOf("export async function eliminarProductoLocal", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  return useData.slice(inicio, fin);
}

test("la baja en lote es solo admin, lógica y preserva historial", () => {
  const bloque = bloqueBulk();

  assert.match(bloque, /Solo la dueña o un admin puede dar de baja productos en lote/);
  assert.match(bloque, /activo: false/);
  assert.match(bloque, /encolarOperacion\(/);
  assert.match(bloque, /intentarSincronizarEnSegundoPlano\(\)/);
  assert.doesNotMatch(bloque, /\.delete\(/);
  assert.doesNotMatch(bloque, /db\.ventas|db\.cuotas|db\.pagos/);
});

test("la página tiene checkbox, seleccionar todos y barra de baja", () => {
  assert.match(pagina, /seleccionados/);
  assert.match(pagina, /toggleSeleccion/);
  assert.match(pagina, /Seleccionar todos/);
  assert.match(pagina, /Dar de baja seleccionados/);
  assert.match(pagina, /pedirEliminarLote/);
  assert.match(pagina, /confirmarEliminacionLote/);
  assert.match(pagina, /eliminarProductosLocal\(/);
});

test("la selección se limpia al cambiar búsqueda, filtros o vista", () => {
  assert.match(
    pagina,
    /useEffect\(\(\) => \{\s*setSeleccionados\(new Set\(\)\);\s*\}, \[[\s\S]{0,120}busqueda,[\s\S]{0,100}vistaCatalogo/,
  );
  assert.match(pagina, /setSeleccionados\(new Set\(\)\);\s*setLoteAEliminar\(null\)/);
});

test("los checkboxes y acciones de lote están restringidos a esAdmin", () => {
  assert.match(pagina, /\{esAdmin \? \(\s*<input\s+type="checkbox"/);
  assert.match(pagina, /\{esAdmin && seleccionados\.size > 0 \?/);
  assert.match(pagina, /if \(!esAdmin \|\| !loteAEliminar/);
});

test("el diálogo de lote advierte que las ventas quedan intactas", () => {
  assert.match(pagina, /¿Dar de baja los productos seleccionados\?/);
  assert.match(pagina, /pasaron a la papelera/);
  assert.match(pagina, /Las ventas y el historial quedan intactos/);
});

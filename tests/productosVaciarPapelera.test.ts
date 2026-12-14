import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * P4 — Vaciar papelera.
 *
 * Decisión: eliminación física de los productos en papelera, con confirmación
 * explícita. Las ventas se preservan por FK (`venta_items.producto_id SET NULL`)
 * y el historial local no se toca. No se tocan pausados por plan.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const pagina = leer("src/app/productos/page.tsx");
const useData = leer("src/hooks/useData.ts");
const sync = leer("src/db/syncEngine.ts");

function bloqueVaciar(): string {
  const inicio = useData.indexOf("export async function vaciarPapeleraLocal");
  const fin = useData.indexOf("/**\n * Baja lógica en lote", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró vaciarPapeleraLocal");
  return useData.slice(inicio, fin);
}

test("vaciarPapeleraLocal es admin-only y borra solo la papelera", () => {
  const bloque = bloqueVaciar();

  assert.match(bloque, /Solo la dueña o un admin puede vaciar la papelera/);
  assert.match(bloque, /filtrarProductosPapelera\(todos\)/);
  assert.match(bloque, /db\.productos\.delete\(/);
  assert.match(
    bloque,
    /encolarOperacion\("productos", "DELETE", producto\.id/,
  );
  assert.match(bloque, /intentarSincronizarEnSegundoPlano\(\)/);
});

test("no toca ventas ni historial local ni pausados por plan", () => {
  const bloque = bloqueVaciar();

  assert.doesNotMatch(bloque, /db\.ventas|db\.venta_items|db\.cuotas|db\.pagos/);
  // La papelera ya excluye pausados por plan; el helper no debe borrarlos.
  assert.match(bloque, /filtrarProductosPapelera/);
});

test("syncEngine ya tiene rama DELETE; no requiere cambio para P4", () => {
  assert.match(sync, /if \(item\.action === "DELETE"\)/);
  assert.match(sync, /\.from\(item\.table\)[\s\S]{0,80}\.delete\(\)/);
  assert.match(sync, /\.eq\("id", item\.recordId\)/);
});

test("la vista Papelera tiene confirmación explícita y advertencia de referencias", () => {
  assert.match(pagina, /Vaciar papelera/);
  assert.match(pagina, /¿Vaciar la papelera\?/);
  assert.match(pagina, /no se puede deshacer/);
  assert.match(pagina, /combos, favoritos, testeos, promociones, eventos, tráfico y tenencia/);
  assert.match(pagina, /Las ventas y su historial se conservan/);
  assert.match(pagina, /vaciarPapeleraLocal\(\)/);
});

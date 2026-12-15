import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P0.2: el stock de la nube se descuenta desde `venta_items`, no desde la cola
 * de `productos`. Así funciona también para revendedoras (sin UPDATE directo).
 */

test("el trigger descuenta stock en el mismo negocio y exige stock suficiente", () => {
  const sql = leer("supabase/migrations/20270141560000_stock_venta_items.sql");

  assert.match(sql, /after insert on public\.venta_items/);
  assert.match(sql, /security definer/);
  assert.match(sql, /stock_actual = p\.stock_actual - new\.cantidad/);
  assert.match(sql, /p\.negocio_id = new\.negocio_id/);
  assert.match(sql, /p\.stock_actual >= new\.cantidad/);
  assert.match(sql, /raise exception 'stock_insuficiente'/);
});

test("la migración de stock y su espejo son idénticos", () => {
  assert.equal(
    leer("supabase/migrations/20270141560000_stock_venta_items.sql"),
    leer("supabase/sql/fase121-stock-venta-items.sql"),
  );
});

test("la venta no encola productos: el trigger es la única fuente de stock", () => {
  const useData = leer("src/hooks/useData.ts");
  // Tramo 2: la lectura/actualización local se hace en bloque, agrupando
  // cantidades por producto, pero sin encolar `productos` (manda el trigger).
  assert.match(useData, /stock_actual: producto\.stock_actual - cantidad/);
  assert.match(useData, /db\.productos\.bulkGet\(ids\)/);
  assert.match(useData, /db\.productos\.bulkPut\(actualizados\)/);
  assert.doesNotMatch(
    useData,
    /encolarOperacion\("productos", "UPDATE", item\.productoId/,
  );
});

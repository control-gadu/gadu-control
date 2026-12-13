import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.11-D3: prueba Pro, cupones y productos pausados deben usar el negocio
 * activo y conservar el comportamiento anterior cuando no hay negocio.
 */

test("la migración reemplaza las firmas viejas y agrega p_negocio_id", () => {
  const sql = leer(
    "supabase/migrations/20270141660000_prueba_cupones_pausados_contexto.sql",
  );

  assert.match(sql, /drop function if exists public\.canjear_cupon_prepago\(text\)/);
  assert.match(sql, /drop function if exists public\.iniciar_prueba_pro\(\)/);
  assert.match(sql, /drop function if exists public\.terminar_prueba_pro\(\)/);
  assert.match(sql, /drop function if exists public\.mis_productos_pausados\(\)/);
  assert.match(
    sql,
    /drop function if exists public\.reactivar_producto_pausado\(uuid, uuid\)/,
  );
  assert.match(
    sql,
    /reactivar_producto_pausado\(p_producto_id uuid, p_pausar uuid default null, p_negocio_id uuid default null\)/,
  );
  assert.match(sql, /public\.f4_negocio_del_usuario\(p_negocio_id\)/);
  assert.equal(
    sql,
    leer("supabase/sql/fase131-prueba-cupones-pausados-contexto.sql"),
  );
});

test("los helpers TS pasan el negocio activo sólo si existe", () => {
  const prueba = leer("src/lib/pruebaProNube.ts");
  const cupones = leer("src/lib/cuponesNube.ts");
  const pausados = leer("src/lib/productosPausadosNube.ts");
  const todos = prueba + cupones + pausados;

  assert.match(prueba, /getAccesoActual\(\)\?\.negocioId/);
  assert.match(prueba, /p_negocio_id: negocioId/);
  assert.match(prueba, /await cliente\.rpc\(rpc\)/);

  assert.match(cupones, /p_negocio_id: negocioId/);
  assert.match(cupones, /await cliente\.rpc\("canjear_cupon_prepago", \{/);

  assert.match(pausados, /p_negocio_id: negocioId/);
  assert.match(pausados, /p_pausar: texto\(pausarId\)/);
  assert.doesNotMatch(todos, /p_negocio_id: null/);
});

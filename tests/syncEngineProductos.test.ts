import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Fase 150 + write path de productos.
 *
 * `authenticated` no tiene SELECT de tabla sobre `productos` (sí por columna,
 * sin `precio_costo`). Por eso un `upsert` —que usa ON CONFLICT DO UPDATE—
 * falla con "permission denied for table productos". El sync debe usar
 * UPDATE + INSERT, no upsert, para productos.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sync = leer("src/db/syncEngine.ts");

function bloqueProducto(): string {
  const inicio = sync.indexOf("async function guardarProductoEnNube");
  const fin = sync.indexOf("/** Reinicia los fallidos", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró guardarProductoEnNube");
  return sync.slice(inicio, fin);
}

test("productos escribe con UPDATE + INSERT y no con upsert", () => {
  const bloque = bloqueProducto();

  assert.match(bloque, /from\("productos"\)/);
  assert.match(bloque, /\.update\(registro\)/);
  assert.match(bloque, /\.eq\("id", recordId\)/);
  assert.match(bloque, /\.select\("id"\)/);
  assert.match(bloque, /\.insert\(registro\)/);
  assert.doesNotMatch(bloque, /\.upsert\(/);
  assert.doesNotMatch(sync, /from\("productos"\)\s*\.upsert/);
});

test("el update que afecta 0 filas cae a insert y el duplicado reintenta update", () => {
  const bloque = bloqueProducto();

  assert.match(bloque, /Array\.isArray\(data\) && data\.length > 0/);
  assert.match(bloque, /errorInsercion\.code === "23505"/);
  assert.match(bloque, /errorReintento/);
  assert.match(sync, /if \(item\.table === "productos"\)/);
  assert.match(sync, /await guardarProductoEnNube\(cliente, registro, item\.recordId\)/);
});

test("DELETE y el upsert de las demás tablas se conservan", () => {
  assert.match(sync, /if \(item\.action === "DELETE"\)/);
  assert.match(sync, /\.delete\(\)\s*\.eq\("id", item\.recordId\)/);
  assert.match(sync, /const \{ error \} = await cliente\.from\(item\.table\)\.upsert\(registro\)/);
});

test("si productos_equipo falla por cualquier motivo, el pull no se declara exitoso", () => {
  assert.match(sync, /let productosLecturaOk = true/);
  assert.match(
    sync,
    /if \(tabla === "productos"\) \{\s*productosLecturaOk = false;\s*datos\.set\(tabla, \[\]\);\s*continue;/,
  );
  assert.match(sync, /if \(!productosLecturaOk\) return false/);
  assert.match(
    sync,
    /if \(TABLAS_OPCIONALES\.has\(tabla\) && esRelacionInexistente\(resultado\.error\)\)/,
  );
});

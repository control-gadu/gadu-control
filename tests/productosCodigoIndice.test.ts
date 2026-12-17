import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { codigoEnUso } from "../src/lib/producto.ts";

/**
 * Tramo T2 — índice `codigo` en Dexie para validar SKU sin leer toda la tabla.
 *
 * Tests estáticos (no tocan IndexedDB real): leen la fuente y exigen el
 * contrato de la versión 6 + el uso del índice en las validaciones de alta y
 * edición de productos, sin cambiar la lógica de `codigoEnUso`.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const dexie = leer("src/db/dexie.ts");
const useData = leer("src/hooks/useData.ts");

function bloqueVersion6(): string {
  const bloque = /this\.version\(6\)\.stores\(\{[\s\S]*?\}\);/.exec(dexie);
  assert.ok(bloque, "no se encontró this.version(6).stores({...})");
  return bloque[0];
}

function bloqueCrearProducto(): string {
  const inicio = useData.indexOf("export function crearProductoLocal(");
  const fin = useData.indexOf("export async function actualizarProductoLocal(", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró crearProductoLocal");
  return useData.slice(inicio, fin);
}

function bloqueActualizarProducto(): string {
  const inicio = useData.indexOf("export async function actualizarProductoLocal(");
  const fin = useData.indexOf(
    "export async function actualizarEtiquetasProductoLocal(",
    inicio,
  );
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró actualizarProductoLocal");
  return useData.slice(inicio, fin);
}

function bloqueHelpers(): string {
  const inicio = useData.indexOf("async function productosConCodigoSku");
  const fin = useData.indexOf("export function useCodigosProductoSku", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontraron los helpers de SKU");
  return useData.slice(inicio, fin);
}

test("Dexie v6 agrega el índice codigo a productos sin perder índices previos", () => {
  const bloque = bloqueVersion6();

  assert.match(bloque, /productos\s*:/);
  const linea = /productos\s*:\s*"([^"]+)"/.exec(bloque)?.[1] ?? "";
  const indices = linea.split(",").map((indice) => indice.trim());

  assert.ok(indices.includes("codigo"), "falta el índice codigo");
  // No es único (&codigo): el duplicado lo valida la app y puede haber legados.
  assert.ok(
    !indices.some((indice) => indice === "&codigo"),
    "codigo no debe definirse como índice único",
  );
  // Los índices que ya existían en v2 tienen que seguir.
  for (const indice of [
    "id",
    "user_id",
    "nombre",
    "categoria",
    "stock_actual",
    "created_at",
    "[categoria+nombre]",
  ]) {
    assert.ok(indices.includes(indice), `falta el índice previo ${indice}`);
  }
});

test("la versión 6 sólo declara productos y no toca el resto de las tablas", () => {
  const bloque = bloqueVersion6();

  assert.doesNotMatch(bloque, /clientes\s*:/);
  assert.doesNotMatch(bloque, /ventas\s*:/);
  assert.doesNotMatch(bloque, /venta_items\s*:/);
  assert.doesNotMatch(bloque, /cuotas\s*:/);
  assert.doesNotMatch(bloque, /pagos\s*:/);
  assert.doesNotMatch(bloque, /gastos\s*:/);
  assert.doesNotMatch(bloque, /sync_queue\s*:/);
  // Sin upgrade: es sólo un índice nuevo, no hay datos que migrar.
  assert.doesNotMatch(bloque, /\.upgrade\(/);
});

test("productosConCodigoSku consulta el índice con equalsIgnoreCase", () => {
  const helpers = bloqueHelpers();
  const inicio = helpers.indexOf("async function productosConCodigoSku");
  const fin = helpers.indexOf("async function codigosSkuIndexados", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const helper = helpers.slice(inicio, fin);

  assert.match(
    helper,
    /db\.productos\.where\("codigo"\)\.equalsIgnoreCase\(normalizado\)/,
  );
  // Sólo se leen las filas que devuelve el índice, no la tabla entera.
  assert.doesNotMatch(helper, /db\.productos\.toArray\(\)/);
  assert.match(helper, /normalizarCodigo\(codigo\)/);
});

test("codigosSkuIndexados recorre sólo las claves del índice codigo", () => {
  const helpers = bloqueHelpers();
  const inicio = helpers.indexOf("async function codigosSkuIndexados");
  assert.ok(inicio >= 0);
  const helper = helpers.slice(inicio);

  assert.match(helper, /db\.productos\.orderBy\("codigo"\)\.eachKey\(/);
  assert.doesNotMatch(helper, /db\.productos\.toArray\(\)/);
  assert.match(helper, /if \(typeof clave === "string"/);
});

test("crearProductoLocal valida el SKU con el índice y no con toda la tabla", () => {
  const bloque = bloqueCrearProducto();

  assert.doesNotMatch(bloque, /db\.productos\.toArray\(\)/);
  assert.match(bloque, /productosConCodigoSku\(codigo\)/);
  // La regla de negocio sigue siendo la misma función pura.
  assert.match(bloque, /codigoEnUso\(existentes, codigo\)/);
  // Sin SKU explícito, el generador también usa el índice (sólo claves).
  assert.match(bloque, /codigosSkuIndexados\(\)/);
  assert.match(bloque, /codigoAutomatico\(/);
  assert.match(bloque, /El código \$\{codigo\} ya lo usa otro producto\./);
});

test("actualizarProductoLocal valida el SKU con el índice y respeta el id propio", () => {
  const bloque = bloqueActualizarProducto();

  assert.doesNotMatch(bloque, /db\.productos\.toArray\(\)/);
  assert.match(bloque, /productosConCodigoSku\(codigo\)/);
  assert.match(bloque, /codigoEnUso\(existentes, codigo, productoId\)/);
  assert.match(bloque, /El código \$\{codigo\} ya lo usa otro producto\./);
});

test("codigoEnUso sigue rechazando el mismo SKU sin distinguir mayúsculas", () => {
  // Muestra que los candidatos del índice se siguen evaluando con la misma regla.
  const candidatos = [
    { id: "p1", codigo: "VES-001" },
    { id: "p2", codigo: "ves-001" },
  ];

  assert.equal(codigoEnUso(candidatos, "ves-001"), true);
  assert.equal(codigoEnUso(candidatos, " VES-001 "), true);
  assert.equal(codigoEnUso(candidatos, "ves-001", "p1"), true);
  assert.equal(codigoEnUso(candidatos, "ves-001", "p2"), true);
  assert.equal(codigoEnUso([{ id: "p3", codigo: "CAM-002" }], "ves-001"), false);

  // Al editar, el propio producto no se cuenta como colisión.
  assert.equal(codigoEnUso([{ id: "p1", codigo: "VES-001" }], "ves-001", "p1"), false);
});

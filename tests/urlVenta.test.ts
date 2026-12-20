import { test } from "node:test";
import assert from "node:assert/strict";

import {
  mensajeCompraProducto,
  urlVenta,
} from "../src/lib/catalogo.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REF = "11111111-1111-4111-8111-111111111111";

/**
 * B3 — link directo de WhatsApp a /ventas/nueva.
 */

test("un producto genera producto_id", () => {
  const url = urlVenta({ productoId: A });
  assert.equal(url, `/ventas/nueva?producto_id=${A}`);
  assert.doesNotMatch(url, /vender=1/);
});

test("un producto con cantidad agrega cantidad", () => {
  const url = urlVenta({
    items: [{ productoId: A, cantidad: 2 }],
  });
  assert.match(url, /producto_id=aaaaaaaa/);
  assert.match(url, /cantidad=2/);
});

test("varios productos usan items=id:qty", () => {
  const url = urlVenta({
    items: [
      { productoId: A, cantidad: 2 },
      { productoId: B, cantidad: 1 },
    ],
  });
  const decodificada = decodeURIComponent(url);
  assert.match(decodificada, /items=/);
  assert.match(decodificada, new RegExp(`${A}:2`));
  assert.match(decodificada, new RegExp(`${B}:1`));
});

test("3 productos generan items= con el lote completo y conservan ref", () => {
  const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const url = urlVenta({
    items: [
      { productoId: A, cantidad: 1 },
      { productoId: B, cantidad: 2 },
      { productoId: C, cantidad: 3 },
    ],
    referido: REF,
  });
  const params = new URLSearchParams(url.split("?")[1] ?? "");
  assert.equal(params.get("items"), `${A}:1,${B}:2,${C}:3`);
  assert.equal(params.get("ref"), REF);
  assert.equal(params.get("producto_id"), null);
  assert.doesNotMatch(url, /vender=1/);
});

test("conserva ref y agrega el plan acordado", () => {
  const url = urlVenta({
    productoId: A,
    referido: REF,
    cuotas: 9,
    monto: 15000.4,
  });
  assert.match(url, /ref=/);
  assert.match(url, /cuotas=9/);
  assert.match(url, /monto=15000/);
  assert.doesNotMatch(url, /vender=1/);
});

test("descarta ids, cantidades y planes inválidos", () => {
  const url = urlVenta({
    items: [
      { productoId: "no-uuid", cantidad: 2 },
      { productoId: B, cantidad: 0 },
      { productoId: A, cantidad: 1 },
    ],
    cuotas: 0,
    monto: -5,
  });
  assert.equal(url, `/ventas/nueva?producto_id=${A}`);
  assert.doesNotMatch(url, /cuotas|monto/);
});

test("el mensaje de compra agrega la segunda línea de venta", () => {
  const mensaje = mensajeCompraProducto(
    "Aritos",
    "ACC-001",
    1000,
    "/catalogo/x/aritos",
    REF,
    null,
    null,
    "6 x $ 200",
    null,
    `/ventas/nueva?producto_id=${A}&ref=${REF}`,
  );
  // Validar que el mensaje NO contiene la ruta /ventas/nueva expuesta al cliente
  assert.doesNotMatch(mensaje, /\/ventas\/nueva/);
  assert.match(mensaje, /Contado/);
  // La consulta va limpia: sin link del catálogo.
  assert.doesNotMatch(mensaje, /Link:/);
});

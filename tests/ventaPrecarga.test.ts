import { test } from "node:test";
import assert from "node:assert/strict";

import { dependenciasPrecargaVenta } from "../src/lib/ventaPrecarga.ts";

/**
 * Tramo 2: el deep link de /ventas/nueva no debe esperar la lista de clientes
 * cuando sólo trae productos (ni al revés).
 */
test("deep link sólo con productos espera productos, no clientes", () => {
  assert.deepEqual(
    dependenciasPrecargaVenta({
      clienteIdUrl: null,
      productoIdUrl: "11111111-1111-4111-8111-111111111111",
      cantidadItemsPrecargados: 0,
    }),
    { clientes: false, productos: true, hay: true },
  );
});

test("deep link con items espera productos y no clientes", () => {
  assert.deepEqual(
    dependenciasPrecargaVenta({
      clienteIdUrl: null,
      productoIdUrl: null,
      cantidadItemsPrecargados: 3,
    }),
    { clientes: false, productos: true, hay: true },
  );
});

test("deep link sólo con cliente espera clientes, no productos", () => {
  assert.deepEqual(
    dependenciasPrecargaVenta({
      clienteIdUrl: "22222222-2222-4222-8222-222222222222",
      productoIdUrl: null,
      cantidadItemsPrecargados: 0,
    }),
    { clientes: true, productos: false, hay: true },
  );
});

test("deep link mixto espera clientes y productos", () => {
  assert.deepEqual(
    dependenciasPrecargaVenta({
      clienteIdUrl: "22222222-2222-4222-8222-222222222222",
      productoIdUrl: "11111111-1111-4111-8111-111111111111",
      cantidadItemsPrecargados: 2,
    }),
    { clientes: true, productos: true, hay: true },
  );
});

test("sin deep link no espera datos de precarga", () => {
  assert.deepEqual(
    dependenciasPrecargaVenta({
      clienteIdUrl: "  ",
      productoIdUrl: "",
      cantidadItemsPrecargados: 0,
    }),
    { clientes: false, productos: false, hay: false },
  );
});

import { test } from "node:test";
import assert from "node:assert/strict";

import { agregarAlCarrito } from "../src/components/catalogo/carrito.ts";
import {
  claveCarrito,
  guardarRefsCarrito,
  hidratarCarrito,
  leerRefsCarrito,
  refsInicialesCatalogo,
  limpiarRefsCarrito,
  normalizarRefsCarrito,
  refsDeCarrito,
  type AlmacenCarrito,
} from "../src/components/catalogo/carritoStorage.ts";
import type { ProductoCatalogo } from "../src/lib/catalogo.ts";

/**
 * P2 — carrito persistido en `sessionStorage` y rehidratado contra el catálogo.
 */

const NEGOCIO = "11111111-1111-4111-8111-111111111111";
const P1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const P2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/** Storage en memoria para los tests (sin navegador). */
function almacenFalso(): AlmacenCarrito & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => {
      datos.set(clave, valor);
    },
    removeItem: (clave) => {
      datos.delete(clave);
    },
  };
}

function producto(extra: Partial<ProductoCatalogo> = {}): ProductoCatalogo {
  return {
    id: P1,
    nombre: "Aritos",
    categoria: "Accesorios",
    descripcion: null,
    precio_venta: 1000,
    stock_actual: 5,
    imagen_url: null,
    ...extra,
  };
}

/* -------------------------------------------------------------------------- */
/* Clave y normalización                                                      */
/* -------------------------------------------------------------------------- */

test("la clave del carrito es por negocio", () => {
  assert.equal(claveCarrito(NEGOCIO), `pm:catalogo:carrito:${NEGOCIO}`);
  assert.equal(claveCarrito(null), "pm:catalogo:carrito:");
});

test("normalizarRefsCarrito descarta basura, topa y deduplica", () => {
  assert.deepEqual(normalizarRefsCarrito(null), []);
  assert.deepEqual(normalizarRefsCarrito("no-es-array"), []);

  assert.deepEqual(
    normalizarRefsCarrito([
      { id: P1, cantidad: 2 },
      { id: "no-uuid", cantidad: 1 },
      { id: P2, cantidad: 0 },
      { id: P2, cantidad: -3 },
      { id: P1, cantidad: 9 }, // duplicado
      { id: null, cantidad: 1 },
      null,
    ]),
    [{ id: P1, cantidad: 2 }],
  );

  // Tope de cantidad por ítem.
  assert.deepEqual(normalizarRefsCarrito([{ id: P1, cantidad: 500 }]), [
    { id: P1, cantidad: 99 },
  ]);

  // Tope de ítems distintos.
  const muchos = normalizarRefsCarrito(
    Array.from({ length: 30 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      cantidad: 1,
    })),
  );
  assert.equal(muchos.length, 20);
});

/* -------------------------------------------------------------------------- */
/* Round-trip con storage inyectado                                           */
/* -------------------------------------------------------------------------- */

test("guardar, leer y limpiar el carrito", () => {
  const almacen = almacenFalso();
  const items = agregarAlCarrito([], producto());

  guardarRefsCarrito(NEGOCIO, items, almacen);
  assert.deepEqual(leerRefsCarrito(NEGOCIO, almacen), [{ id: P1, cantidad: 1 }]);

  // Negocio distinto: no se mezcla.
  assert.deepEqual(
    leerRefsCarrito("22222222-2222-4222-8222-222222222222", almacen),
    [],
  );

  limpiarRefsCarrito(NEGOCIO, almacen);
  assert.deepEqual(leerRefsCarrito(NEGOCIO, almacen), []);
});

test("refsInicialesCatalogo prioriza el pedido explícito sobre sessionStorage", () => {
  const almacen = almacenFalso();
  const refsPedido = [{ id: P1, cantidad: 3 }];

  // Con pedido explícito gana aunque haya carrito guardado de otra visita.
  assert.deepEqual(
    refsInicialesCatalogo(NEGOCIO, refsPedido, almacen),
    refsPedido,
  );

  // Sin pedido explícito usa sessionStorage.
  guardarRefsCarrito(
    NEGOCIO,
    [{ producto: producto({ id: P2 }), cantidad: 1 }],
    almacen,
  );
  assert.deepEqual(refsInicialesCatalogo(NEGOCIO, null, almacen), [
    { id: P2, cantidad: 1 },
  ]);

  // Sin nada devuelve vacío.
  assert.deepEqual(refsInicialesCatalogo("otro-negocio", null, almacen), []);
});

test("un JSON roto no rompe el carrito", () => {
  const almacen = almacenFalso();
  almacen.setItem(claveCarrito(NEGOCIO), "{roto");
  assert.deepEqual(leerRefsCarrito(NEGOCIO, almacen), []);
});

test("refsDeCarrito sólo guarda ids y cantidades", () => {
  const items = agregarAlCarrito(
    agregarAlCarrito([], producto()),
    producto({ id: P2, nombre: "Zapatillas" }),
  );
  assert.deepEqual(refsDeCarrito(items), [
    { id: P1, cantidad: 1 },
    { id: P2, cantidad: 1 },
  ]);
});

/* -------------------------------------------------------------------------- */
/* Rehidratación contra catálogo fresco                                       */
/* -------------------------------------------------------------------------- */

test("hidratarCarrito descarta ids que ya no existen o sin stock", () => {
  const items = hidratarCarrito(
    [
      { id: P1, cantidad: 2 },
      { id: P2, cantidad: 1 },
      { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", cantidad: 1 },
    ],
    [producto({ stock_actual: 5 }), producto({ id: P2, stock_actual: 0 })],
  );

  assert.equal(items.length, 1);
  assert.equal(items[0]?.producto.id, P1);
  assert.equal(items[0]?.cantidad, 2);
});

test("hidratarCarrito recorta la cantidad al stock real", () => {
  const items = hidratarCarrito(
    [{ id: P1, cantidad: 10 }],
    [producto({ stock_actual: 3 })],
  );
  assert.equal(items[0]?.cantidad, 3);
});

test("un catálogo vacío no borra la consulta guardada", () => {
  const almacen = almacenFalso();
  const items = agregarAlCarrito([], producto());
  guardarRefsCarrito(NEGOCIO, items, almacen);

  // Mientras el catálogo carga no hay productos para rehidratar.
  assert.deepEqual(hidratarCarrito(leerRefsCarrito(NEGOCIO, almacen), []), []);

  // Pero los refs siguen intactos para cuando llegue el catálogo.
  assert.deepEqual(leerRefsCarrito(NEGOCIO, almacen), [{ id: P1, cantidad: 1 }]);
});

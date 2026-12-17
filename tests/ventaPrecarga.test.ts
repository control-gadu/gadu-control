import { test } from "node:test";
import assert from "node:assert/strict";

import {
  armarRevisionPrecarga,
  dependenciasPrecargaVenta,
  normalizarItemsPrecarga,
  parsearItemsPrecarga,
  type ProductoRevision,
} from "../src/lib/ventaPrecarga.ts";
import type { ReservaEncargo } from "../src/lib/reservaEncargo.ts";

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

/* -------------------------------------------------------------------------- */
/* R1 — Parser de ?items= y modelo puro de revisión                           */
/* -------------------------------------------------------------------------- */

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const UUID_C = "33333333-3333-4333-8333-333333333333";
const AHORA = "2026-12-17T12:00:00.000Z";

function uuidDe(indice: number): string {
  return `00000000-0000-4000-8000-${String(indice).padStart(12, "0")}`;
}

function productoRevision(
  parcial: Partial<ProductoRevision> = {},
): ProductoRevision {
  return {
    id: UUID_A,
    nombre: "Blusa",
    stock_actual: 5,
    precio_venta: 1000,
    ...parcial,
  };
}

function reservaDe(parcial: Partial<ReservaEncargo> = {}): ReservaEncargo {
  return {
    id: "reserva-1",
    producto_id: UUID_A,
    cantidad: 1,
    plazo_horas: 5,
    creada_en: "2026-12-17T07:00:00.000Z",
    vence_en: "2026-12-17T17:00:00.000Z",
    estado: "vigente",
    ...parcial,
  };
}

test("parsearItemsPrecarga arma los pares válidos y cuenta las entradas rotas", () => {
  const parseo = parsearItemsPrecarga(
    `${UUID_A}:2, ${UUID_B}:1,basura,${UUID_A}:0,${UUID_A}:abc,no-es-uuid:1,${UUID_C}:100`,
  );

  assert.deepEqual(parseo.items, [
    { productoId: UUID_A, cantidad: 2 },
    { productoId: UUID_B, cantidad: 1 },
  ]);
  assert.equal(parseo.descartados, 5);
  assert.equal(parseo.duplicados, 0);
  assert.equal(parseo.truncado, false);
  assert.deepEqual(parsearItemsPrecarga(null), {
    items: [],
    descartados: 0,
    duplicados: 0,
    truncado: false,
  });
  assert.deepEqual(parsearItemsPrecarga("   ").items, []);
});

test("parsearItemsPrecarga deduplica sumando cantidades (tope 99)", () => {
  const uno = parsearItemsPrecarga(`${UUID_A}:2,${UUID_B}:1,${UUID_A}:3`);
  assert.deepEqual(uno.items, [
    { productoId: UUID_A, cantidad: 5 },
    { productoId: UUID_B, cantidad: 1 },
  ]);
  assert.equal(uno.duplicados, 1);

  const tope = parsearItemsPrecarga(`${UUID_A}:60,${UUID_A}:60`);
  assert.deepEqual(tope.items, [{ productoId: UUID_A, cantidad: 99 }]);
  assert.equal(tope.duplicados, 1);
});

test("parsearItemsPrecarga corta a 20 productos distintos y avisa truncado", () => {
  const texto = Array.from({ length: 21 }, (_, i) => `${uuidDe(i + 1)}:1`).join(",");
  const parseo = parsearItemsPrecarga(texto);
  assert.equal(parseo.items.length, 20);
  assert.equal(parseo.truncado, true);
  assert.equal(parseo.descartados, 0);
  assert.equal(parseo.items[0]?.productoId, uuidDe(1));
  assert.equal(parseo.items[19]?.productoId, uuidDe(20));
});

test("normalizarItemsPrecarga descarta cantidades inválidas y no muta la lista", () => {
  const entrada = [
    { productoId: UUID_A, cantidad: 2 },
    { productoId: UUID_B, cantidad: 1.5 },
    { productoId: "no-es-uuid", cantidad: 1 },
    { productoId: UUID_C, cantidad: 1 },
  ];
  const copia = JSON.parse(JSON.stringify(entrada));

  const normalizado = normalizarItemsPrecarga(entrada);

  assert.deepEqual(normalizado.items, [
    { productoId: UUID_A, cantidad: 2 },
    { productoId: UUID_C, cantidad: 1 },
  ]);
  assert.equal(normalizado.descartados, 2);
  assert.deepEqual(entrada, copia);
});

test("armarRevisionPrecarga calcula precio vigente/oferta, subtotal y totales", () => {
  const productos = [
    productoRevision({ id: UUID_A, nombre: "Blusa", stock_actual: 5, precio_venta: 1000, precio_oferta: 800 }),
    productoRevision({ id: UUID_B, nombre: "Falda", stock_actual: 2, precio_venta: 500 }),
  ];

  const revision = armarRevisionPrecarga({
    items: `${UUID_A}:2,${UUID_B}:1`,
    productos,
    ahora: AHORA,
  });

  assert.equal(revision.lineas.length, 2);
  const blusa = revision.lineas[0]!;
  assert.equal(blusa.productoId, UUID_A);
  assert.equal(blusa.nombre, "Blusa");
  assert.equal(blusa.cantidadPedida, 2);
  assert.equal(blusa.cantidadAplicable, 2);
  assert.equal(blusa.precioVenta, 1000);
  assert.equal(blusa.precioUnitario, 800);
  assert.equal(blusa.esOferta, true);
  assert.equal(blusa.subtotal, 1600);
  assert.equal(blusa.estado, "ok");
  assert.equal(blusa.stockVisible, 5);
  assert.equal(blusa.reservado, 0);

  const falda = revision.lineas[1]!;
  assert.equal(falda.precioUnitario, 500);
  assert.equal(falda.esOferta, false);
  assert.equal(falda.subtotal, 500);

  assert.deepEqual(revision.totales, {
    lineas: 2,
    conAviso: 0,
    unidadesPedidas: 3,
    unidadesAplicables: 3,
    subtotal: 2100,
  });
  assert.equal(revision.hayParaCargar, true);
  // El cálculo es de presentación: no toca el stock real.
  assert.equal(productos[0]?.stock_actual, 5);
});

test("armarRevisionPrecarga respeta el precio promocional resuelto por la página", () => {
  const productos = [productoRevision({ stock_actual: 3, precio_venta: 1000 })];
  const revision = armarRevisionPrecarga({
    items: [{ productoId: UUID_A, cantidad: 2 }],
    productos,
    ahora: AHORA,
    precioUnitarioDe: () => 700,
  });
  assert.equal(revision.lineas[0]?.precioUnitario, 700);
  assert.equal(revision.lineas[0]?.esOferta, true);
  assert.equal(revision.lineas[0]?.subtotal, 1400);

  const sinPromo = armarRevisionPrecarga({
    items: [{ productoId: UUID_A, cantidad: 2 }],
    productos,
    ahora: AHORA,
    precioUnitarioDe: () => null,
  });
  assert.equal(sinPromo.lineas[0]?.precioUnitario, 1000);
  assert.equal(sinPromo.lineas[0]?.esOferta, false);
});

test("armarRevisionPrecarga descuenta reservas vigentes y muestra stock visible", () => {
  const productos = [productoRevision({ stock_actual: 5 })];
  const reservas = [
    reservaDe({ id: "vigente-1", cantidad: 2 }),
    reservaDe({ id: "vigente-2", cantidad: 1 }),
    reservaDe({ id: "vencida", cantidad: 4, vence_en: "2026-12-17T11:00:00.000Z" }),
    reservaDe({ id: "convertida", cantidad: 4, estado: "convertida" }),
    reservaDe({ id: "otro-producto", producto_id: UUID_B, cantidad: 4 }),
  ];
  const copiaProductos = JSON.parse(JSON.stringify(productos));
  const copiaReservas = JSON.parse(JSON.stringify(reservas));

  const revision = armarRevisionPrecarga({
    items: `${UUID_A}:4`,
    productos,
    reservas,
    ahora: AHORA,
  });

  const linea = revision.lineas[0]!;
  assert.equal(linea.stockVisible, 2);
  assert.equal(linea.reservado, 3);
  assert.equal(linea.cantidadPedida, 4);
  assert.equal(linea.cantidadAplicable, 2);
  assert.equal(linea.estado, "ajustada");
  assert.equal(linea.subtotal, 2000);
  assert.equal(revision.totales.unidadesAplicables, 2);
  assert.equal(revision.totales.conAviso, 1);
  // Nada de esto modifica el stock real ni las reservas.
  assert.deepEqual(productos, copiaProductos);
  assert.deepEqual(reservas, copiaReservas);
});

test("armarRevisionPrecarga marca sin_stock cuando las reservas usan todo el stock", () => {
  const revision = armarRevisionPrecarga({
    items: `${UUID_A}:2`,
    productos: [productoRevision({ stock_actual: 5 })],
    reservas: [reservaDe({ cantidad: 5 })],
    ahora: AHORA,
  });
  const linea = revision.lineas[0]!;
  assert.equal(linea.estado, "sin_stock");
  assert.equal(linea.stockVisible, 0);
  assert.equal(linea.reservado, 5);
  assert.equal(linea.cantidadAplicable, 0);
  assert.equal(linea.subtotal, 0);
  assert.equal(revision.hayParaCargar, true);

  const agotado = armarRevisionPrecarga({
    items: `${UUID_A}:2`,
    productos: [productoRevision({ stock_actual: 0 })],
    ahora: AHORA,
  });
  assert.equal(agotado.lineas[0]?.estado, "sin_stock");
  assert.equal(agotado.hayParaCargar, false);
});

test("armarRevisionPrecarga informa productos no encontrados sin romper los totales", () => {
  const revision = armarRevisionPrecarga({
    items: `${UUID_C}:2,${UUID_A}:1`,
    productos: [productoRevision({ stock_actual: 1 })],
    ahora: AHORA,
  });

  const faltante = revision.lineas[0]!;
  assert.equal(faltante.estado, "no_encontrado");
  assert.equal(faltante.nombre, "");
  assert.equal(faltante.cantidadAplicable, 0);
  assert.equal(faltante.stockVisible, 0);
  assert.equal(faltante.subtotal, 0);
  assert.equal(revision.lineas[1]?.estado, "ok");
  assert.equal(revision.totales.lineas, 2);
  assert.equal(revision.totales.conAviso, 1);
  assert.equal(revision.totales.unidadesPedidas, 3);
  assert.equal(revision.totales.unidadesAplicables, 1);
  assert.equal(revision.totales.subtotal, 1000);
});

test("armarRevisionPrecarga integra descartados, duplicados y ajustes en los totales", () => {
  const revision = armarRevisionPrecarga({
    items: `${UUID_A}:2,roto,${UUID_A}:1,${UUID_B}:99,${UUID_C}:1`,
    productos: [
      productoRevision({ id: UUID_A, nombre: "Blusa", stock_actual: 5, precio_venta: 1000 }),
      productoRevision({ id: UUID_B, nombre: "Falda", stock_actual: 2, precio_venta: 500 }),
    ],
    ahora: AHORA,
  });

  assert.deepEqual(
    revision.lineas.map((linea) => [linea.productoId, linea.cantidadPedida, linea.cantidadAplicable, linea.estado]),
    [
      [UUID_A, 3, 3, "ok"],
      [UUID_B, 99, 2, "ajustada"],
      [UUID_C, 1, 0, "no_encontrado"],
    ],
  );
  assert.equal(revision.descartados, 1);
  assert.equal(revision.duplicados, 1);
  assert.equal(revision.truncado, false);
  assert.equal(revision.totales.lineas, 3);
  assert.equal(revision.totales.conAviso, 2);
  assert.equal(revision.totales.unidadesPedidas, 103);
  assert.equal(revision.totales.unidadesAplicables, 5);
  assert.equal(revision.totales.subtotal, 4000);
  assert.equal(revision.hayParaCargar, true);
});

test("armarRevisionPrecarga sin items devuelve una revisión vacía", () => {
  const revision = armarRevisionPrecarga({
    items: "",
    productos: [productoRevision()],
    ahora: AHORA,
  });
  assert.deepEqual(revision.lineas, []);
  assert.deepEqual(revision.totales, {
    lineas: 0,
    conAviso: 0,
    unidadesPedidas: 0,
    unidadesAplicables: 0,
    subtotal: 0,
  });
  assert.equal(revision.hayParaCargar, false);
});

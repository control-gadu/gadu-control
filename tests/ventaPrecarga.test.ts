import { test } from "node:test";
import assert from "node:assert/strict";

import {
  armarRevisionPrecarga,
  cantidadCargableDeLinea,
  dependenciasPrecargaVenta,
  normalizarItemsPrecarga,
  parsearItemsPrecarga,
  planificarCargaRevisionPrecarga,
  type ProductoRevision,
} from "../src/lib/ventaPrecarga.ts";
import { urlCargaVenta, urlVenta } from "../src/lib/catalogo.ts";
import {
  stockVisible,
  type ReservaEncargo,
} from "../src/lib/reservaEncargo.ts";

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

/* -------------------------------------------------------------------------- */
/* R3 — Reservas desde la revisión previa y flujo Reservar → Cargar venta     */
/* -------------------------------------------------------------------------- */

test("R3: reservar actualiza en vivo stock visible, reservado y estado de la fila", () => {
  const productos = [productoRevision({ stock_actual: 3 })];
  const items = `${UUID_A}:2`;

  const antes = armarRevisionPrecarga({
    items,
    productos,
    reservas: [],
    ahora: AHORA,
  });
  assert.equal(antes.lineas[0]?.stockVisible, 3);
  assert.equal(antes.lineas[0]?.reservado, 0);
  assert.equal(antes.lineas[0]?.estado, "ok");
  assert.equal(cantidadCargableDeLinea(antes.lineas[0]!), 2);

  // Misma revisión (mismos productos/items) con la reserva recién creada.
  const reserva = reservaDe({ id: "r3", cantidad: 2 });
  const despues = armarRevisionPrecarga({
    items,
    productos,
    reservas: [reserva],
    ahora: AHORA,
  });
  assert.equal(despues.lineas[0]?.stockVisible, 1);
  assert.equal(despues.lineas[0]?.reservado, 2);
  assert.equal(despues.lineas[0]?.cantidadAplicable, 1);
  assert.equal(despues.lineas[0]?.estado, "ajustada");
  assert.equal(cantidadCargableDeLinea(despues.lineas[0]!), 2);
  assert.equal(despues.hayParaCargar, true);
  // Sigue sin tocar el stock real.
  assert.equal(productos[0]?.stock_actual, 3);
});

test("R3: planificarCargaRevisionPrecarga usa reservas vigentes que cubren el faltante", () => {
  const productos = [
    productoRevision({ id: UUID_A, stock_actual: 5 }),
    productoRevision({ id: UUID_B, stock_actual: 4, precio_venta: 500 }),
  ];
  const reservas = [
    reservaDe({
      id: "r-temprana",
      producto_id: UUID_A,
      cantidad: 2,
      vence_en: "2026-12-17T15:00:00.000Z",
    }),
    reservaDe({
      id: "r-tarde",
      producto_id: UUID_A,
      cantidad: 1,
      vence_en: "2026-12-17T16:00:00.000Z",
    }),
    reservaDe({
      id: "r-nunca",
      producto_id: UUID_A,
      cantidad: 2,
      vence_en: "2026-12-17T18:00:00.000Z",
    }),
    reservaDe({
      id: "r-vencida",
      producto_id: UUID_A,
      cantidad: 9,
      vence_en: "2026-12-17T11:00:00.000Z",
    }),
    reservaDe({
      id: "r-B",
      producto_id: UUID_B,
      cantidad: 1,
      vence_en: "2026-12-17T17:00:00.000Z",
    }),
  ];

  const revision = armarRevisionPrecarga({
    items: `${UUID_A}:3,${UUID_B}:1,${UUID_C}:2`,
    productos,
    reservas,
    ahora: AHORA,
  });
  // A: visible 0, reservado 5 (sólo las 3 vigentes). B: visible 3, reservado 1.
  assert.equal(revision.lineas[0]?.stockVisible, 0);
  assert.equal(revision.lineas[0]?.reservado, 5);
  assert.equal(revision.lineas[1]?.stockVisible, 3);
  assert.equal(revision.lineas[2]?.estado, "no_encontrado");

  const plan = planificarCargaRevisionPrecarga({
    lineas: revision.lineas,
    reservas,
    ahora: AHORA,
  });

  // A necesita 3: se usan las 2 que vencen antes + 1 y se detiene antes de la
  // tercera (ya cubrió el faltante). B no necesita reserva. La no encontrada
  // no entra. La vencida se ignora.
  assert.deepEqual(plan.reservasEnVenta, ["r-temprana", "r-tarde"]);
  assert.deepEqual(plan.items, [
    { productoId: UUID_A, cantidad: 3, reservasIds: ["r-temprana", "r-tarde"] },
    { productoId: UUID_B, cantidad: 1, reservasIds: [] },
  ]);
});

test("R3: sin reservas o con faltante parcial, Cargar venta no inventa unidades", () => {
  const productos = [productoRevision({ stock_actual: 2 })];
  const sinReservas = armarRevisionPrecarga({
    items: `${UUID_A}:4`,
    productos,
    ahora: AHORA,
  });
  const planSin = planificarCargaRevisionPrecarga({
    lineas: sinReservas.lineas,
    reservas: [],
    ahora: AHORA,
  });
  assert.deepEqual(planSin.reservasEnVenta, []);
  assert.deepEqual(planSin.items, [
    { productoId: UUID_A, cantidad: 2, reservasIds: [] },
  ]);

  const reservas = [reservaDe({ id: "r-parcial", cantidad: 1 })];
  const conReserva = armarRevisionPrecarga({
    items: `${UUID_A}:4`,
    productos,
    reservas,
    ahora: AHORA,
  });
  const planParcial = planificarCargaRevisionPrecarga({
    lineas: conReserva.lineas,
    reservas,
    ahora: AHORA,
  });
  assert.deepEqual(planParcial.reservasEnVenta, ["r-parcial"]);
  assert.deepEqual(planParcial.items, [
    { productoId: UUID_A, cantidad: 2, reservasIds: ["r-parcial"] },
  ]);
});

test("R3: Reservar → Cargar venta → confirmar convierte la reserva sin doble descuento", () => {
  const stockInicial = 3;
  const producto = { id: UUID_A, stock_actual: stockInicial };
  const items = `${UUID_A}:2`;
  const reserva = reservaDe({ id: "r-venta", cantidad: 2 });

  // 1. Revisión luego de reservar: el stock visible cae a 1 y hay 2 reservadas.
  const revision = armarRevisionPrecarga({
    items,
    productos: [productoRevision({ stock_actual: stockInicial })],
    reservas: [reserva],
    ahora: AHORA,
  });
  assert.equal(revision.lineas[0]?.stockVisible, 1);
  assert.equal(revision.lineas[0]?.reservado, 2);

  // 2. Cargar venta agrega el ID de la reserva que cubre el faltante.
  const plan = planificarCargaRevisionPrecarga({
    lineas: revision.lineas,
    reservas: [reserva],
    ahora: AHORA,
  });
  assert.deepEqual(plan.reservasEnVenta, ["r-venta"]);
  assert.equal(plan.items[0]?.cantidad, 2);

  // 3. La venta descuenta 2 del stock real: 3 - 2 = 1.
  const productoTrasVenta = { ...producto, stock_actual: stockInicial - 2 };

  // 4. Al convertir la reserva usada (mismo camino que confirmarVenta), ya no
  // vuelve a restarse del stock visible: queda 1, no 0 (ni negativo).
  const convertida: ReservaEncargo = {
    ...reserva,
    estado: "convertida",
    venta_id: "venta-1",
  };
  assert.equal(
    stockVisible(productoTrasVenta, [convertida], AHORA),
    1,
  );
  // Si la reserva hubiera quedado vigente, se descontaría dos veces.
  assert.equal(stockVisible(productoTrasVenta, [reserva], AHORA), 0);
});

/* -------------------------------------------------------------------------- */
/* R4-B1 — Ubicación del producto en la revisión previa                       */
/* -------------------------------------------------------------------------- */

test("R4-B1: armarRevisionPrecarga propaga ubicacion normalizada sin mutar el producto", () => {
  const UUID_D = "44444444-4444-4444-8444-444444444444";
  const productos = [
    productoRevision({
      id: UUID_A,
      nombre: "Blusa",
      ubicacion: "  Local · Estante A2  ",
    }),
    productoRevision({
      id: UUID_B,
      nombre: "Falda",
      ubicacion: "Depósito",
    }),
    productoRevision({
      id: UUID_C,
      nombre: "Camisa",
      ubicacion: "   ",
    }),
    productoRevision({
      id: UUID_D,
      nombre: "Pantalón",
      ubicacion: null,
    }),
  ];
  const copia = JSON.parse(JSON.stringify(productos));

  const revision = armarRevisionPrecarga({
    items: `${UUID_A}:1,${UUID_B}:1,${UUID_C}:1,${UUID_D}:1,55555555-5555-4555-8555-555555555555:1`,
    productos,
    ahora: AHORA,
  });

  assert.equal(revision.lineas[0]?.ubicacion, "Local · Estante A2");
  assert.equal(revision.lineas[1]?.ubicacion, "Depósito");
  assert.equal(revision.lineas[2]?.ubicacion, null);
  assert.equal(revision.lineas[3]?.ubicacion, null);
  assert.equal(revision.lineas[4]?.ubicacion, null);
  assert.equal(revision.lineas[4]?.estado, "no_encontrado");

  // La normalización es sólo de presentación: el producto original queda
  // igual (mismo string con espacios y mismo null/undefined).
  assert.deepEqual(productos, copia);
  assert.equal(productos[0]?.ubicacion, "  Local · Estante A2  ");
});

test("R4-B1: un producto sin campo ubicacion sigue funcionando (null en la fila)", () => {
  const revision = armarRevisionPrecarga({
    items: `${UUID_A}:1`,
    productos: [productoRevision({ ubicacion: undefined })],
    ahora: AHORA,
  });
  assert.equal(revision.lineas[0]?.ubicacion, null);
  assert.equal(revision.lineas[0]?.estado, "ok");
});

/* -------------------------------------------------------------------------- */
/* Fase 172 — enlace de WhatsApp con 3 productos (con variantes en el nombre)  */
/* -------------------------------------------------------------------------- */

test("3 productos con variantes: link → revisión previa completa → Ir a la venta", () => {
  const productos = [
    productoRevision({
      id: UUID_A,
      nombre: "Remera roja talle S",
      stock_actual: 4,
      precio_venta: 5000,
    }),
    productoRevision({
      id: UUID_B,
      nombre: "Remera azul talle M",
      stock_actual: 2,
      precio_venta: 5000,
    }),
    productoRevision({
      id: UUID_C,
      nombre: "Aritos dorados",
      stock_actual: 10,
      precio_venta: 2000,
    }),
  ];

  const pedido = [
    { productoId: UUID_A, cantidad: 1 },
    { productoId: UUID_B, cantidad: 2 },
    { productoId: UUID_C, cantidad: 3 },
  ];

  // Mismo armado que usa la consulta del catálogo ("Para cargar la venta:").
  const link = urlVenta({ items: pedido, referido: "vendedora-1" });
  assert.match(link, /^\/ventas\/nueva\?/);
  const query = link.split("?")[1] ?? "";
  const params = new URLSearchParams(query);
  assert.equal(params.get("ref"), "vendedora-1");
  const itemsParam = params.get("items");
  assert.ok(itemsParam);
  const parseo = parsearItemsPrecarga(itemsParam);
  assert.equal(parseo.items.length, 3);
  assert.equal(parseo.descartados, 0);

  // La revisión previa muestra los 3 (nombre, cantidad pedida y aplicable,
  // precio y subtotal) y el total estimado del lote completo.
  const revision = armarRevisionPrecarga({
    items: itemsParam,
    productos,
    ahora: AHORA,
  });
  assert.equal(revision.lineas.length, 3);
  assert.deepEqual(
    revision.lineas.map((l) => [l.nombre, l.cantidadPedida, l.cantidadAplicable]),
    [
      ["Remera roja talle S", 1, 1],
      ["Remera azul talle M", 2, 2],
      ["Aritos dorados", 3, 3],
    ],
  );
  assert.deepEqual(revision.totales, {
    lineas: 3,
    conAviso: 0,
    unidadesPedidas: 6,
    unidadesAplicables: 6,
    subtotal: 21000,
  });
  assert.equal(revision.hayParaCargar, true);

  // "Ir a la venta" transfiere el lote completo (los 3 ítems) al carrito.
  const plan = planificarCargaRevisionPrecarga({
    lineas: revision.lineas,
    reservas: [],
    ahora: AHORA,
  });
  assert.deepEqual(
    plan.items.map((i) => [i.productoId, i.cantidad]),
    [
      [UUID_A, 1],
      [UUID_B, 2],
      [UUID_C, 3],
    ],
  );
  assert.deepEqual(plan.reservasEnVenta, []);
});

test("pack de 3 productos: la revisión muestra TODAS las líneas, cantidades, subtotales, total y stock", () => {
  const productos = [
    productoRevision({
      id: UUID_A,
      nombre: "Remera roja",
      stock_actual: 5,
      precio_venta: 1000,
    }),
    productoRevision({
      id: UUID_B,
      nombre: "Pantalón",
      stock_actual: 1,
      precio_venta: 2000,
    }),
    productoRevision({
      id: UUID_C,
      nombre: "Zapatilla",
      stock_actual: 0,
      precio_venta: 5000,
    }),
  ];

  const revision = armarRevisionPrecarga({
    items: `${UUID_A}:2,${UUID_B}:3,${UUID_C}:1`,
    productos,
    ahora: AHORA,
  });

  assert.equal(revision.lineas.length, 3);
  assert.deepEqual(
    revision.lineas.map((l) => [
      l.nombre,
      l.cantidadPedida,
      l.cantidadAplicable,
      l.stockVisible,
      l.subtotal,
      l.estado,
    ]),
    [
      ["Remera roja", 2, 2, 5, 2000, "ok"],
      ["Pantalón", 3, 1, 1, 2000, "ajustada"],
      ["Zapatilla", 1, 0, 0, 0, "sin_stock"],
    ],
  );
  assert.deepEqual(revision.totales, {
    lineas: 3,
    conAviso: 2,
    unidadesPedidas: 6,
    unidadesAplicables: 3,
    subtotal: 4000,
  });
  assert.equal(revision.hayParaCargar, true);
  assert.equal(revision.truncado, false);
  assert.equal(revision.descartados, 0);
});

/* -------------------------------------------------------------------------- */
/* Regresión ?items=...&vender=1 hacia el catálogo (Tramo 2)                  */
/* -------------------------------------------------------------------------- */

test("urlCargaVenta multi-item genera enlace al catálogo con vender=1 y ítems", () => {
  const url = urlCargaVenta({
    negocioSlug: "couture-boutique",
    items: [
      { productoId: UUID_A, productoSlug: "perfume-vainilla-30-ml", cantidad: 2 },
      { productoId: UUID_B, productoSlug: "botella-clik", cantidad: 1 },
    ],
    referido: "11111111-1111-4111-8111-111111111111",
  });

  assert.ok(url);
  assert.match(url, /^\/catalogo\/couture-boutique\?/);
  assert.match(url, /vender=1/);
  const params = new URLSearchParams(url.split("?")[1] ?? "");
  assert.equal(params.get("items"), `${UUID_A}:2,${UUID_B}:1`);
  assert.equal(params.get("vender"), "1");
  assert.equal(params.get("ref"), "11111111-1111-4111-8111-111111111111");
  assert.doesNotMatch(url, /\/ventas\/nueva/);
  assert.doesNotMatch(url, /nombre|apellido|whatsapp|tel[eé]fono|cliente=|comprador/i);
});

test("parsearItemsPrecarga recupera los ítems del enlace del catálogo (vender=1)", () => {
  const enlace = `/catalogo/couture-boutique?items=${UUID_A}:2,${UUID_B}:1&vender=1`;
  const params = new URLSearchParams(enlace.split("?")[1] ?? "");
  const items = params.get("items") ?? "";

  const parseo = parsearItemsPrecarga(items);
  assert.equal(parseo.items.length, 2);
  assert.deepEqual(parseo.items, [
    { productoId: UUID_A, cantidad: 2 },
    { productoId: UUID_B, cantidad: 1 },
  ]);
  assert.equal(parseo.descartados, 0);
  assert.equal(parseo.truncado, false);
});

test("urlCargaVenta con un ítem sigue usando la ficha pública (no /ventas/nueva)", () => {
  const url = urlCargaVenta({
    negocioSlug: "couture-boutique",
    items: [{ productoId: UUID_A, productoSlug: "perfume-vainilla-30-ml", cantidad: 2 }],
  });
  assert.ok(url);
  assert.match(url, /^\/catalogo\/couture-boutique\/perfume-vainilla-30-ml\?/);
  assert.match(url, /vender=1/);
  assert.doesNotMatch(url, /\/ventas\/nueva/);
});

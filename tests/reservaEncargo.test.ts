import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MS_POR_HORA,
  PLAZOS_RESERVA_ENCARGO_RAPIDOS,
  PLAZO_RESERVA_MAX_HORAS,
  PLAZO_RESERVA_MIN_HORAS,
  calcularVencimiento,
  estadoReserva,
  filtrarReservasVigentes,
  momentoEnMs,
  normalizarPlazoHoras,
  normalizarReservasEncargo,
  productoDeslistado,
  stockVisible,
  type ReservaEncargo,
} from "../src/lib/reservaEncargo.ts";

/**
 * Reserva por encargo: lógica pura de vencimiento y stock visible.
 *
 * El stock real (`stock_actual`) nunca se modifica: las reservas vigentes se
 * restan al calcular `stockVisible()` y dejan de hacerlo al vencer.
 */

const AHORA = Date.parse("2026-12-17T12:00:00.000Z");

function reserva(parcial: Partial<ReservaEncargo> = {}): ReservaEncargo {
  return {
    id: "r1",
    producto_id: "p1",
    cantidad: 1,
    plazo_horas: 5,
    creada_en: "2026-12-17T11:00:00.000Z",
    vence_en: "2026-12-17T17:00:00.000Z",
    estado: "vigente",
    ...parcial,
  };
}

test("expone los plazos rápidos y los límites del plazo", () => {
  assert.deepEqual([...PLAZOS_RESERVA_ENCARGO_RAPIDOS], [5, 10]);
  assert.equal(PLAZO_RESERVA_MIN_HORAS, 1);
  assert.equal(PLAZO_RESERVA_MAX_HORAS, 168);
  assert.equal(MS_POR_HORA, 3_600_000);
});

test("normalizarPlazoHoras acepta enteros dentro de rango y rechaza el resto", () => {
  assert.equal(normalizarPlazoHoras(5), 5);
  assert.equal(normalizarPlazoHoras(10), 10);
  assert.equal(normalizarPlazoHoras("24"), 24);
  assert.equal(normalizarPlazoHoras("  8  "), 8);
  assert.equal(normalizarPlazoHoras(PLAZO_RESERVA_MIN_HORAS), 1);
  assert.equal(normalizarPlazoHoras(PLAZO_RESERVA_MAX_HORAS), 168);

  for (const invalido of [0, -1, 1.5, 169, "", "   ", "abc", null, undefined, NaN, Infinity]) {
    assert.equal(normalizarPlazoHoras(invalido), null, `debería rechazar: ${String(invalido)}`);
  }
});

test("calcularVencimiento suma las horas al momento de creación", () => {
  assert.equal(
    calcularVencimiento("2026-12-17T12:00:00.000Z", 5),
    "2026-12-17T17:00:00.000Z",
  );
  assert.equal(
    calcularVencimiento(AHORA, 10),
    "2026-12-17T22:00:00.000Z",
  );
  assert.equal(
    calcularVencimiento(new Date(AHORA), 24),
    "2026-12-18T12:00:00.000Z",
  );
  assert.equal(calcularVencimiento("no-es-fecha", 5), null);
  assert.equal(calcularVencimiento(AHORA, 0), null);
});

test("estadoReserva: vigente antes del vencimiento y vencida en el límite", () => {
  const base = reserva({ vence_en: "2026-12-17T17:00:00.000Z" });
  assert.equal(estadoReserva(base, AHORA), "vigente");
  assert.equal(estadoReserva(base, "2026-12-17T16:59:59.999Z"), "vigente");
  assert.equal(estadoReserva(base, "2026-12-17T17:00:00.000Z"), "vencida");
  assert.equal(estadoReserva(base, "2026-12-17T17:00:00.001Z"), "vencida");
  assert.equal(estadoReserva(base, new Date("2026-12-17T18:00:00Z")), "vencida");
});

test("estadoReserva respeta los estados terminales convertida y liberada", () => {
  const vencidaPorTiempo = reserva({ estado: "convertida", vence_en: "2026-01-01T00:00:00.000Z" });
  assert.equal(estadoReserva(vencidaPorTiempo, AHORA), "convertida");

  const liberada = reserva({ estado: "liberada", vence_en: "2026-01-01T00:00:00.000Z" });
  assert.equal(estadoReserva(liberada, AHORA), "liberada");

  assert.equal(estadoReserva(reserva({ estado: "vencida" }), AHORA), "vencida");
});

test("estadoReserva trata fechas inválidas como vencidas y acepta null", () => {
  assert.equal(estadoReserva(reserva({ vence_en: "no-es-fecha" }), AHORA), "vencida");
  assert.equal(estadoReserva(reserva({ vence_en: "" }), AHORA), "vencida");
  assert.equal(estadoReserva(null, AHORA), "vencida");
  assert.equal(estadoReserva(reserva(), Number.NaN), "vencida");
});

test("momentoEnMs acepta Date, ISO y epoch; NaN si no se puede leer", () => {
  assert.equal(momentoEnMs(AHORA), AHORA);
  assert.equal(momentoEnMs(new Date(AHORA)), AHORA);
  assert.equal(momentoEnMs(new Date(AHORA).toISOString()), AHORA);
  assert.ok(Number.isNaN(momentoEnMs("no-es-fecha")));
  assert.ok(Number.isNaN(momentoEnMs(Number.NaN)));
});

test("filtrarReservasVigentes descarta vencidas/convertidas/liberadas sin mutar", () => {
  const reservas = Object.freeze([
    reserva({ id: "vigente-1" }),
    reserva({ id: "vencida-1", vence_en: "2026-12-17T11:00:00.000Z" }),
    reserva({ id: "convertida-1", estado: "convertida" }),
    reserva({ id: "liberada-1", estado: "liberada" }),
    reserva({ id: "vigente-2", vence_en: "2026-12-17T17:00:00.000Z" }),
  ]);

  const resultado = filtrarReservasVigentes(reservas, AHORA);
  assert.deepEqual(
    resultado.map((fila) => fila.id),
    ["vigente-1", "vigente-2"],
  );
  assert.equal(reservas.length, 5);
  assert.equal(filtrarReservasVigentes(null, AHORA).length, 0);
  assert.equal(filtrarReservasVigentes(undefined, AHORA).length, 0);
});

test("stockVisible resta sólo reservas vigentes del mismo producto", () => {
  const producto = { id: "p1", stock_actual: 5 };
  const reservas = [
    reserva({ id: "r1", producto_id: "p1", cantidad: 2 }),
    reserva({ id: "r2", producto_id: "p1", cantidad: 1 }),
    reserva({ id: "otro", producto_id: "p2", cantidad: 4 }),
    reserva({ id: "vencida", producto_id: "p1", cantidad: 3, vence_en: "2026-12-17T11:00:00.000Z" }),
    reserva({ id: "convertida", producto_id: "p1", cantidad: 2, estado: "convertida" }),
    reserva({ id: "liberada", producto_id: "p1", cantidad: 2, estado: "liberada" }),
  ];

  assert.equal(stockVisible(producto, reservas, AHORA), 2);
  assert.equal(producto.stock_actual, 5, "stock_actual real no se toca");
});

test("stockVisible nunca es negativo si las reservas superan el stock", () => {
  const producto = { id: "p1", stock_actual: 2 };
  const reservas = [
    reserva({ id: "r1", cantidad: 2 }),
    reserva({ id: "r2", cantidad: 3 }),
  ];
  assert.equal(stockVisible(producto, reservas, AHORA), 0);
});

test("stockVisible libera el stock visible justo al vencer la reserva", () => {
  const producto = { id: "p1", stock_actual: 4 };
  const reservaDe5 = reserva({ cantidad: 3, vence_en: "2026-12-17T17:00:00.000Z" });

  assert.equal(stockVisible(producto, [reservaDe5], "2026-12-17T16:59:59.999Z"), 1);
  assert.equal(stockVisible(producto, [reservaDe5], "2026-12-17T17:00:00.000Z"), 4);
});

test("stockVisible tolera stock inválido y reservas vacías", () => {
  assert.equal(stockVisible(null, [], AHORA), 0);
  assert.equal(stockVisible({ id: "p1", stock_actual: Number.NaN }, [], AHORA), 0);
  assert.equal(stockVisible({ id: "p1", stock_actual: 3 }, null, AHORA), 3);
  assert.equal(stockVisible({ id: "p1", stock_actual: 3 }, [], AHORA), 3);
  assert.equal(
    stockVisible(
      { id: "p1", stock_actual: 3 },
      [reserva({ cantidad: Number.NaN })],
      AHORA,
    ),
    3,
  );
});

test("stockVisible no modifica el producto ni las reservas recibidas", () => {
  const producto = Object.freeze({ id: "p1", stock_actual: 4 });
  const reservas = Object.freeze([Object.freeze(reserva({ cantidad: 2 }))]);
  assert.equal(stockVisible(producto, reservas, AHORA), 2);
  assert.deepEqual(producto, { id: "p1", stock_actual: 4 });
  assert.equal(reservas[0]?.cantidad, 2);
});

test("productoDeslistado es true sólo cuando el stock visible llega a cero", () => {
  const producto = { id: "p1", stock_actual: 2 };
  assert.equal(
    productoDeslistado(producto, [reserva({ cantidad: 1 })], AHORA),
    false,
  );
  assert.equal(
    productoDeslistado(producto, [reserva({ cantidad: 2 })], AHORA),
    true,
  );
  assert.equal(
    productoDeslistado(producto, [reserva({ cantidad: 5 })], AHORA),
    true,
  );
  assert.equal(
    productoDeslistado(
      producto,
      [reserva({ cantidad: 2, vence_en: "2026-12-17T11:00:00.000Z" })],
      AHORA,
    ),
    false,
  );
});

test("convertir una reserva en venta deja de restar stock visible (sin doble descuento)", () => {
  const producto = { id: "p1", stock_actual: 5 };
  const vigente = reserva({ cantidad: 2 });
  assert.equal(stockVisible(producto, [vigente], AHORA), 3);

  const convertida = reserva({
    cantidad: 2,
    estado: "convertida",
    venta_id: "venta-1",
  });
  // La venta ya descontó el stock real; la reserva convertida no vuelve a restar.
  assert.equal(stockVisible(producto, [convertida], AHORA), 5);
  assert.equal(producto.stock_actual, 5);
});

test("normalizarReservasEncargo sanea JSON sin confiar y descarta basura", () => {
  const resultado = normalizarReservasEncargo([
    {
      id: "r1",
      producto_id: "p1",
      cantidad: 2,
      plazo_horas: 5,
      creada_en: "2026-12-17T11:00:00.000Z",
      vence_en: "2026-12-17T16:00:00.000Z",
      estado: "vigente",
      cliente_nombre: "  Ana  ",
    },
    // Duplicado por id: se descarta.
    { id: "r1", producto_id: "p2", cantidad: 1, creada_en: "2026-12-17T11:00:00.000Z", vence_en: "2026-12-17T12:00:00.000Z" },
    null,
    "basura",
    { id: "sin-producto", cantidad: 1, creada_en: "2026-12-17T11:00:00.000Z", vence_en: "2026-12-17T12:00:00.000Z" },
    { id: "sin-fecha", producto_id: "p1", cantidad: 1 },
    { id: "cantidad-cero", producto_id: "p1", cantidad: 0, creada_en: "2026-12-17T11:00:00.000Z", vence_en: "2026-12-17T12:00:00.000Z" },
    {
      id: "r2",
      producto_id: "p2",
      cantidad: 1,
      creada_en: "2026-12-17T11:00:00.000Z",
      vence_en: "2026-12-17T12:00:00.000Z",
      estado: "estado-raro",
    },
  ]);

  assert.equal(resultado.length, 2);
  assert.equal(resultado[0]?.id, "r1");
  assert.equal(resultado[0]?.cliente_nombre, "Ana");
  assert.equal(resultado[1]?.id, "r2");
  assert.equal(resultado[1]?.estado, "vigente");
  assert.equal(normalizarReservasEncargo("no-es-array").length, 0);
  assert.equal(normalizarReservasEncargo(null).length, 0);
});

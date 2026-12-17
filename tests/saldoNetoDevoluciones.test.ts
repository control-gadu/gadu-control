import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  calcularRadar,
  saldoCuota,
  saldoNetoVenta,
  saldosNetosDeCuotas,
  saldosNetosPorCuota,
} from "../src/lib/domain.ts";
import type { Cliente, Cuota, Venta } from "../src/types/models.ts";

/**
 * Tramo D2 — Saldo neto ante devoluciones parciales.
 *
 * Una devolución parcial suma `ventas.devuelto_total` pero deja las cuotas
 * intactas. Los helpers reparten ese monto sobre el saldo impago (de la cuota
 * más antigua a la más nueva) para que la deuda, el radar y los exportes no
 * queden inflados.
 */

const HOY = "2026-11-11";

function crearVenta(parcial: Partial<Venta> = {}): Venta {
  return {
    id: "venta-1",
    user_id: "u",
    cliente_id: "cliente-1",
    fecha: "2026-10-01T12:00:00.000Z",
    total: 15000,
    tipo_pago: "credito",
    frecuencia_cuotas: "semanal",
    cantidad_cuotas: 3,
    estado: "activa",
    notas: null,
    created_at: "2026-01-01T00:00:00.000Z",
    ...parcial,
  };
}

function crearCuota(
  id: string,
  numero_cuota: number,
  monto: number,
  extra: Partial<Cuota> = {},
): Cuota {
  return {
    id,
    user_id: "u",
    venta_id: "venta-1",
    numero_cuota,
    monto,
    monto_pagado: 0,
    fecha_vencimiento: HOY,
    estado: "pendiente",
    fecha_pago: null,
    created_at: "2026-01-01T00:00:00.000Z",
    ...extra,
  };
}

function crearCliente(id = "cliente-1"): Cliente {
  return {
    id,
    user_id: "u",
    nombre: "Ana Pérez",
    telefono: null,
    direccion: null,
    notas: null,
    activo: true,
    created_at: "2026-01-01T00:00:00.000Z",
  };
}

/* -------------------------------------------------------------------------- */
/* Helper: saldo neto de la venta                                              */
/* -------------------------------------------------------------------------- */

test("saldoNetoVenta sin devolución es el saldo de las cuotas", () => {
  const cuotas = [crearCuota("c1", 1, 5000), crearCuota("c2", 2, 5000)];
  assert.equal(saldoNetoVenta(crearVenta(), cuotas), 10000);
});

test("saldoNetoVenta resta la devolución parcial sin bajar de cero", () => {
  const cuotas = [
    crearCuota("c1", 1, 5000, { monto_pagado: 2000 }),
    crearCuota("c2", 2, 5000),
  ];
  // Saldo bruto 8000; devuelto 3000 → neto 5000.
  assert.equal(saldoNetoVenta(crearVenta({ devuelto_total: 3000 }), cuotas), 5000);
  // Una devolución mayor al saldo impago no genera saldo negativo.
  assert.equal(
    saldoNetoVenta(crearVenta({ devuelto_total: 99000 }), cuotas),
    0,
  );
});

test("saldoNetoVenta devuelve 0 para ventas canceladas o devueltas totales", () => {
  const cuotas = [crearCuota("c1", 1, 5000)];
  assert.equal(
    saldoNetoVenta(crearVenta({ estado: "cancelada" }), cuotas),
    0,
  );
  assert.equal(
    saldoNetoVenta(
      crearVenta({ estado: "devuelta", devolucion_total: true, devuelto_total: 5000 }),
      cuotas,
    ),
    0,
  );
});

test("saldoNetoVenta sin venta conserva el saldo bruto de las cuotas", () => {
  assert.equal(saldoNetoVenta(undefined, [crearCuota("c1", 1, 700)]), 700);
});

/* -------------------------------------------------------------------------- */
/* Helper: saldo neto por cuota                                                */
/* -------------------------------------------------------------------------- */

test("saldosNetosPorCuota descuenta de la cuota más antigua a la más nueva", () => {
  // Desordenadas a propósito: el reparto va por numero_cuota ascendente.
  const cuotas = [
    crearCuota("c3", 3, 5000),
    crearCuota("c1", 1, 5000),
    crearCuota("c2", 2, 5000),
  ];
  const saldos = saldosNetosPorCuota(
    crearVenta({ devuelto_total: 12000 }),
    cuotas,
  );
  assert.equal(saldos.get("c1"), 0);
  assert.equal(saldos.get("c2"), 0);
  assert.equal(saldos.get("c3"), 3000);
  // No muta las cuotas ni el arreglo original.
  assert.equal(cuotas[0].id, "c3");
  assert.equal(cuotas[0].monto, 5000);
  assert.equal(cuotas[0].monto_pagado, 0);
});

test("saldosNetosPorCuota saltea lo ya pagado y respeta pagos parciales", () => {
  const cuotas = [
    crearCuota("c1", 1, 1000, { monto_pagado: 1000, estado: "pagada" }),
    crearCuota("c2", 2, 1000, { monto_pagado: 400 }),
    crearCuota("c3", 3, 1000),
  ];
  // Saldos brutos: 0, 600, 1000. Devuelto 800 → c2 queda en 0, c3 en 800.
  const saldos = saldosNetosPorCuota(
    crearVenta({ devuelto_total: 800 }),
    cuotas,
  );
  assert.equal(saldos.get("c1"), 0);
  assert.equal(saldos.get("c2"), 0);
  assert.equal(saldos.get("c3"), 800);
  const suma = [...saldos.values()].reduce((total, valor) => total + valor, 0);
  assert.equal(suma, saldoNetoVenta(crearVenta({ devuelto_total: 800 }), cuotas));
});

test("saldosNetosPorCuota devuelve 0 en todas si la devolución cubre todo el saldo", () => {
  const cuotas = [crearCuota("c1", 1, 500), crearCuota("c2", 2, 500)];
  const saldos = saldosNetosPorCuota(
    crearVenta({ devuelto_total: 5000 }),
    cuotas,
  );
  assert.deepEqual([...saldos.values()], [0, 0]);
});

test("saldosNetosPorCuota devuelve 0 para ventas canceladas o devueltas totales", () => {
  const cuotas = [crearCuota("c1", 1, 500)];
  assert.equal(
    saldosNetosPorCuota(crearVenta({ estado: "cancelada" }), cuotas).get("c1"),
    0,
  );
  assert.equal(
    saldosNetosPorCuota(crearVenta({ estado: "devuelta" }), cuotas).get("c1"),
    0,
  );
});

test("saldosNetosDeCuotas arma el índice de todas las ventas y tolera huérfanos", () => {
  const ventaConDevolucion = crearVenta({
    id: "venta-a",
    devuelto_total: 300,
  });
  const ventaSinDevolucion = crearVenta({ id: "venta-b", total: 500 });
  const cuotas = [
    crearCuota("a1", 1, 1000, { venta_id: "venta-a" }),
    crearCuota("a2", 2, 1000, { venta_id: "venta-a" }),
    crearCuota("b1", 1, 500, { venta_id: "venta-b" }),
    crearCuota("h1", 1, 400, { venta_id: "venta-inexistente" }),
  ];
  const saldos = saldosNetosDeCuotas(
    [ventaConDevolucion, ventaSinDevolucion],
    cuotas,
  );
  assert.equal(saldos.get("a1"), 700);
  assert.equal(saldos.get("a2"), 1000);
  assert.equal(saldos.get("b1"), 500);
  assert.equal(saldos.get("h1"), 400);
  assert.equal(saldos.size, cuotas.length);
});

/* -------------------------------------------------------------------------- */
/* Radar                                                                       */
/* -------------------------------------------------------------------------- */

test("calcularRadar usa el saldo neto tras una devolución parcial", () => {
  const venta = crearVenta({ devuelto_total: 6000, total: 15000 });
  const cuotas = [
    crearCuota("c1", 1, 5000, { fecha_vencimiento: "2026-11-01" }),
    crearCuota("c2", 2, 5000, { fecha_vencimiento: HOY }),
    crearCuota("c3", 3, 5000, { fecha_vencimiento: "2026-11-20" }),
  ];

  const radar = calcularRadar({
    cuotas,
    ventas: [venta],
    clientes: [crearCliente()],
    pagos: [],
    hoy: HOY,
  });

  // Reparto: c1 = 0 (absorbida), c2 = 4000, c3 = 5000.
  assert.equal(radar.vencidasCount, 0);
  assert.equal(radar.vencidoTotal, 0);
  assert.equal(radar.vencidas.length, 0);
  assert.equal(radar.hoy.length, 1);
  assert.equal(radar.hoy[0].id, "c2");
  assert.equal(radar.hoy[0].saldoNeto, 4000);
  // Los campos crudos de la cuota no se tocan.
  assert.equal(radar.hoy[0].monto, 5000);
  assert.equal(radar.hoy[0].monto_pagado, 0);
  assert.equal(saldoCuota(radar.hoy[0]), 5000);
  assert.equal(radar.aCobrarHoy, 4000);
  assert.equal(radar.proximas.length, 1);
  assert.equal(radar.proximas[0].saldoNeto, 5000);
  assert.equal(radar.carteraTotal, 9000);
  assert.equal(radar.clientesConAtraso, 0);
  // La suma de las listas coincide con la cartera neta.
  const suma = [...radar.hoy, ...radar.vencidas, ...radar.proximas].reduce(
    (total, cuota) => total + cuota.saldoNeto,
    0,
  );
  assert.equal(suma, radar.carteraTotal);
});

/* -------------------------------------------------------------------------- */
/* Estáticos: los consumidores aplican el saldo neto                           */
/* -------------------------------------------------------------------------- */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const useData = leer("src/hooks/useData.ts");
const ventasPage = leer("src/app/ventas/page.tsx");
const clienteDetalle = leer("src/app/clientes/[id]/page.tsx");
const exportExcel = leer("src/lib/exportExcel.ts");
const inicio = leer("src/app/page.tsx");
const notificaciones = leer("src/lib/notificaciones.ts");
const modalCobro = leer("src/components/cobros/RegistrarPagoModal.tsx");

test("useData aplica saldo neto en métricas, clientes y ficha", () => {
  assert.match(useData, /saldosNetosDeCuotas\(ventas, cuotas\)/);
  assert.match(
    useData,
    /const saldosNetos = saldosNetosPorCuota\(venta, venta\.cuotas\)/,
  );
  assert.match(useData, /const saldoVenta = saldoNetoVenta\(venta, cuotasParaSaldo\)/);
  assert.match(useData, /const saldoVenta = saldoNetoVenta\(venta, cuotasDeLaVenta\)/);
});

test("la lista de ventas y la ficha usan el saldo neto", () => {
  assert.match(ventasPage, /import \{[\s\S]*?saldoNetoVenta[\s\S]*?\} from "@\/lib\/domain"/);
  assert.match(ventasPage, /const saldoNeto = saldoNetoVenta\(venta, cuotas\)/);
  assert.match(ventasPage, /saldoNeto <= 0\.01\s*\?\s*"completada"/);
  assert.match(ventasPage, /cuotas\.length > 0\s*\?\s*saldoNeto/);
  assert.match(clienteDetalle, /const saldoNeto = saldoNetoVenta\(venta, venta\.cuotas\)/);
  assert.match(clienteDetalle, /Saldo \{formatMoney\(saldoNeto\)\}/);
  assert.match(clienteDetalle, /cubiertaPorDevolucion/);
  assert.match(clienteDetalle, /Sin saldo/);
});

test("los exportes descuentan la devolución parcial", () => {
  assert.match(exportExcel, /const saldoNeto = saldoNetoVenta\(venta, cuotas\)/);
  assert.match(exportExcel, /saldosNetosPorCuota\(venta, cuotas\)/);
  assert.match(exportExcel, /if \(ventaSinEfecto\(venta\)\) continue;/);
  assert.match(exportExcel, /entradasDevolucion\(venta\)/);
  assert.match(exportExcel, /Math\.max\(0, item\.cantidad - devueltas\)/);
});

test("el radar de inicio y las notificaciones leen el saldo neto", () => {
  assert.match(inicio, /cuota\.saldoNeto/);
  assert.match(notificaciones, /saldosNetosDeCuotas\(ventas, cuotas\)/);
  assert.match(modalCobro, /cuota\.saldoNeto \?\? saldoCuota\(cuota\)/);
});

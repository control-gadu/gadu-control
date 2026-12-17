import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CATEGORIA_REINTEGRO_DEVOLUCION,
  CATEGORIAS_GASTO,
  construirGastoReintegroDevolucion,
  gastosDelDia,
  gastosDelMes,
  utilidadDelMes,
} from "../src/lib/gastos.ts";
import type { Gasto, GastoInput } from "../src/types/models.ts";

/**
 * Tramo D3 — reintegro de una devolución como egreso compensatorio.
 *
 * Reutiliza la tabla `gastos` existente (categoría "reintegros" + notas con
 * venta_id/clave). Así `gastosDelDia` (caja) y `useAdminMetrics` (utilidad)
 * lo descuentan sin tocar `cash_closures` históricos.
 */

const HOY = "2026-12-17";
const VENTA = "11111111-1111-4111-8111-111111111111";
const CLAVE = "22222222-2222-4222-8222-222222222222";

function entrada(extra: Record<string, unknown> = {}) {
  return {
    ventaId: VENTA,
    claveDevolucion: CLAVE,
    clienteNombre: "Ana Pérez",
    motivo: "Cliente devolvió",
    monto: 5000,
    medio: "efectivo" as const,
    fecha: HOY,
    ...extra,
  };
}

function comoGasto(input: GastoInput): Gasto {
  return {
    id: "gasto-reintegro-1",
    user_id: "u-1",
    negocio_id: "n-1",
    proveedor: input.proveedor,
    categoria: input.categoria,
    monto: input.monto,
    medio: input.medio,
    fecha: input.fecha,
    notas: input.notas ?? null,
    activo: true,
    created_at: `${HOY}T12:00:00.000Z`,
    updated_at: `${HOY}T12:00:00.000Z`,
  };
}

test("construirGastoReintegroDevolucion arma un gasto trazable con categoría reintegros", () => {
  const resultado = construirGastoReintegroDevolucion(entrada(), { hoy: HOY });
  assert.equal(resultado.ok, true);
  if (!resultado.ok) return;

  assert.equal(resultado.gasto.categoria, "reintegros");
  assert.equal(resultado.gasto.categoria, CATEGORIA_REINTEGRO_DEVOLUCION);
  assert.equal(resultado.gasto.monto, 5000);
  assert.equal(resultado.gasto.medio, "efectivo");
  assert.equal(resultado.gasto.fecha, HOY);
  assert.match(resultado.gasto.proveedor, /Reintegro de devolución/);
  assert.match(resultado.gasto.proveedor, /Ana Pérez/);
  assert.match(
    resultado.gasto.notas ?? "",
    new RegExp(`venta_id: ${VENTA}`),
  );
  assert.match(
    resultado.gasto.notas ?? "",
    new RegExp(`clave_devolucion: ${CLAVE}`),
  );
  assert.match(resultado.gasto.notas ?? "", /motivo: Cliente devolvió/);
});

test("acepta transferencia y usa la fecha de hoy si no se pasa", () => {
  const resultado = construirGastoReintegroDevolucion(
    entrada({ medio: "transferencia", fecha: undefined }),
    { hoy: HOY },
  );
  assert.equal(resultado.ok, true);
  if (!resultado.ok) return;
  assert.equal(resultado.gasto.medio, "transferencia");
  assert.equal(resultado.gasto.fecha, HOY);
});

test("sin nombre de clienta el proveedor sigue siendo el genérico", () => {
  const resultado = construirGastoReintegroDevolucion(
    entrada({ clienteNombre: "" }),
    { hoy: HOY },
  );
  assert.equal(resultado.ok, true);
  if (!resultado.ok) return;
  assert.equal(resultado.gasto.proveedor, "Reintegro de devolución");
});

test("rechaza venta ausente, monto inválido y medio no permitido", () => {
  const sinVenta = construirGastoReintegroDevolucion(
    entrada({ ventaId: "   " }),
    { hoy: HOY },
  );
  assert.equal(sinVenta.ok, false);
  if (!sinVenta.ok) assert.match(sinVenta.error, /venta/i);

  for (const monto of [0, -50, Number.NaN]) {
    const resultado = construirGastoReintegroDevolucion(entrada({ monto }), {
      hoy: HOY,
    });
    assert.equal(resultado.ok, false, `monto=${String(monto)}`);
    if (!resultado.ok) assert.match(resultado.error, /mayor a cero/i);
  }

  for (const medio of ["otro", "cheque"]) {
    const resultado = construirGastoReintegroDevolucion(
      entrada({ medio: medio as never }),
      { hoy: HOY },
    );
    assert.equal(resultado.ok, false, `medio=${medio}`);
    if (!resultado.ok) assert.match(resultado.error, /efectivo o por transferencia/i);
  }

  const futura = construirGastoReintegroDevolucion(
    entrada({ fecha: "2026-12-18" }),
    { hoy: HOY },
  );
  assert.equal(futura.ok, false);
  if (!futura.ok) assert.match(futura.error, /futura/i);
});

test("las notas quedan dentro del tope de 500 aunque el motivo sea largo", () => {
  const resultado = construirGastoReintegroDevolucion(
    entrada({ motivo: "x".repeat(200) }),
    { hoy: HOY },
  );
  assert.equal(resultado.ok, true);
  if (!resultado.ok) return;
  assert.ok((resultado.gasto.notas ?? "").length <= 500);
  assert.match(resultado.gasto.notas ?? "", new RegExp(`venta_id: ${VENTA}`));
});

test("el reintegro se descuenta de la caja del día y de la utilidad del mes", () => {
  const resultado = construirGastoReintegroDevolucion(
    entrada({ medio: "efectivo" }),
    { hoy: HOY },
  );
  assert.equal(resultado.ok, true);
  if (!resultado.ok) return;

  const reintegro = comoGasto(resultado.gasto);
  const gastoNormal = comoGasto({
    proveedor: "Textiles Sur",
    categoria: "insumos",
    monto: 1000,
    medio: "transferencia",
    fecha: HOY,
    notas: null,
  });

  const dia = gastosDelDia([reintegro, gastoNormal], HOY);
  // Ambos egresos restan: el reintegro en efectivo y el gasto normal por transferencia.
  assert.equal(dia.total, 6000);
  assert.equal(dia.efectivo, 5000);
  assert.equal(dia.transferencia, 1000);
  assert.equal(gastosDelMes([reintegro, gastoNormal], "2026-12").length, 2);
  // La utilidad del mes = cobros − egresos (incluye el reintegro).
  assert.equal(utilidadDelMes(20000, dia.total), 14000);
});

test("la categoría reintegros está entre las sugerencias de gastos", () => {
  assert.ok(CATEGORIAS_GASTO.includes(CATEGORIA_REINTEGRO_DEVOLUCION));
});

/* -------------------------------------------------------------------------- */
/* Estáticos: flujo de devolución                                             */
/* -------------------------------------------------------------------------- */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const devolver = leer("src/components/ventas/devolver-venta-sheet.tsx");
const useData = leer("src/hooks/useData.ts");
const reporte = leer("src/components/admin/devoluciones-reporte.tsx");

test("el flujo de devolución ofrece el reintegro sólo a la dueña y es opcional", () => {
  assert.match(devolver, /const \{ esAdmin \} = useAcceso\(\);/);
  assert.match(devolver, /reintegroActivo/);
  assert.match(devolver, /\{esAdmin \? \([\s\S]*?Reintegro de dinero/);
  assert.match(devolver, /type="checkbox"/);
  assert.match(devolver, /Monto reintegrado/);
  assert.match(devolver, /Medio del reintegro/);
  assert.match(devolver, /<option value="efectivo">Efectivo<\/option>/);
  assert.match(devolver, /<option value="transferencia">Transferencia<\/option>/);
  assert.match(devolver, /Sin marcar no se registra ningún egreso/);
  assert.match(devolver, /if \(reintegroActivo && esAdmin\)/);
});

test("el reintegro se valida antes de la RPC y se guarda recién tras la devolución", () => {
  const iReintegro = devolver.indexOf("construirGastoReintegroDevolucion(");
  const iRpcCall = devolver.indexOf("await registrarDevolucion({");
  const iAplicar = devolver.indexOf("await aplicarDevolucionLocal(venta, resultado)");
  const iCrear = devolver.indexOf("await crearGastoLocal(gastoReintegro)");
  assert.ok(iReintegro >= 0, "falta construirGastoReintegroDevolucion");
  assert.ok(iReintegro < iRpcCall, "el reintegro se arma antes de la RPC");
  assert.ok(iAplicar >= 0, "falta aplicarDevolucionLocal");
  assert.ok(iCrear > iAplicar, "el gasto se crea después de aplicar la devolución");
  const iResultadoOk = devolver.indexOf("if (!resultado.ok)");
  assert.ok(iResultadoOk >= 0 && iCrear > iResultadoOk);
});

test("no toca cierres de caja ni reescribe cash_closures", () => {
  assert.doesNotMatch(devolver, /cash_closures/);
  assert.doesNotMatch(devolver, /cerrarCajaLocal|cerrarCaja/);
  assert.match(devolver, /Los cierres de caja ya guardados no se modifican/);
});

test("caja y balance consumen los gastos (incluido el reintegro) por las reglas vigentes", () => {
  assert.match(useData, /gastosDelDia\(gastos, fecha\)/);
  assert.match(useData, /const egresos = gastosDelDia\(gastos, fecha\)/);
  assert.match(useData, /utilidadDelMes\(cobradoMes, egresosMes\)/);
  assert.match(useData, /db\.gastos\.filter\(\(gasto\) => gasto\.activo !== false\)\.toArray\(\)/);
  // El reporte de devoluciones ahora apunta a la opción de carga del egreso.
  assert.match(reporte, /categoría «reintegros»/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  TOLERANCIA_LIQUIDACION,
  excedeSaldoPendiente,
  excesoLiquidacion,
} from "../src/lib/liquidaciones.ts";

/**
 * Tramo D7 — comisiones y liquidaciones cuando una devolución baja el neto
 * por debajo de lo que la revendedora ya transfirió.
 *
 * La RPC expone `saldo_a_favor` / `ajuste_pendiente` sin romper
 * `saldo_pendiente = greatest(0, ...)`, y `registrar_liquidacion_revendedora`
 * rechaza el exceso salvo `p_permitir_exceso = true` (control explícito).
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const MIGRACION = "supabase/migrations/20270142020000_comisiones_devoluciones.sql";
const ESPEJO = "supabase/sql/fase161-comisiones-devoluciones.sql";
const sql = leer(MIGRACION);
const espejo = leer(ESPEJO);
const rendimientoNube = leer("src/lib/rendimientoNube.ts");
const liquidacionesUi = leer(
  "src/components/admin/liquidaciones-revendedoras.tsx",
);
const rendimientoPage = leer("src/app/rendimiento/page.tsx");
const migracionCatalogo = leer("tests/migracionCatalogo.test.ts");

/* -------------------------------------------------------------------------- */
/* Helpers puros de UI                                                        */
/* -------------------------------------------------------------------------- */

test("excedeSaldoPendiente usa la misma tolerancia de 0,01 que la RPC", () => {
  assert.equal(TOLERANCIA_LIQUIDACION, 0.01);
  assert.equal(excedeSaldoPendiente(1000, 1000), false);
  assert.equal(excedeSaldoPendiente(1000.01, 1000), false);
  assert.equal(excedeSaldoPendiente(1000.02, 1000), true);
  assert.equal(excedeSaldoPendiente(1001, 1000), true);
  assert.equal(excedeSaldoPendiente(0, 0), false);
  assert.equal(excedeSaldoPendiente(0.01, 0), false);
  assert.equal(excedeSaldoPendiente(0.02, 0), true);
});

test("excesoLiquidacion devuelve 0 si no excede y redondea el exceso", () => {
  assert.equal(excesoLiquidacion(1000, 1000), 0);
  assert.equal(excesoLiquidacion(1000.01, 1000), 0);
  assert.equal(excesoLiquidacion(1200, 1000), 200);
  assert.equal(excesoLiquidacion(1000.25, 800), 200.25);
  assert.equal(excesoLiquidacion(Number.NaN, 1000), 0);
});

/* -------------------------------------------------------------------------- */
/* SQL: rendimiento expone saldo a favor sin romper el pendiente clampeado     */
/* -------------------------------------------------------------------------- */

test("la migración D7 existe, es espejo fiel, idempotente y recarga el esquema", () => {
  assert.equal(sql, espejo);
  assert.match(sql, /begin;/i);
  assert.match(sql, /commit;/i);
  assert.match(sql, /notify pgrst, 'reload schema';/i);
  assert.match(sql, /create or replace function public\.calcular_rendimiento_revendedora/i);
  assert.match(sql, /drop function if exists public\.registrar_liquidacion_revendedora\(uuid, numeric, text\);/i);
  assert.match(sql, /drop function if exists public\.registrar_liquidacion_revendedora\(uuid, numeric, text, uuid\);/i);
  // No toca datos ni las tablas de contabilidad.
  assert.doesNotMatch(sql, /\bdelete\s+from\b|\btruncate\b|\bdrop\s+table\b/i);
  assert.doesNotMatch(sql, /public\.(gastos|cash_closures|productos|ventas)\s+set/i);
});

test("el rendimiento conserva el pendiente greatest(0,...) y agrega saldo a favor", () => {
  assert.match(sql, /v_pendiente := round\(greatest\(0, v_neto - v_pagado\), 2\);/);
  assert.match(sql, /v_saldo_a_favor := round\(greatest\(0, v_pagado - v_neto\), 2\);/);
  assert.match(sql, /'saldo_pendiente', v_pendiente/);
  assert.match(sql, /'saldo_a_favor', v_saldo_a_favor/);
  assert.match(sql, /'ajuste_pendiente', v_saldo_a_favor/);
  // La base de la comisión sigue siendo el neto de devoluciones y la atribución.
  assert.match(sql, /coalesce\(v\.total, 0\) - coalesce\(v\.devuelto_total, 0\)/);
  assert.match(sql, /v\.creado_por = p_revendedora_id/);
  assert.match(sql, /v\.origen_ref = p_revendedora_id/);
  assert.match(sql, /public\.es_admin_negocio\(v_negocio\)/);
  assert.match(sql, /public\.es_superadmin_aal2\(\)/);
  assert.match(sql, /public\.negocio_contexto\(p_negocio_id\)/);
});

test("registrar_liquidacion agrega el control explícito p_permitir_exceso", () => {
  assert.match(
    sql,
    /p_permitir_exceso boolean default false[\s\S]*?returns jsonb/i,
  );
  assert.match(sql, /if p_monto > v_pendiente \+ 0\.01/);
  assert.match(sql, /and coalesce\(p_permitir_exceso, false\) is not true then/);
  assert.match(sql, /'motivo', 'excede_pendiente'/);
  // El rechazo trae el detalle para el aviso de la UI.
  assert.match(sql, /'saldo_pendiente', v_pendiente/);
  assert.match(sql, /'saldo_a_favor', v_a_favor/);
  assert.match(sql, /'exceso', round\(greatest\(0, p_monto - v_pendiente\), 2\)/);
  // El cálculo se toma del rendimiento (con devoluciones) y no duplica fórmula.
  assert.match(
    sql,
    /v_rendimiento := public\.calcular_rendimiento_revendedora\(p_revendedora_id, v_negocio\);/,
  );
});

test("la migración conserva grants para la firma nueva y quita la anterior", () => {
  assert.match(
    sql,
    /grant execute on function public\.registrar_liquidacion_revendedora\(uuid, numeric, text, uuid, boolean\) to authenticated, service_role;/,
  );
  assert.match(
    sql,
    /revoke all on function public\.registrar_liquidacion_revendedora\(uuid, numeric, text, uuid, boolean\) from public, anon;/,
  );
  assert.match(
    sql,
    /grant execute on function public\.calcular_rendimiento_revendedora\(uuid, uuid\) to authenticated, service_role;/,
  );
});

test("la nueva migración pasa a ser la más reciente del repo", () => {
  assert.match(migracionCatalogo, /20270142090000/);
});

/* -------------------------------------------------------------------------- */
/* Cliente: parseo del saldo a favor y control de exceso                       */
/* -------------------------------------------------------------------------- */

test("rendimientoNube parsea saldoAFavor / ajustePendiente con fallback 0", () => {
  assert.match(rendimientoNube, /saldoAFavor: number;/);
  assert.match(rendimientoNube, /ajustePendiente: number;/);
  assert.match(rendimientoNube, /saldoAFavor: numero\(fila\.saldo_a_favor\)/);
  assert.match(
    rendimientoNube,
    /ajustePendiente: numero\(\s*fila\.ajuste_pendiente \?\? fila\.saldo_a_favor,?\s*\)/,
  );
});

test("registrarLiquidacion manda p_permitir_exceso sólo con confirmación explícita", () => {
  assert.match(rendimientoNube, /opciones: \{ permitirExceso\?: boolean \} = \{\}/);
  assert.match(rendimientoNube, /p_permitir_exceso: true/);
  assert.match(rendimientoNube, /opciones\.permitirExceso === true/);
  assert.match(rendimientoNube, /excede_pendiente/);
  assert.match(rendimientoNube, /motivo,/);
  assert.match(rendimientoNube, /saldoPendiente:/);
});

test("la UI de liquidaciones avisa, pide confirmación y muestra saldo a favor", () => {
  assert.match(liquidacionesUi, /excedeSaldoPendiente/);
  assert.match(liquidacionesUi, /excesoLiquidacion/);
  assert.match(liquidacionesUi, /confirmarExceso/);
  assert.match(liquidacionesUi, /El monto supera el saldo pendiente/);
  assert.match(liquidacionesUi, /Pendiente:/);
  assert.match(liquidacionesUi, /Exceso:/);
  assert.match(liquidacionesUi, /Confirmo registrar el exceso/);
  assert.match(liquidacionesUi, /Saldo a favor/);
  assert.match(liquidacionesUi, /formatMoney\(fila\.saldoAFavor\)/);
  assert.match(liquidacionesUi, /\{ permitirExceso: excedeMonto \}/);
  // Sin confirmación no llama a la RPC.
  assert.match(
    liquidacionesUi,
    /if \(excedeMonto && !confirmarExceso\) \{[\s\S]*?return;\s*\}\s*setGuardando\(true\);/,
  );
});

test("la pantalla de la revendedora muestra su saldo a favor", () => {
  assert.match(rendimientoPage, /rendimiento\.saldoAFavor > 0/);
  assert.match(rendimientoPage, /Saldo a favor:/);
  assert.match(rendimientoPage, /formatMoney\(rendimiento\.saldoAFavor\)/);
});

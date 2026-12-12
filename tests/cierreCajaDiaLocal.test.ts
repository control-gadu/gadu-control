import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const useData = readFileSync(
  new URL("../src/hooks/useData.ts", import.meta.url),
  "utf8",
);

/**
 * P1.7: el cierre debe usar el día local completo y respetar la fecha recibida.
 */

test("el resumen usa rangoDiaLocal y un fin exclusivo", () => {
  assert.match(useData, /obtenerResumenDelDia\(fecha: string = todayISO\(\)\)/);
  assert.match(useData, /rangoDiaLocal\(fecha\)/);
  assert.match(
    useData,
    /\.and\(\(p\) => p\.fecha_pago < fin\.toISOString\(\)\)/,
  );
  assert.doesNotMatch(useData, /T23:59:59\.999Z/);
});

test("calcularCierreDelDia pasa la fecha al resumen", () => {
  assert.match(
    useData,
    /const resumen = await obtenerResumenDelDia\(fecha\)/,
  );
});

test("cerrarCajaLocal usa input.fecha y no todayISO fijo", () => {
  assert.match(useData, /const fecha = String\(input\.fecha \?\? ""\)\.trim\(\)/);
  assert.match(useData, /if \(!isISODate\(fecha\)\)/);
  assert.match(
    useData,
    /db\.cash_closures\.where\("fecha"\)\.equals\(fecha\)/,
  );
  assert.match(useData, /const resumen = await obtenerResumenDelDia\(fecha\)/);
});

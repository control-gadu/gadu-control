import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const accesoNube = leer("src/lib/accesoNube.ts");
const accesoProvider = leer("src/components/auth/AccesoProvider.tsx");

/**
 * Fase 174 — al confirmar `sin-negocio`, limpiar el acceso cacheado y los
 * costos locales para que una carga offline no pinte un rol/negocio revocado.
 *
 * Tests estáticos (lectura de fuente), como el resto del repo.
 */

test("sincronizarAcceso limpia el cache cuando el estado es sin-negocio", () => {
  const inicio = accesoNube.indexOf('else if (resultado.estado === "sin-negocio")');
  assert.ok(inicio >= 0, "falta el rama sin-negocio en sincronizarAcceso");

  const tramo = accesoNube.slice(inicio, inicio + 500);
  assert.match(tramo, /setAccesoActual\(null\)/);
  assert.match(tramo, /await limpiarAccesoCache\(\)/);
  assert.match(tramo, /Fase 174/);
});

test("no conserva acceso cacheado previo al pasar a sin-negocio", () => {
  // La rama sin-negocio debe ir antes del else genérico y limpiar el cache.
  const idxSinNegocio = accesoNube.indexOf(
    'else if (resultado.estado === "sin-negocio")',
  );
  const idxElse = accesoNube.indexOf("  } else {", idxSinNegocio);
  assert.ok(idxSinNegocio >= 0 && idxElse > idxSinNegocio);

  const entre = accesoNube.slice(idxSinNegocio, idxElse);
  assert.match(entre, /limpiarAccesoCache\(\)/);
  assert.ok(
    !entre.includes("guardarAccesoCache"),
    "no debe guardar cache al entrar a sin-negocio",
  );
});

test("AccesoProvider importa limpiarAccesoCache", () => {
  assert.match(accesoProvider, /limpiarAccesoCache/);
});

test("AccesoProvider limpia cache y costos al entrar a sin-negocio", () => {
  const inicio = accesoProvider.indexOf('estado !== "sin-negocio"');
  assert.ok(inicio >= 0, "falta el efecto de limpieza en AccesoProvider");

  const tramo = accesoProvider.slice(inicio, inicio + 700);
  assert.match(tramo, /await limpiarAccesoCache\(\)/);
  assert.match(tramo, /limpiarCostoLocalNoAdmin/);
  assert.match(tramo, /import\("@\/db\/syncEngine"\)/);
});

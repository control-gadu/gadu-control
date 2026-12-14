import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { codigoEnUso } from "../src/lib/producto.ts";

/**
 * T1 — SKU del editor con el conjunto completo de productos.
 *
 * El generador del editor debe ver también los productos pausados/inactivos:
 * el índice único de Supabase los incluye y el guardado los vuelve a validar.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const useData = leer("src/hooks/useData.ts");
const modal = leer("src/components/productos/NuevoProductoModal.tsx");

function bloqueHook(): string {
  const inicio = useData.indexOf("export function useCodigosProductoSku");
  const fin = useData.indexOf("/** Catálogo activo", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró useCodigosProductoSku");
  return useData.slice(inicio, fin);
}

test("useCodigosProductoSku lee todos los productos, sin filtros de estado", () => {
  const hook = bloqueHook();

  assert.match(hook, /db\.productos\.toArray\(\)/);
  assert.match(hook, /codigo: producto\.codigo \?\? null/);
  assert.match(hook, /producto\.negocio_id === negocioId/);
  assert.doesNotMatch(hook, /pausado_por_plan/);
  assert.doesNotMatch(hook, /activo\s*!==\s*false/);
  assert.doesNotMatch(hook, /precio_costo/);
});

test("el editor genera y valida con el listado completo de SKU", () => {
  assert.match(modal, /useCodigosProductoSku\(\)/);
  assert.match(modal, /codigoAutomatico\(nombre, categoria, codigosSku\)/);
  assert.match(modal, /codigoEnUso\(codigosSku, codigoNormalizado/);
  assert.match(modal, /codigoEnUso\(codigosSku, skuNormalizado/);
  assert.doesNotMatch(modal, /codigoAutomatico\(nombre, categoria, productos\)/);
  assert.doesNotMatch(modal, /codigoEnUso\(productos, codigoNormalizado/);
});

test("un SKU repetido avisa y ofrece generar uno nuevo", () => {
  assert.match(modal, /const skuDuplicado = Boolean/);
  assert.match(modal, /ya está en uso/);
  assert.match(modal, /Generar SKU nuevo/);
  assert.match(modal, /setCodigo\(codigoAutomatico\(nombre, categoria, codigosSku\)\)/);
});

test("la edición conserva descripción y no la descarta al guardar", () => {
  assert.match(modal, /descripcion: descripcion\.trim\(\) \|\| null/);
  assert.match(useData, /descripcion: datos\.descripcion\?\.trim\(\) \|\| null/);
  assert.match(useData, /nombre: datos\.nombre\.trim\(\)/);
});

test("con un SKU propio válido, editar otros campos no queda bloqueado", () => {
  const existentes = [{ id: "p1", codigo: "HER-001" }];

  // El propio producto no cuenta como colisión al editar su descripción.
  assert.equal(codigoEnUso(existentes, "her-001", "p1"), false);
  assert.equal(codigoEnUso(existentes, "her-001"), true);
});

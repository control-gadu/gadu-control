import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  UBICACION_PRODUCTO_MAX_LONGITUD,
  normalizarUbicacionProducto,
} from "../src/lib/ubicacionProducto.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const useData = leer("src/hooks/useData.ts");
const sheet = leer("src/components/ventas/ubicacion-producto-sheet.tsx");
const revision = leer("src/components/ventas/revision-precarga-venta.tsx");
const ventaNueva = leer("src/app/ventas/nueva/page.tsx");
const syncEngine = leer("src/db/syncEngine.ts");

function entre(texto: string, inicio: string, fin: string): string {
  const desde = texto.indexOf(inicio);
  const hasta = texto.indexOf(fin, desde + inicio.length);
  assert.ok(desde >= 0, `falta ${inicio}`);
  assert.ok(hasta > desde, `falta ${fin} después de ${inicio}`);
  return texto.slice(desde, hasta);
}

/**
 * R4-B2 — UI y edición rápida de la ubicación del producto.
 * La migración y la propagación a la revisión se cubren en
 * `productoUbicacion.test.ts` y `ventaPrecarga.test.ts`.
 */

test("R4-B2: normalizarUbicacionProducto recorta, limita a 80 y vacía a null", () => {
  assert.equal(UBICACION_PRODUCTO_MAX_LONGITUD, 80);
  assert.equal(
    normalizarUbicacionProducto("  Local · Estante A2  "),
    "Local · Estante A2",
  );
  assert.equal(normalizarUbicacionProducto("Depósito"), "Depósito");
  assert.equal(normalizarUbicacionProducto(""), null);
  assert.equal(normalizarUbicacionProducto("   "), null);
  assert.equal(normalizarUbicacionProducto(null), null);
  assert.equal(normalizarUbicacionProducto(undefined), null);
  assert.equal(
    normalizarUbicacionProducto("x".repeat(120)),
    "x".repeat(80),
  );
  assert.equal(
    normalizarUbicacionProducto(`  ${"y".repeat(79)}  `),
    "y".repeat(79),
  );
});

test("R4-B2: actualizarUbicacionProductoLocal es un updater dedicado y seguro", () => {
  assert.match(
    useData,
    /import \{ normalizarUbicacionProducto \} from "@\/lib\/ubicacionProducto";/,
  );
  assert.match(
    useData,
    /export async function actualizarUbicacionProductoLocal\(/,
  );
  const bloque = entre(
    useData,
    "export async function actualizarUbicacionProductoLocal(",
    "export async function crearVentaACreditoLocal(",
  );
  assert.match(bloque, /ubicacion: string \| null \| undefined/);
  assert.match(bloque, /db\.transaction\("rw", \[db\.productos, db\.sync_queue\]/);
  assert.match(bloque, /const actual = await db\.productos\.get\(productoId\)/);
  assert.match(bloque, /if \(!actual\) throw new Error\("Producto no encontrado\."\)/);
  // Sólo reemplaza ubicacion (más updated_at) sobre una copia del producto.
  assert.match(bloque, /\.\.\.actual/);
  assert.match(bloque, /ubicacion: normalizarUbicacionProducto\(ubicacion\)/);
  assert.match(bloque, /updated_at: new Date\(\)\.toISOString\(\)/);
  assert.match(bloque, /await db\.productos\.put\(actualizado\)/);
  assert.match(bloque, /encolarOperacion\(/);
  assert.match(bloque, /"productos"/);
  assert.match(bloque, /"UPDATE"/);
  assert.match(bloque, /productoSinCostoParaCola\(actualizado\)/);
  assert.match(bloque, /intentarSincronizarEnSegundoPlano\(\)/);
  assert.match(bloque, /return actualizado/);

  // Los formularios viejos no mandan ubicacion: no está en ProductoInput y
  // actualizarProductoLocal no la asigna (el spread de `actual` la conserva).
  const input = entre(
    useData,
    "export interface ProductoInput {",
    "export interface ClienteInput {",
  );
  assert.doesNotMatch(input, /\bubicacion\b/);
  const actualizarViejo = entre(
    useData,
    "export async function actualizarProductoLocal(",
    "export async function actualizarEtiquetasProductoLocal(",
  );
  assert.match(actualizarViejo, /\.\.\.actual/);
  assert.doesNotMatch(actualizarViejo, /\bubicacion\s*:/);
});

test("R4-B2: el sheet de ubicación valida, muestra el producto y usa el updater dedicado", () => {
  assert.match(sheet, /export function UbicacionProductoSheet/);
  assert.match(sheet, /<Sheet/);
  assert.match(sheet, /title="Ubicación del producto"/);
  assert.match(sheet, /Guardar ubicación/);
  assert.match(sheet, /Cancelar/);
  assert.match(sheet, /maxLength=\{UBICACION_PRODUCTO_MAX_LONGITUD\}/);
  assert.match(sheet, /normalizarUbicacionProducto/);
  assert.match(sheet, /actualizarUbicacionProductoLocal\(/);
  assert.match(sheet, /onGuardada/);
  assert.match(sheet, /onSubmit=\{\(evento\) => void enviar\(evento\)\}/);
  assert.match(sheet, /setError\(/);
  assert.match(sheet, /producto\.nombre/);
  assert.match(sheet, /sin ubicación registrada/);
  // No debe usar el updater general de productos.
  assert.doesNotMatch(sheet, /\bactualizarProductoLocal\(/);
});

test("R4-B2: la revisión previa muestra ubicación o el estado vacío y abre el sheet", () => {
  assert.match(revision, /import \{ AlertTriangle, Check, Clock, MapPin \} from "lucide-react"/);
  assert.match(revision, /onEditarUbicacion: \(productoId: string\) => void/);
  assert.match(revision, /onEditarUbicacion\(linea\.productoId\)/);
  assert.match(revision, /linea\.ubicacion/);
  assert.match(revision, /Sin ubicación registrada/);
  assert.match(revision, /Ubicación:/);
  assert.match(revision, /Asignar ubicación/);
  assert.match(revision, /Editar ubicación/);
  assert.match(revision, /<MapPin/);
});

test("R4-B2: /ventas/nueva muestra ubicación en productos y reservas y conecta el sheet", () => {
  assert.match(
    ventaNueva,
    /import \{ UbicacionProductoSheet \} from "@\/components\/ventas\/ubicacion-producto-sheet";/,
  );
  assert.match(ventaNueva, /const \[productoParaUbicacion, setProductoParaUbicacion\]/);
  assert.match(ventaNueva, /setProductoParaUbicacion\(producto\)/);
  assert.match(ventaNueva, /<UbicacionProductoSheet/);
  assert.match(ventaNueva, /open=\{productoParaUbicacion !== null\}/);
  assert.match(ventaNueva, /producto=\{productoParaUbicacion\}/);
  assert.match(ventaNueva, /onEditarUbicacion=/);
  assert.match(ventaNueva, /producto\.ubicacion/);
  assert.match(ventaNueva, /producto\?\.ubicacion/);
  assert.match(ventaNueva, /Sin ubicación registrada/);
  assert.match(ventaNueva, /Ubicación:/);
  assert.ok((ventaNueva.match(/\{sheetUbicacionProducto\}/g) ?? []).length >= 2);
  // Pin también en las filas del Paso 2.
  assert.match(ventaNueva, /<MapPin/);
});

test("R4-B2: syncEngine sigue copiando la fila completa (sin tocar ubicacion)", () => {
  // Verificación en solo lectura: no se editó syncEngine en este tramo.
  assert.doesNotMatch(syncEngine, /ubicacion/);
  assert.match(syncEngine, /cliente\.from\(tablaDeLectura\(tabla\)\)\.select\("\*"\)/);
  assert.match(syncEngine, /const base = \{ \.\.\.comoRegistro\(item\.payload\) \};/);
  assert.match(syncEngine, /await guardarProductoEnNube\(cliente, registro, item\.recordId\)/);
  assert.match(syncEngine, /await tabla\.put\(remota\)/);
  assert.match(syncEngine, /\.update\(registro\)/);
  assert.match(syncEngine, /\.insert\(registro\)/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const productosPage = leer("src/app/productos/page.tsx");
const sheet = leer("src/components/ventas/ubicacion-producto-sheet.tsx");

/**
 * R4-B3 — ubicación/almacén visible y editable desde /productos.
 *
 * La lógica pura de normalización, el updater y el sheet ya se cubren en
 * `ubicacionProductoUi.test.ts`. Acá se blinda el cableado de la tarjeta y el
 * permiso `editarProductos`.
 */

test("R4-B3: /productos importa el sheet existente y guarda el producto a editar", () => {
  assert.match(
    productosPage,
    /import \{ UbicacionProductoSheet \} from "@\/components\/ventas\/ubicacion-producto-sheet";/,
  );
  assert.match(productosPage, /\bMapPin\b/);
  assert.match(
    productosPage,
    /const \[productoParaUbicacion, setProductoParaUbicacion\]/,
  );
  assert.match(
    productosPage,
    /<UbicacionProductoSheet\s+open=\{productoParaUbicacion !== null\}\s+onClose=\{\(\) => setProductoParaUbicacion\(null\)\}\s+producto=\{productoParaUbicacion\}/,
  );
});

test("R4-B3: cada tarjeta muestra MapPin + ubicación o el fallback", () => {
  assert.match(productosPage, /producto\.ubicacion/);
  assert.match(productosPage, /producto\.ubicacion\.trim\(\)/);
  assert.match(productosPage, /tieneUbicacion/);
  assert.match(productosPage, /<MapPin/);
  assert.match(productosPage, /Ubicación:/);
  assert.match(productosPage, /Sin ubicación registrada/);
});

test("R4-B3: la acción rápida abre el sheet y distingue asignar/editar", () => {
  assert.match(
    productosPage,
    /onClick=\{\(\) => setProductoParaUbicacion\(producto\)\}/,
  );
  assert.match(productosPage, /aria-label=\{?[\s\S]*?Editar ubicación de \$\{producto\.nombre\}/);
  assert.match(productosPage, /Asignar ubicación a \$\{producto\.nombre\}/);
  assert.match(productosPage, /\? "Editar ubicación"\s*:\s*"Asignar ubicación"/);
});

test("R4-B3: la edición de ubicación queda gateada por editarProductos", () => {
  // El botón de la tarjeta está dentro del mismo condicional que el permiso.
  assert.match(
    productosPage,
    /\{editarProductos \? \(\s*<button[\s\S]*?onClick=\{\(\) => setProductoParaUbicacion\(producto\)\}/,
  );
  // El sheet también sólo se monta con permiso de edición.
  assert.match(
    productosPage,
    /\{editarProductos \? \(\s*<UbicacionProductoSheet/,
  );
  // La acción de editar ubicación no existe fuera de ese gate: el setter
  // aparece exactamente una vez (el click de la tarjeta).
  assert.equal(
    (productosPage.match(/setProductoParaUbicacion\(producto\)/g) ?? []).length,
    1,
  );
});

test("R4-B3: la edición usa el sheet/updater dedicado y no actualizarProductoLocal", () => {
  assert.doesNotMatch(productosPage, /\bactualizarProductoLocal\s*\(/);
  assert.doesNotMatch(productosPage, /\bactualizarUbicacionProductoLocal\s*\(/);
  // El único camino de guardado es el sheet ya existente, que a su vez usa
  // actualizarUbicacionProductoLocal (cubierto en ubicacionProductoUi.test.ts).
  assert.match(sheet, /actualizarUbicacionProductoLocal/);
  assert.doesNotMatch(sheet, /\bactualizarProductoLocal\s*\(/);
});

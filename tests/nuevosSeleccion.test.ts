import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Fases 1 y 2 — "Nuevos" manual en el catálogo.
 *
 * La selección usa `productos.etiquetas` (`nuevo`/`temporada`), no `created_at`.
 * La vista pública reutiliza el payload de `catalogo_publico`.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const pagina = leer("src/app/catalogo/[slug]/page.tsx");
const vidriera = leer("src/components/catalogo/vidriera-catalogo.tsx");
const selector = leer("src/app/mi-pagina/nuevos/page.tsx");
const miPagina = leer("src/app/mi-pagina/page.tsx");
const useData = leer("src/hooks/useData.ts");

test("el catálogo acepta ?nuevos=1 sin pedir otra RPC", () => {
  assert.match(pagina, /consulta\.nuevos === "1"/);
  assert.match(pagina, /nuevosInicial=\{nuevosInicial\}/);
  assert.match(vidriera, /nuevosInicial\?: boolean/);
  assert.match(vidriera, /nuevosInicial \? "novedades" : null/);
});

test("la vista Nuevos usa replaceState y muestra el acceso completo", () => {
  assert.match(vidriera, /history\.replaceState/);
  assert.match(vidriera, /url\.searchParams\.set\("nuevos", "1"\)/);
  assert.match(vidriera, /url\.hash = "productos"/);
  assert.match(vidriera, /const verNuevos =/);
  assert.match(vidriera, /Ver todo el catálogo/);
  assert.match(vidriera, /Lo último y nueva temporada/);
});

test("el selector de la dueña administra nuevo y temporada", () => {
  assert.match(selector, /actualizarEtiquetasProductoLocal/);
  assert.match(selector, /type="checkbox"/);
  assert.match(selector, /"nuevo"/);
  assert.match(selector, /"temporada"/);
  assert.match(selector, /No usa `created_at`/);
  assert.match(selector, /Solo la dueña/);
  assert.match(miPagina, /href="\/mi-pagina\/nuevos"/);
});

test("el helper sólo toca etiquetas y updated_at", () => {
  assert.match(useData, /export async function actualizarEtiquetasProductoLocal/);
  assert.match(useData, /etiquetas: normalizarEtiquetas\(etiquetas\)/);
  assert.match(useData, /updated_at: new Date\(\)\.toISOString\(\)/);
  assert.match(useData, /productoSinCostoParaCola\(actualizado\)/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const MIGRACION =
  "supabase/migrations/20270142010000_producto_ubicacion.sql";
const ESPEJO = "supabase/sql/fase160-producto-ubicacion.sql";

const sql = leer(MIGRACION);
const espejo = leer(ESPEJO);
const sqlSinComentarios = sql.replace(/--[^\n]*/g, "");

/**
 * R4-B1 — campo `ubicacion` en productos.
 *
 * La migración se prepara pero NO se aplica desde acá: estos tests verifican
 * que sea aditiva/idempotente, compatible con la vista `productos_equipo` de
 * Fase 150 y que no exponga la ubicación en las RPC públicas del catálogo.
 */

test("R4-B1: migración y espejo son idénticos y agregan ubicacion text nullable", () => {
  assert.equal(
    espejo.replace(/\r\n/g, "\n"),
    sql.replace(/\r\n/g, "\n"),
  );
  assert.match(
    sqlSinComentarios,
    /begin;[\s\S]*alter table public\.productos\s+add column if not exists ubicacion text\s*;[\s\S]*commit;/i,
  );
  assert.match(sqlSinComentarios, /notify pgrst, 'reload schema';/i);
});

test("R4-B1: la migración es aditiva e idempotente", () => {
  assert.match(
    sqlSinComentarios,
    /add column if not exists ubicacion text/i,
  );
  assert.match(
    sqlSinComentarios,
    /create or replace view public\.productos_equipo as/i,
  );
  // No borra ni reescribe filas existentes.
  assert.doesNotMatch(
    sqlSinComentarios,
    /\b(delete|truncate|update|drop|insert)\b/i,
  );
});

test("R4-B1: recrea productos_equipo conservando el enmascarado de precio_costo", () => {
  assert.match(
    sqlSinComentarios,
    /create or replace view public\.productos_equipo as\s+select\s*\(\s*jsonb_populate_record\(\s*null::public\.productos,\s*to_jsonb\(p\)\s*\|\|\s*jsonb_build_object\(/i,
  );
  assert.match(
    sqlSinComentarios,
    /when public\.es_admin_negocio\(p\.negocio_id\)\s+then p\.precio_costo\s+else null\s+end/i,
  );
  assert.match(
    sqlSinComentarios,
    /from public\.productos p\s+where public\.es_miembro_negocio\(p\.negocio_id\);/i,
  );
  // Grants equivalentes a Fase 150, más el SELECT explícito de la columna nueva.
  assert.match(
    sqlSinComentarios,
    /revoke all on public\.productos_equipo from public, anon;/i,
  );
  assert.match(
    sqlSinComentarios,
    /grant select on public\.productos_equipo to authenticated;/i,
  );
  assert.match(
    sqlSinComentarios,
    /grant select \(ubicacion\) on public\.productos to authenticated;/i,
  );
});

test("R4-B1: no se agrega ubicacion a las RPC públicas ni a ProductoCatalogo", () => {
  // La migración sólo toca la tabla/vista; no redefine funciones públicas.
  assert.doesNotMatch(
    sqlSinComentarios,
    /create\s+(or\s+replace\s+)?function/i,
  );

  const carpeta = new URL("../supabase/migrations/", import.meta.url);
  const archivos = readdirSync(carpeta)
    .filter((nombre) => nombre.endsWith(".sql"))
    .sort();
  const nombres = [
    "catalogo_publico",
    "catalogo_producto_publico",
    "catalogo_producto_publico_por_slug",
  ];
  for (const nombre of nombres) {
    let ultimo = "";
    let archivo = "";
    const patron = new RegExp(
      `create\\s+or\\s+replace\\s+function\\s+public\\.${nombre}\\s*\\(`,
      "i",
    );
    for (const nombreArchivo of archivos) {
      const texto = leer(`supabase/migrations/${nombreArchivo}`);
      if (patron.test(texto)) {
        ultimo = texto;
        archivo = nombreArchivo;
      }
    }
    assert.ok(archivo, `no encontré la definición de ${nombre}`);
    assert.doesNotMatch(
      ultimo,
      /['"]ubicacion['"]|ubicacion/i,
      `${archivo} expondría ubicacion en ${nombre}`,
    );
  }

  const catalogo = leer("src/lib/catalogo.ts");
  const inicio = catalogo.indexOf("export interface ProductoCatalogo {");
  const fin = catalogo.indexOf(
    "export interface ProductoCatalogoDetalle",
    inicio,
  );
  assert.ok(inicio >= 0 && fin > inicio);
  assert.doesNotMatch(catalogo.slice(inicio, fin), /ubicacion/i);
});

test("R4-B1: Producto tiene ubicacion opcional y ProductoCatalogo no", () => {
  const models = leer("src/types/models.ts");
  const inicio = models.indexOf("export interface Producto {");
  const fin = models.indexOf("export interface Venta {", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  assert.match(
    models.slice(inicio, fin),
    /^\s*ubicacion\?: string \| null;/m,
  );
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * P0.1 / Fase 150 — el costo no baja a roles no-admin.
 * La semántica SQL vive en supabase/tests/local/631_productos_costo_equipo.sql.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase150-productos-equipo-costo.sql");
const migracion = leer(
  "supabase/migrations/20270141850000_productos_equipo_costo.sql",
);
const sync = leer("src/db/syncEngine.ts");
const importar = leer("src/components/productos/import-export-productos.tsx");
const eventos = leer("src/components/admin/EventosAdminPanel.tsx");
const apiEventos = leer("src/lib/apiEventos.ts");
const combos = leer("src/lib/combosNube.ts");

test("migración y espejo SQL", () => {
  assert.equal(migracion, sql);
});

test("la vista enmascara el costo y cierra el SELECT directo", () => {
  assert.match(sql, /create or replace view public\.productos_equipo/);
  assert.match(sql, /public\.es_admin_negocio\(p\.negocio_id\)/);
  assert.match(sql, /public\.es_miembro_negocio\(p\.negocio_id\)/);
  assert.match(sql, /revoke select on public\.productos from authenticated/i);
  assert.match(sql, /column_name <> 'precio_costo'/);
  assert.match(sql, /grant select on public\.productos_equipo to authenticated/);
});

test("el pull usa la vista y limpia el costo local de no-admin", () => {
  assert.match(sync, /productos_equipo/);
  assert.match(sync, /precio_costo = 0/);
  assert.match(sync, /limpiarCostoLocalNoAdmin/);
  assert.match(
    sync,
    /if \(acceso && puedeVerPrecioCosto\(acceso\.rol, acceso\.verPrecioCosto\)\) return/,
  );
});

test("las lecturas directas de usuario no piden la tabla base", () => {
  assert.match(importar, /from\("productos_equipo"\)/);
  assert.match(eventos, /from\("productos_equipo"\)/);
  assert.match(combos, /from\("productos_equipo"\)/);
  assert.doesNotMatch(importar, /\.from\("productos"\)\s*\.select/);
  assert.doesNotMatch(eventos, /\.from\("productos"\)/);
  // La API service-role valida con la tabla base y sólo selecciona `id`.
  assert.match(apiEventos, /\.from\("productos"\)\s*\.select\("id"\)/);
  assert.doesNotMatch(combos, /\.from\("productos"\)/);
});

test("no se tocaron las pantallas protegidas", () => {
  const pagina = leer("src/app/productos/page.tsx");
  const modal = leer("src/components/productos/NuevoProductoModal.tsx");
  assert.doesNotMatch(pagina, /productos_equipo/);
  assert.doesNotMatch(modal, /productos_equipo/);
});

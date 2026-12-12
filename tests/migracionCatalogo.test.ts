import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { IDS_CATALOGO } from "../src/lib/paletas.ts";

/**
 * Fase 93 — Migración del catálogo a 12 paletas.
 *
 * El archivo se prepara pero **no se aplica** acá: estas pruebas verifican que
 * el SQL quede alineado con `IDS_CATALOGO` y que sea seguro de correr (aditivo,
 * idempotente, sin tocar datos).
 */

const MIGRACION =
  "../supabase/migrations/20270138000000_catalogo_paletas.sql";
const ESPEJO = "../supabase/sql/fase93-catalogo-paletas.sql";

const sql = readFileSync(new URL(MIGRACION, import.meta.url), "utf8");
const espejo = readFileSync(new URL(ESPEJO, import.meta.url), "utf8");

/** Extrae los ids del `check (... in (...))`. */
function idsDelCheck(texto: string): string[] {
  const bloque = texto.match(
    /check\s*\(\s*tema_catalogo in \(([\s\S]*?)\)\s*\)/i,
  );
  assert.ok(bloque, "no encontré el CHECK de tema_catalogo");
  return [...bloque[1].matchAll(/'([a-z-]+)'/g)].map((match) => match[1]);
}

test("el SQL amplía el CHECK a las mismas 12 paletas que el código", () => {
  const ids = idsDelCheck(sql);
  assert.equal(ids.length, 12);
  assert.deepEqual(ids.slice().sort(), [...IDS_CATALOGO].slice().sort());
});

test("el SQL deja afuera los 3 gradientes", () => {
  for (const id of ["aurora", "sunset", "viola"]) {
    assert.equal(
      idsDelCheck(sql).includes(id),
      false,
      `${id} no debería estar en el CHECK`,
    );
    assert.doesNotMatch(sql, new RegExp(`'${id}'`), `${id} aparece en el SQL`);
  }
});

test("el SQL es aditivo e idempotente", () => {
  assert.match(sql, /begin;/i);
  assert.match(sql, /commit;/i);
  // Re-ejecutable: suelta la restricción antes de crearla.
  assert.match(sql, /drop constraint if exists negocios_tema_catalogo_valido/i);
  assert.match(sql, /add constraint negocios_tema_catalogo_valido/i);
  // No borra ni reescribe datos.
  assert.doesNotMatch(sql, /delete from|truncate|update public\.negocios/i);
  // Igual que la Fase 18: no escanea la tabla completa.
  assert.match(sql, /not valid/i);
});

test("el SQL avisa a PostgREST para que recargue el esquema", () => {
  assert.match(sql, /notify pgrst, 'reload schema';/i);
});

test("el espejo manual coincide con la migración", () => {
  assert.deepEqual(idsDelCheck(espejo), idsDelCheck(sql));
  assert.match(espejo, /notify pgrst, 'reload schema';/i);
});

test("la app explica el error si la migración todavía no se aplicó", () => {
  const nube = readFileSync(
    new URL("../src/lib/negocioNube.ts", import.meta.url),
    "utf8",
  );
  assert.match(nube, /Fase 93/);
  assert.match(nube, /negocios_tema_catalogo_valido|tema_catalogo/i);
  assert.match(nube, /check constraint|violates/i);
});

test("la migración es la más reciente del repo", () => {
  const carpeta = new URL("../supabase/migrations/", import.meta.url);
  const timestamps = readdirSync(carpeta)
    .map((nombre) => Number(nombre.slice(0, 14)))
    .filter((valor) => Number.isFinite(valor) && valor > 0);

  assert.ok(timestamps.length > 0, "no hay migraciones");
  assert.equal(
    Math.max(...timestamps),
    20270141580000,
    "hay una migración más nueva: revisá el orden de las Tandas 2",
  );
});

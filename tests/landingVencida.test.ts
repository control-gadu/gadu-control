import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.4: una landing no debe seguir pública si el Pro venció, aunque
 * `landing_publicada` haya quedado en true.
 */

test("landing_publica exige plan vigente, Founder o prueba activa", () => {
  const sql = leer("supabase/migrations/20270141610000_landing_vencida.sql");

  assert.match(sql, /create or replace function public\.landing_publica/);
  assert.match(sql, /s\.fecha_vencimiento >= timezone\('utc'::text, now\(\)\)/);
  assert.match(sql, /public\.es_prueba_pro_activa\(v_fila\.id\)/);
  assert.match(sql, /coalesce\(v_es_lifetime, false\)/);
  assert.match(sql, /coalesce\(v_libera, false\) and coalesce\(v_vigente, false\)/);
  assert.match(sql, /'no_publicada'/);
});

test("la migración y su espejo son idénticos", () => {
  assert.equal(
    leer("supabase/migrations/20270141610000_landing_vencida.sql"),
    leer("supabase/sql/fase126-landing-vencida.sql"),
  );
});

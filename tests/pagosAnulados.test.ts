import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P0.3: la anulación de pagos es lógica y los triggers F15 deben ignorar los
 * pagos anulados tanto en el sobrepago como en el recálculo de la cuota.
 */

test("la migración agrega columnas/índice de anulación y filtra pagos vigentes", () => {
  const sql = leer("supabase/migrations/20270141570000_pagos_anulados_f15.sql");

  assert.match(sql, /add column if not exists anulado_en/);
  assert.match(sql, /add column if not exists anulado_por/);
  assert.match(sql, /idx_pagos_vigentes_fecha/);
  assert.match(sql, /create or replace function public\.f15_pagos_before/);
  assert.match(sql, /create or replace function public\.f15_pagos_after/);
  assert.match(sql, /p\.anulado_en is null/);
  assert.match(sql, /where p\.cuota_id = v_id\s+and p\.anulado_en is null/);
});

test("la migración y su espejo son idénticos", () => {
  assert.equal(
    leer("supabase/migrations/20270141570000_pagos_anulados_f15.sql"),
    leer("supabase/sql/fase122-pagos-anulados-f15.sql"),
  );
});

test("el script manual de anulación no queda como única fuente del esquema", () => {
  const migracion = leer(
    "supabase/migrations/20270141570000_pagos_anulados_f15.sql",
  );
  const manual = leer("supabase/sql/migracion-pagos-anulados.sql");

  assert.match(manual, /ADD COLUMN IF NOT EXISTS anulado_en/);
  assert.match(migracion, /add column if not exists anulado_en/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P1.6: "Atendió" debe quedar en `atendio_id`, no en `origen_ref`. El link
 * `?ref=` sigue siendo la única atribución que comisiona.
 */

test("la migración separa atendio_id y limpia el ref viejo de la dueña", () => {
  const sql = leer("supabase/migrations/20270141630000_atendio_sin_comision.sql");

  assert.match(sql, /add column if not exists atendio_id/);
  assert.match(sql, /set origen_ref = null/);
  assert.match(sql, /origen_ref = creado_por/);
  assert.equal(
    sql,
    leer("supabase/sql/fase128-atendio-sin-comision.sql"),
  );
});

test("la venta guarda atendio_id separado del origen_ref del link", () => {
  const page = leer("src/app/ventas/nueva/page.tsx");
  const useData = leer("src/hooks/useData.ts");
  const model = leer("src/types/models.ts");

  assert.match(
    page,
    /atendioId:[\s\S]{0,140}esAdmin &&[\s\S]{0,140}esUuid\(atendio\)[\s\S]{0,300}equipo\.some\(\(miembro\) => miembro\.usuarioId === atendio\)/,
  );
  assert.match(page, /origenRef,/);
  assert.doesNotMatch(page, /origenRef: esUuid\(atendio\)/);
  assert.match(useData, /atendio_id: atendioId/);
  assert.match(model, /atendio_id\?: string \| null/);
});

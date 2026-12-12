import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * P0.4: la auditoría y el consentimiento de soporte no deben quedar abiertos a
 * una sesión aal1, y no se debe prometer un modo lectura que la sesión mágica
 * de Supabase no puede imponer.
 */

test("audit_log exige AAL2 y el espejo SQL es idéntico", () => {
  const sql = leer(
    "supabase/migrations/20270141580000_superadmin_aal2_p0_4.sql",
  );

  assert.match(sql, /alter policy audit_select_super/);
  assert.match(sql, /alter policy audit_insert_super/);
  assert.match(sql, /public\.es_superadmin_aal2\(\)/);
  assert.match(sql, /revoke all on public\.solicitudes_soporte from anon, authenticated/);
  assert.equal(
    sql,
    leer("supabase/sql/fase123-superadmin-aal2-p0-4.sql"),
  );
});

test("la Edge rechaza lectura antes de consumir el código", () => {
  const edge = leer("supabase/functions/impersonar/index.ts");
  const posLectura = edge.indexOf('solicitud.tipo_acceso === "lectura"');
  const posConsumo = edge.indexOf("update({ usado_en: new Date().toISOString() })");

  assert.ok(posLectura > 0, "falta el guard de lectura");
  assert.ok(posConsumo > posLectura, "el guard debe ir antes de consumir el código");
  assert.match(edge, /El modo de solo lectura todavía no está disponible/);
});

test("la UI no ofrece un modo lectura que no se puede imponer", () => {
  const modal = leer(
    "src/components/notificaciones/solicitud-soporte-modal.tsx",
  );
  assert.doesNotMatch(modal, /Generar Código de Solo Lectura/);
  assert.match(modal, /El modo de solo lectura todavía no está disponible/);
  assert.match(modal, /Generar Código de Soporte Técnico/);
});

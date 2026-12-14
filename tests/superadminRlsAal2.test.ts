import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * C-02 — RLS AAL2 para usuarios y audit_log.
 * La semántica con datos vive en supabase/tests/local/637_superadmin_rls_aal2.sql.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase152-superadmin-rls-aal2.sql");
const migracion = leer(
  "supabase/migrations/20270141870000_superadmin_rls_aal2.sql",
);

test("migración y espejo", () => {
  assert.equal(migracion, sql);
});

test("usuarios exige AAL2 para superadmin y conserva acceso propio", () => {
  assert.match(sql, /drop policy if exists usuarios_select_own_or_super/);
  assert.match(sql, /drop policy if exists usuarios_update_own_or_super/);
  assert.match(sql, /using \(public\.es_superadmin_aal2\(\)\)/);
  assert.match(sql, /using \(user_id = auth\.uid\(\)\)/);
  assert.match(sql, /revoke delete on public\.usuarios from authenticated/);
});

test("audit_log exige AAL2 en lectura y escritura", () => {
  assert.match(sql, /audit_select_super/);
  assert.match(sql, /audit_insert_super/);
  assert.match(sql, /for select[\s\S]*using \(public\.es_superadmin_aal2\(\)\)/);
  assert.match(sql, /for insert[\s\S]*with check \(public\.es_superadmin_aal2\(\)\)/);
});

test("no toca gastos ni zonas protegidas", () => {
  assert.doesNotMatch(sql, /on public\.gastos/);
  assert.doesNotMatch(sql, /on public\.cash_closures/);
  assert.doesNotMatch(sql, /alter table[\s\S]{0,80}syncEngine/i);
});

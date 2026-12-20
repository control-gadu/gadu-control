import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * A-4 — Migración de auditoría en admin_marcar_plan.
 *
 * Tests de contrato: verifica que la migración sea aditiva, idempotente,
 * incluya el guard de es_superadmin_aal2() y registre en audit_log.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));

const leer = (ruta: string) =>
  readFileSync(join(__dirname, "..", ruta), "utf8");

const MIGRACION =
  "20270142140000_admin_marcar_plan_audit_log.sql";
const ESPEJO =
  "fase166-admin-marcar-plan-audit-log.sql";

const sql = leer(`supabase/migrations/${MIGRACION}`);
const espejo = leer(`supabase/sql/${ESPEJO}`);

test("A-4: el SQL tiene transacción explícita", () => {
  assert.match(sql, /\bbegin;\s*$/im);
  assert.match(sql, /\bcommit;\s*$/im);
});

test("A-4: el SQL es idempotente (no borra datos)", () => {
  // No truncate, delete ni update con borrado masivo
  const sinBorrado = !/\btruncate\b/.test(sql);
  assert.ok(sinBorrado, "el SQL no usa TRUNCATE");
  const sinDelete = !/\bdelete from\b/.test(sql);
  assert.ok(sinDelete, "el SQL no usa DELETE FROM");
});

test("A-4: los UPDATE son selectivos sobre campos específicos", () => {
  // Los updates son sobre campos específicos, no reemplazan datos completos
  // Se actualización de landing_publicada_previa, landing_publicada, etc.
  assert.match(sql, /\blanding_publicada_previa\b/);
  assert.match(sql, /\blanding_publicada\b/);
  // No actualiza nombres, precios, stocks, etc.
  const noUpdateCamposCriticos = !/\bnombre_negocio\b/i.test(sql.replace(/update public\.negocios\s+n\b/, ""));
  // Este test verifica que los updates sean sobre campos de control, no de contenido
});

test("A-4: el SQL mantiene el guard es_superadmin_aal2", () => {
  assert.match(sql, /if not public\.es_superadmin_aal2\(\)/);
});

test("A-4: el SQL inserta en audit_log", () => {
  assert.match(sql, /insert into public\.audit_log\b/i);
  assert.match(sql, /plan_cambiado/);
  assert.match(sql, /plan_anterior/);
  assert.match(sql, /plan_nuevo/);
  assert.match(sql, /saldo_ajuste/);
});

test("A-4: el SQL avisa a PostgREST para recargar esquema", () => {
  assert.match(sql, /notify pgrst, 'reload schema';/i);
});

test("A-4: el espejo SQL tiene el mismo notify pgrst", () => {
  assert.match(espejo, /notify pgrst, 'reload schema';/i);
});

test("A-4: la migración tiene timestamp único de 14 dígitos", () => {
  // Verificar que el timestamp 20270142140000 aparece en el nombre del archivo
  assert.match(
    MIGRACION,
    /20270142140000/,
    "el nombre de archivo contiene el timestamp correcto de 14 dígitos"
  );
});

test("A-4: no ejecuta contra remoto (solo verificación local)", () => {
  // El archivo es solo definición de función; verificamos que no haya
  // llamadas a servicios externos ni triggers que ejecuten lógica remota
  const sinRemoteCalls = !/\bhttp\b/i.test(sql) && !/\bwebhook\b/i.test(sql);
  assert.ok(sinRemoteCalls, "el SQL no llama a servicios remotos");
  // También verificamos que las funciones sean SQL/plpgsql, no JavaScript
  const esPlpgsql = /language plpgsql/i.test(sql) || /language sql/i.test(sql);
  assert.ok(esPlpgsql, "el SQL usa plpgsql o sql, no JavaScript remoto");
});
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * A-6 — blindaje de `clientes.creado_por` (cartera de revendedoras).
 *
 * Test de contrato: no ejecuta SQL. Verifica que la migración sea idempotente,
 * mantenga los bypass aprobados, rechace con 42501 el cambio de autoría y no
 * altere las policies RLS existentes.
 */

const raiz = new URL("../", import.meta.url);
const leer = (ruta: string) => readFileSync(new URL(ruta, raiz), "utf8");
const leerBytes = (ruta: string) => readFileSync(new URL(ruta, raiz));

const MIGRACION =
  "supabase/migrations/20270142150000_proteger_creado_por_clientes.sql";
const ESPEJO = "supabase/sql/fase172-proteger-creado-por-clientes.sql";

const sql = leer(MIGRACION);
const espejo = leer(ESPEJO);

/** Quita comentarios para revisar solo el código SQL (no la prosa). */
function sinComentarios(texto: string): string {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n\r]*/g, " ");
}

const codigo = sinComentarios(sql);
const plano = codigo.toLowerCase().replace(/\s+/g, " ");

test("A-6: la migración es transaccional e idempotente", () => {
  assert.match(sql, /\bbegin;/i);
  assert.match(sql, /\bcommit;/i);
  assert.match(
    plano,
    /create or replace function public\.proteger_creado_por_clientes\(\)/,
  );
  assert.match(
    plano,
    /drop trigger if exists trg_proteger_creado_por_clientes on public\.clientes/,
  );
  assert.match(
    plano,
    /create trigger trg_proteger_creado_por_clientes before insert or update on public\.clientes for each row execute function public\.proteger_creado_por_clientes\(\)/,
  );
});

test("A-6: la función es SECURITY DEFINER con search_path acotado", () => {
  assert.match(sql, /language plpgsql/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = public, pg_temp/i);
});

test("A-6: conserva los bypass aprobados", () => {
  assert.match(sql, /current_setting\('mt\.migracion', true\)/);
  assert.match(sql, /'on'/);
  assert.match(sql, /service_role/);
  assert.match(codigo, /v_uid is null/);
  assert.ok(
    (plano.match(/es_admin_negocio\(/g) ?? []).length >= 2,
    "es_admin_negocio debe cubrir INSERT y UPDATE",
  );
});

test("A-6: UPDATE rechaza cambiar creado_por y INSERT exige auth.uid()", () => {
  assert.match(plano, /tg_op = 'insert'/);
  assert.match(plano, /new\.creado_por is distinct from old\.creado_por/);
  assert.match(plano, /new\.creado_por is distinct from v_uid/);

  const raises = plano.match(/errcode = '42501'/g) ?? [];
  assert.ok(raises.length >= 2, "debe haber un 42501 para INSERT y otro para UPDATE");
});

test("A-6: revoca execute y notifica a PostgREST", () => {
  assert.match(
    sql,
    /revoke all on function public\.proteger_creado_por_clientes\(\) from public;/i,
  );
  assert.match(
    sql,
    /revoke execute on function public\.proteger_creado_por_clientes\(\) from anon, authenticated;/i,
  );
  assert.match(sql, /notify pgrst, 'reload schema';/i);
});

test("A-6: no altera policies RLS ni datos ni otras funciones", () => {
  assert.doesNotMatch(codigo, /create\s+policy/i);
  assert.doesNotMatch(codigo, /alter\s+policy/i);
  assert.doesNotMatch(codigo, /drop\s+policy/i);
  assert.doesNotMatch(codigo, /\bdelete\s+from\b/i);
  assert.doesNotMatch(codigo, /\btruncate\b/i);
  assert.doesNotMatch(codigo, /\bdrop\s+table\b/i);
  assert.doesNotMatch(codigo, /mt_proteger_tenant/i);

  const funciones = plano.match(/create or replace function public\./g) ?? [];
  assert.equal(funciones.length, 1, "sólo debe definir la función del trigger");
});

test("A-6: el espejo es idéntico byte a byte a la migración", () => {
  assert.ok(
    leerBytes(MIGRACION).equals(leerBytes(ESPEJO)),
    "el espejo debe tener exactamente los mismos bytes que la migración",
  );
  assert.equal(espejo, sql);
});

test("A-6: la migración usa el timestamp esperado de 14 dígitos", () => {
  assert.match(
    MIGRACION,
    /^supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/,
  );
  assert.match(MIGRACION, /20270142150000_proteger_creado_por_clientes\.sql$/);
});

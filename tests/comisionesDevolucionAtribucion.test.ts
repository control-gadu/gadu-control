import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

/**
 * M-1 / M-4 — comisiones: devolución total con interés y doble atribución.
 *
 * Test de contrato: no ejecuta SQL. Escanea las migraciones para comprobar
 * que la última definición de `calcular_rendimiento_revendedora` es la nueva
 * y que aplica los dos arreglos sin romper firma, claves, guard ni grants.
 */

const carpeta = new URL("../supabase/migrations/", import.meta.url);
const archivos = readdirSync(carpeta)
  .filter((nombre) => nombre.endsWith(".sql"))
  .sort();

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");
const leerBytes = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url));

const MIGRACION =
  "supabase/migrations/20270142160000_comisiones_devolucion_interes_atribucion.sql";
const ESPEJO =
  "supabase/sql/fase173-comisiones-devolucion-interes-atribucion.sql";

const sql = leer(MIGRACION);
const espejo = leer(ESPEJO);

/** Quita comentarios para revisar solo el código SQL (no la prosa). */
function sinComentarios(texto: string): string {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n\r]*/g, " ");
}

const codigo = sinComentarios(sql);
const plano = codigo.replace(/\s+/g, " ").toLowerCase();

/** Última definición de la función entre todas las migraciones. */
function ultimaDefinicion(nombre: string): { archivo: string; cuerpo: string } {
  let ultima: { archivo: string; desde: number; sql: string } | null = null;
  for (const archivo of archivos) {
    const texto = readFileSync(new URL(archivo, carpeta), "utf8");
    const re = new RegExp(
      `create\\s+or\\s+replace\\s+function\\s+public\\.${nombre}\\s*\\(`,
      "gi",
    );
    let match: RegExpExecArray | null;
    while ((match = re.exec(texto))) {
      ultima = { archivo, desde: match.index, sql: texto };
    }
  }
  assert.ok(ultima, `no se encontró definición de ${nombre}`);
  const resto = ultima.sql.slice(ultima.desde);
  return { archivo: ultima.archivo, cuerpo: resto };
}

test("M-1/M-4: la última definición de calcular_rendimiento_revendedora es la nueva", () => {
  const definicion = ultimaDefinicion("calcular_rendimiento_revendedora");
  assert.equal(
    definicion.archivo,
    "20270142160000_comisiones_devolucion_interes_atribucion.sql",
  );
});

test("M-1/M-4: la migración es transaccional e idempotente", () => {
  assert.match(sql, /\bbegin;/i);
  assert.match(sql, /\bcommit;/i);
  assert.match(
    plano,
    /create or replace function public\.calcular_rendimiento_revendedora\(p_revendedora_id uuid, p_negocio_id uuid default null\)/,
  );
  assert.doesNotMatch(plano, /drop function/);
});

test("M-1/M-4: conserva firma, SECURITY DEFINER y search_path", () => {
  assert.match(codigo, /returns jsonb/i);
  assert.match(codigo, /language plpgsql/i);
  assert.match(codigo, /stable security definer/i);
  assert.match(codigo, /set search_path to 'public', 'pg_temp'/i);
});

test("M-1: excluye devuelta (además de cancelada) de la base de comisión", () => {
  assert.match(
    plano,
    /and coalesce\(v\.estado, 'activa'\) not in \('cancelada', 'devuelta'\)/,
  );
  // Conserva la fórmula existente del neto de devoluciones parciales.
  assert.match(
    plano,
    /sum\(greatest\(0, coalesce\(v\.total, 0\) - coalesce\(v\.devuelto_total, 0\)\)\)/,
  );
});

test("M-4: atribución única con precedencia creado_por → origen_ref", () => {
  assert.match(plano, /case when exists \( select 1 from public\.miembros_negocio m/);
  assert.match(plano, /m\.negocio_id = v\.negocio_id/);
  assert.match(plano, /m\.usuario_id = v\.creado_por/);
  assert.match(plano, /m\.rol = 'revendedor'/);
  assert.match(plano, /m\.activo = true/);
  assert.match(plano, /\) then v\.creado_por else v\.origen_ref end/);

  // Ya no existe el OR que duplicaba la atribución.
  assert.doesNotMatch(plano, /or v\.origen_ref = p_revendedora_id/);
  assert.doesNotMatch(plano, /or v\.creado_por = p_revendedora_id/);
});

test("M-1/M-4: conserva guard AAL2/negocio_contexto y claves de respuesta", () => {
  assert.equal(
    (plano.match(/es_superadmin_aal2\(\)/g) ?? []).length >= 2,
    true,
    "debe conservar los dos guards de es_superadmin_aal2()",
  );
  assert.match(codigo, /perform public\.negocio_contexto\(p_negocio_id\)/);

  for (const clave of [
    "revendedora_id",
    "negocio_id",
    "porcentaje_comision",
    "ventas_totales",
    "comision",
    "monto_a_transferir",
    "total_liquidado",
    "saldo_pendiente",
    "saldo_a_favor",
    "ajuste_pendiente",
  ]) {
    assert.ok(
      plano.includes(`'${clave}'`),
      `falta la clave de respuesta ${clave}`,
    );
  }

  assert.match(plano, /v_comision := round\(v_total \* coalesce\(v_pct, 0\) \/ 100, 2\)/);
  assert.match(plano, /v_pendiente := round\(greatest\(0, v_neto - v_pagado\), 2\)/);
  assert.match(plano, /v_saldo_a_favor := round\(greatest\(0, v_pagado - v_neto\), 2\)/);
});

test("M-1/M-4: conserva grants y notify pgrst", () => {
  assert.match(
    sql,
    /revoke all on function public\.calcular_rendimiento_revendedora\(uuid, uuid\) from public, anon;/i,
  );
  assert.match(
    sql,
    /grant execute on function public\.calcular_rendimiento_revendedora\(uuid, uuid\) to authenticated, service_role;/i,
  );
  assert.match(sql, /notify pgrst, 'reload schema';/i);
});

test("M-1/M-4: no toca policies RLS, datos ni otras funciones", () => {
  assert.doesNotMatch(codigo, /create\s+policy/i);
  assert.doesNotMatch(codigo, /alter\s+policy/i);
  assert.doesNotMatch(codigo, /drop\s+policy/i);
  assert.doesNotMatch(codigo, /\bdelete\s+from\b/i);
  assert.doesNotMatch(codigo, /\btruncate\b/i);
  assert.doesNotMatch(codigo, /\bdrop\s+table\b/i);

  // No redefine ni toca la liquidación ni la devolución.
  assert.doesNotMatch(codigo, /registrar_liquidacion_revendedora/);
  assert.doesNotMatch(codigo, /registrar_devolucion/);

  const funciones = plano.match(/create or replace function public\./g) ?? [];
  assert.equal(funciones.length, 1, "sólo debe definir la función del cálculo");
});

test("M-1/M-4: el espejo es idéntico byte a byte a la migración", () => {
  assert.ok(
    leerBytes(MIGRACION).equals(leerBytes(ESPEJO)),
    "el espejo debe tener exactamente los mismos bytes que la migración",
  );
  assert.equal(espejo, sql);
});

test("M-1/M-4: nombre y timestamp de la migración", () => {
  assert.match(MIGRACION, /^supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/);
  assert.match(MIGRACION, /20270142160000_comisiones_devolucion_interes_atribucion\.sql$/);
});

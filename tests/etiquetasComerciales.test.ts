import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

/**
 * Fase 158 — Etiquetas comerciales compartidas entre negocios.
 *
 * Test estático: no ejecuta SQL. Verifica que la migración y su espejo sean
 * idénticos, que el diseño (tabla, normalización, backfill, trigger, RLS, RPC)
 * esté presente y que no se toquen productos ni otras zonas protegidas.
 */

const MIGRACION =
  "supabase/migrations/20270141990000_etiquetas_comerciales.sql";
const ESPEJO = "supabase/sql/fase158-etiquetas-comerciales.sql";

const migracionUrl = new URL(`../${MIGRACION}`, import.meta.url);
const espejoUrl = new URL(`../${ESPEJO}`, import.meta.url);

const migracionBuf = readFileSync(migracionUrl);
const espejoBuf = readFileSync(espejoUrl);
const migracion = migracionBuf.toString("utf8");
const espejo = espejoBuf.toString("utf8");

test("Fase 158: existen la migración y el espejo, y son idénticos byte a byte", () => {
  assert.ok(existsSync(migracionUrl), `falta ${MIGRACION}`);
  assert.ok(existsSync(espejoUrl), `falta ${ESPEJO}`);
  assert.ok(
    migracionBuf.equals(espejoBuf),
    "el espejo debe ser copia exacta de la migración",
  );
  assert.equal(espejo, migracion);
  assert.match(migracion, /Fase 158/i);
  assert.match(
    migracion,
    /Espejo: supabase\/sql\/fase158-etiquetas-comerciales\.sql/,
  );
});

test("Fase 158: es transaccional, re-ejecutable y avisa a PostgREST", () => {
  const inicio = migracion.indexOf("begin;");
  const commit = migracion.lastIndexOf("commit;");
  const notify = migracion.indexOf("notify pgrst, 'reload schema';");

  assert.ok(inicio >= 0, "falta begin;");
  assert.ok(commit > inicio, "falta commit; después de begin;");
  assert.ok(
    notify > inicio && notify < commit,
    "notify pgrst debe ir dentro de la transacción",
  );

  // Re-ejecutable / idempotente.
  assert.match(migracion, /create table if not exists/i);
  assert.match(migracion, /create or replace function/i);
  assert.match(migracion, /drop trigger if exists/i);
  assert.match(migracion, /drop policy if exists/i);
});

test("Fase 158: tabla sin datos de negocio y con checks de normalización", () => {
  assert.match(
    migracion,
    /create table if not exists public\.etiquetas_comerciales\s*\(/i,
  );
  assert.match(migracion, /\bnombre text primary key\b/i);
  assert.match(migracion, /\bactiva boolean not null default true\b/i);
  assert.match(
    migracion,
    /\bcreado_en timestamptz not null default now\(\)/i,
  );
  assert.match(
    migracion,
    /\bactualizado_en timestamptz not null default now\(\)/i,
  );
  assert.match(
    migracion,
    /char_length\(nombre\) between 2 and 32/i,
  );
  assert.match(migracion, /nombre = lower\(btrim\(nombre\)\)/i);
  assert.doesNotMatch(migracion, /negocio_id/i);
});

test("Fase 158: normalización equivalente a la de la app", () => {
  assert.match(
    migracion,
    /create or replace function public\.normalizar_etiqueta_comercial\(p_valor text\)\s*returns text/i,
  );

  const fragmentos = [
    // Quita HTML.
    "regexp_replace(v_limpia, '<[^>]*>', '', 'g')",
    // Controles a espacio.
    "regexp_replace(v_limpia, '[[:cntrl:]]', ' ', 'g')",
    // Colapsa espacios.
    "regexp_replace(v_limpia, '\\s+', ' ', 'g')",
    // Trim + minúsculas.
    "lower(btrim(v_limpia))",
    // Largo 2..32.
    "char_length(v_limpia) < 2 or char_length(v_limpia) > 32",
    // Mapeos especiales.
    "v_limpia = 'nueva temporada'",
    "return 'temporada';",
    "v_limpia like '%vendido%'",
    "return 'mas_vendido';",
  ];
  for (const fragmento of fragmentos) {
    assert.ok(
      migracion.includes(fragmento),
      `falta la normalización: ${fragmento}`,
    );
  }
});

test("Fase 158: backfill desde productos.etiquetas de todos los negocios", () => {
  assert.match(
    migracion,
    /insert into public\.etiquetas_comerciales \(nombre\)\s+select distinct[\s\S]{0,900}from public\.productos p/i,
  );
  assert.match(migracion, /cross join lateral jsonb_array_elements/i);
  assert.match(migracion, /jsonb_typeof\(p\.etiquetas\) = 'array'/i);
  assert.match(
    migracion,
    /normalizadas\.etiqueta not in \('nuevo', 'oferta', 'temporada', 'mas_vendido'\)/i,
  );
  assert.match(migracion, /not like 'ocasion:%'/i);
  assert.match(migracion, /on conflict \(nombre\) do nothing;/i);
});

test("Fase 158: trigger registra etiquetas libres sin tocar el producto", () => {
  assert.match(
    migracion,
    /create or replace function public\.registrar_etiquetas_comerciales_producto\(\)\s*returns trigger/i,
  );
  assert.match(
    migracion,
    /create or replace function public\.registrar_etiquetas_comerciales_producto\(\)[\s\S]{0,260}security definer[\s\S]{0,120}set search_path = public, pg_temp/i,
  );
  assert.match(
    migracion,
    /drop trigger if exists productos_registrar_etiquetas_comerciales on public\.productos;/i,
  );
  assert.match(
    migracion,
    /create trigger productos_registrar_etiquetas_comerciales\s+after insert or update of etiquetas on public\.productos\s+for each row\s+execute function public\.registrar_etiquetas_comerciales_producto\(\);/i,
  );
  assert.match(
    migracion,
    /v_etiqueta in \('nuevo', 'oferta', 'temporada', 'mas_vendido'\)/i,
  );
  assert.match(migracion, /v_etiqueta like 'ocasion:%'/i);
  assert.match(
    migracion,
    /insert into public\.etiquetas_comerciales \(nombre\)\s+values \(v_etiqueta\)\s+on conflict \(nombre\) do nothing;/i,
  );
  // No reescribe el JSON del producto ni el producto.
  assert.doesNotMatch(migracion, /new\.etiquetas\s*:=/i);
  assert.doesNotMatch(migracion, /update public\.productos/i);
});

test("Fase 158: RLS, grants y RPC de etiquetas activas", () => {
  assert.match(
    migracion,
    /alter table public\.etiquetas_comerciales enable row level security;/i,
  );
  assert.match(
    migracion,
    /create policy etiquetas_comerciales_select_authenticated\s+on public\.etiquetas_comerciales\s+for select\s+to authenticated\s+using \(activa\);/i,
  );
  assert.match(
    migracion,
    /revoke all on table public\.etiquetas_comerciales from public, anon, authenticated;/i,
  );
  assert.match(
    migracion,
    /grant select on table public\.etiquetas_comerciales to authenticated;/i,
  );
  // Sin políticas ni privilegios directos de escritura.
  assert.doesNotMatch(migracion, /for\s+(insert|update|delete)\s+(to|using|with check)/i);
  assert.doesNotMatch(
    migracion,
    /grant\s+(insert|update|delete|all)\b[^;]*to\s+authenticated/i,
  );

  assert.match(
    migracion,
    /create or replace function public\.etiquetas_comerciales_listar\(\)\s+returns setof text/i,
  );
  assert.match(
    migracion,
    /create or replace function public\.etiquetas_comerciales_listar\(\)[\s\S]{0,220}stable[\s\S]{0,100}security definer[\s\S]{0,100}set search_path = public, pg_temp/i,
  );
  assert.match(
    migracion,
    /where e\.activa\s+order by e\.nombre asc;/i,
  );
  assert.match(
    migracion,
    /revoke all on function public\.etiquetas_comerciales_listar\(\) from public, anon;/i,
  );
  assert.match(
    migracion,
    /grant execute on function public\.etiquetas_comerciales_listar\(\) to authenticated;/i,
  );
});

test("Fase 158: no toca productos ni zonas protegidas", () => {
  const prohibidos = [
    /delete from public\.productos/i,
    /update public\.productos/i,
    /alter table public\.productos/i,
    /drop table/i,
    /truncate/i,
    /from public\.(gastos|caja|cash_closures|balance)\b/i,
    /(insert into|update|delete from)\s+public\.(gastos|caja|cash_closures|balance)\b/i,
  ];
  for (const prohibido of prohibidos) {
    assert.doesNotMatch(migracion, prohibido);
  }
});

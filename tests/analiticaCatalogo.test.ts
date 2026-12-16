import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("la migración 108 y su espejo son idénticos", () => {
  const sql = leer("supabase/migrations/20270141140000_analitica_catalogo.sql");
  const espejo = leer("supabase/sql/fase108-analitica-catalogo.sql");
  assert.equal(sql.trim(), espejo.trim());
});

test("columnas, tabla horaria y retención 400/180", () => {
  const sql = leer("supabase/migrations/20270141140000_analitica_catalogo.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /add column if not exists sesiones_tiempo/);
  assert.match(plano, /add column if not exists segundos_total/);
  assert.match(plano, /add column if not exists guardados/);
  assert.match(plano, /add column if not exists compartidos/);
  assert.match(plano, /create table if not exists public\.catalogo_trafico_horario/);
  assert.match(plano, /primary key \(negocio_id, hora\)/);
  assert.match(plano, /enable row level security/);
  assert.match(plano, /revoke all on table public\.catalogo_trafico_horario from anon, authenticated/);
  assert.match(plano, /p_dias integer default 400/);
  assert.match(plano, /p_dias_horario integer default 180/);
});

test("registro de tiempo acotado y atribución por producto", () => {
  const sql = leer("supabase/migrations/20270141140000_analitica_catalogo.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /p_segundos integer default null/);
  assert.match(plano, /v_evento not in \( 'visita', 'vista', 'click_whatsapp', 'click_compartir', 'tiempo' \)/);
  assert.match(plano, /v_segundos > 1800/);
  assert.match(plano, /sesiones_tiempo = least/);
  assert.match(plano, /compartidos = least/);
  assert.match(plano, /clics_whatsapp = least/);
  assert.match(plano, /catalogo_trafico_horario/);
});

test("lecturas de dueña, global y ficha; guardados diarios", () => {
  const sql = leer("supabase/migrations/20270141140000_analitica_catalogo.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /create or replace function public\.registrar_favorito_publico/);
  assert.match(plano, /with intento as/);
  assert.match(plano, /create or replace function public\.trafico_catalogo_admin/);
  assert.match(plano, /create or replace function public\.admin_trafico_catalogo_global/);
  assert.match(plano, /create or replace function public\.admin_trafico_negocio/);
  assert.match(plano, /top_horas/);
  assert.match(plano, /left join auth\.users/);
  assert.match(plano, /landing_instagram/);
  assert.match(plano, /es_lifetime/);
  assert.match(plano, /gadu/);
  assert.match(plano, /notify pgrst, 'reload schema';/);
  assert.doesNotMatch(
    plano,
    /(^|\s)(ip|user_agent|cookie|fingerprint)\s+(text|inet|uuid|jsonb)/,
  );
});

test("cliente: tiempo con keepalive y parser de global/ficha", () => {
  const nube = leer("src/lib/traficoNube.ts");
  const modelo = leer("src/lib/trafico.ts");

  assert.match(nube, /registrarTiempoCatalogo/);
  assert.match(nube, /keepalive: true/);
  assert.match(nube, /p_segundos/);
  assert.match(nube, /consultarTraficoGlobal/);
  assert.match(nube, /consultarTraficoNegocio/);
  assert.match(modelo, /parseTraficoGlobal/);
  assert.match(modelo, /parseTraficoNegocio/);
  assert.match(modelo, /formatearDuracion/);
  assert.match(modelo, /promedioSegundos/);
});

test("TemaCatalogo centraliza visita/tiempo y Vidriera no duplica", () => {
  const tema = leer("src/components/catalogo/tema-catalogo.tsx");
  const vidriera = leer("src/components/catalogo/vidriera-catalogo.tsx");

  assert.match(tema, /registrarEventoCatalogo\(slug, "visita"\)/);
  assert.match(tema, /registrarTiempoCatalogo/);
  assert.match(tema, /visibilitychange/);
  assert.doesNotMatch(vidriera, /registrarEventoCatalogo/);
});

test("paneles y ficha muestran las métricas nuevas", () => {
  const duena = leer("src/components/admin/trafico-catalogo.tsx");
  const global = leer("src/components/superadmin/overview/trafico-global.tsx");
  const ficha = leer("src/components/superadmin/catalogo-analitica-negocio.tsx");
  const detalle = leer(
    "src/app/superadmin/negocios/[id]/detalle-negocio.tsx",
  );

  assert.match(duena, /Tiempo promedio/);
  assert.match(duena, /Guardados/);
  assert.match(duena, /Compartidos/);
  assert.match(duena, /Horas de mayor actividad/);
  assert.match(global, /admin_trafico_catalogo_global|consultarTraficoGlobal/);
  assert.match(global, /Founder/);
  assert.match(global, /GADU/);
  assert.match(ficha, /consultarTraficoNegocio/);
  assert.match(ficha, /Analítica del catálogo/);
  assert.match(detalle, /CatalogoAnaliticaNegocio/);
});

test("TraficoGlobal reintenta y recarga al recuperar foco/visibilidad", () => {
  const global = leer("src/components/superadmin/overview/trafico-global.tsx");

  assert.match(global, /const cargar = useCallback\(async \(\) => \{/);
  assert.match(global, /secuenciaCarga\.current\.iniciar\(\)/);
  assert.match(global, /Reintentar/);
  assert.match(global, /onClick=\{\(\) => void cargar\(\)\}/);
  assert.match(global, /document\.addEventListener\("visibilitychange"/);
  assert.match(global, /window\.addEventListener\("focus"/);
  assert.match(global, /document\.removeEventListener\("visibilitychange"/);
  assert.match(global, /window\.removeEventListener\("focus"/);
  // Un error interno se muestra con su detalle real, no como "falta Fase 108".
  assert.match(global, /role="alert"[\s\S]*\{error\}/);
  assert.match(global, /setSinSql\(Boolean\(resultado\.sinSql\)\)/);
  assert.match(global, /if \(!resultado\.sinSql\) setError\(resultado\.error\)/);
});

test("traficoNube clasifica con código y muestra el detalle del error interno", () => {
  const nube = leer("src/lib/traficoNube.ts");

  assert.match(nube, /esFaltaSql\(error\.message, error\.code\)/);
  assert.match(
    nube,
    /No pudimos leer la analítica global: \$\{detalleError\(error\)\}/,
  );
  assert.match(nube, /mensajeRpcNoOk\(data\)/);
  assert.match(nube, /function detalleError\(/);
  assert.doesNotMatch(nube, /esFaltaSql\(error\.message\)/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const MIGRACION =
  "supabase/migrations/20270142030000_prueba_pro_flag_global.sql";
const ESPEJO = "supabase/sql/fase162-prueba-pro-flag-global.sql";

/**
 * Fase 162 — flag global de la prueba Pro de 15 días.
 *
 * La prueba queda apagada por defecto. El server-side gate vive en
 * `iniciar_prueba_pro_interno` y el único camino que atraviesa el flag apagado
 * es el origen interno 'superadmin'. No se deben cortar pruebas ya activas.
 */

const sql = leer(MIGRACION);
const espejo = leer(ESPEJO);
const pruebaNube = leer("src/lib/pruebaProNube.ts");
const paginaSuscripcion = leer("src/app/suscripcion/page.tsx");

test("la migración del flag global y su espejo son idénticos", () => {
  assert.equal(sql, espejo);
});

test("agrega el flag NOT NULL DEFAULT false a configuracion_plataforma", () => {
  assert.match(
    sql,
    /alter table public\.configuracion_plataforma\s+add column if not exists prueba_pro_habilitada boolean not null default false;/i,
  );
});

test("expone la lectura del flag a authenticated", () => {
  assert.match(
    sql,
    /create or replace function public\.prueba_pro_global_estado\(\)/i,
  );
  assert.match(
    sql,
    /grant execute on function public\.prueba_pro_global_estado\(\) to authenticated;/i,
  );
  assert.match(sql, /revoke all on function public\.prueba_pro_global_estado\(\) from public, anon;/i);
});

test("admin_guardar_prueba_pro_global exige SuperAdmin AAL2 y audita el cambio", () => {
  assert.match(
    sql,
    /create or replace function public\.admin_guardar_prueba_pro_global\(\s*p_habilitada boolean,\s*p_motivo text default null\s*\)/i,
  );
  assert.match(sql, /if not public\.es_superadmin_aal2\(\) then/i);
  assert.match(sql, /'prueba_pro_global_cambiada'/);
  assert.match(sql, /insert into public\.audit_log/i);
});

test("el gate devuelve prueba_deshabilitada y deja pasar sólo al origen superadmin", () => {
  assert.match(
    sql,
    /return jsonb_build_object\('ok', false, 'motivo', 'prueba_deshabilitada'\)/i,
  );
  assert.match(
    sql,
    /if btrim\(coalesce\(p_origen, ''\)\) <> 'superadmin' then/i,
  );
  assert.match(sql, /create or replace function public\.iniciar_prueba_pro_interno\(/i);
});

test("no se redefine es_prueba_pro_activa: las pruebas activas no se cortan", () => {
  assert.doesNotMatch(
    sql,
    /create or replace function public\.es_prueba_pro_activa/i,
  );
});

test("el wrapper TS mapea el motivo prueba_deshabilitada con mensaje legible", () => {
  assert.match(pruebaNube, /\| "prueba_deshabilitada"/);
  assert.match(pruebaNube, /case "prueba_deshabilitada":/);
  assert.match(pruebaNube, /no está disponible por ahora/);
});

test("consultarPruebaProGlobal llama a la RPC y es fail-closed", () => {
  assert.match(
    pruebaNube,
    /export async function consultarPruebaProGlobal\(\): Promise<ResultadoPruebaProGlobal>/,
  );
  assert.match(pruebaNube, /cliente\.rpc\("prueba_pro_global_estado"\)/);

  // Sin cliente, con error de RPC, con respuesta inválida o excepción:
  // siempre devuelve habilitada false. La composición flag && compuerta vive
  // en el parser puro (Fase 171); acá sólo se consume su `disponible`.
  assert.match(
    pruebaNube,
    /if \(!cliente\) return \{ ok: false, habilitada: false \};/,
  );
  assert.match(pruebaNube, /if \(error\) \{[\s\S]*?habilitada: false,/);
  assert.match(
    pruebaNube,
    /import \{ parseEstadoPruebaPro \} from "\.\/pruebaProEstado\.ts";/,
  );
  assert.match(pruebaNube, /const estado = parseEstadoPruebaPro\(data\);/);
  assert.match(
    pruebaNube,
    /if \(!estado\.ok\) \{\s*return \{ ok: false, habilitada: false \};/,
  );
  assert.match(pruebaNube, /return \{ ok: true, habilitada: estado\.disponible \};/);
  assert.match(pruebaNube, /\} catch \(fallo\) \{[\s\S]*?habilitada: false,/);
});

test("la página relee el flag al montar y cuando se actualiza la suscripción", () => {
  assert.match(paginaSuscripcion, /consultarPruebaProGlobal/);
  assert.match(
    paginaSuscripcion,
    /\[suscripcion\?\.consultadoEn, refrescarPruebaProGlobal\]/,
  );
  assert.match(
    paginaSuscripcion,
    /await refrescarPruebaProGlobal\(\);/,
  );
  assert.match(paginaSuscripcion, /habilitada=\{pruebaProHabilitada\}/);
});

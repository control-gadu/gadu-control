import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tramo 3B — equipo multi-negocio.
 *
 * Las RPC de equipo deben usar el negocio activo explícito y no el fallback
 * del negocio más antiguo cuando el cliente informa p_negocio_id.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer(
  "supabase/migrations/20270141940000_equipo_contexto_negocio.sql",
);
const espejo = leer("supabase/sql/fase153-equipo-contexto-negocio.sql");
const cliente = leer("src/lib/negocioNube.ts");
const adminEquipo = leer("src/app/admin/equipo/page.tsx");

test("migración y espejo de equipo son idénticos", () => {
  assert.equal(sql, espejo);
});

test("SQL retira las firmas viejas y crea las nuevas con p_negocio_id", () => {
  assert.match(
    sql,
    /drop function if exists public\.invitar_miembro\(text, text\);/,
  );
  assert.match(sql, /drop function if exists public\.equipo_negocio\(\);/);
  assert.match(
    sql,
    /drop function if exists public\.invitaciones_negocio\(\);/,
  );
  assert.match(
    sql,
    /drop function if exists public\.cambiar_estado_miembro\(uuid, boolean\);/,
  );
  assert.match(sql, /drop function if exists public\.f3_negocio_gestionable\(\);/);

  assert.match(
    sql,
    /f3_negocio_gestionable\(\s*p_negocio_id uuid default null\s*\)/,
  );
  assert.match(
    sql,
    /invitar_miembro\(\s*p_email text,\s*p_rol text default 'empleado',\s*p_negocio_id uuid default null\s*\)/,
  );
  assert.match(sql, /equipo_negocio\(\s*p_negocio_id uuid default null\s*\)/);
  assert.match(
    sql,
    /invitaciones_negocio\(\s*p_negocio_id uuid default null\s*\)/,
  );
  assert.match(
    sql,
    /cambiar_estado_miembro\(\s*p_usuario_id uuid,\s*p_activo boolean,\s*p_negocio_id uuid default null\s*\)/,
  );
});

test("el contexto explícito valida membresía/admin antes del fallback", () => {
  assert.match(
    sql,
    /if p_negocio_id is not null then[\s\S]{0,500}public\.es_miembro_negocio\(p_negocio_id\)[\s\S]{0,250}public\.es_admin_negocio\(p_negocio_id\)/,
  );
  assert.match(
    sql,
    /f3_negocio_gestionable\(\s*p_negocio_id uuid default null\s*\)[\s\S]*?-- Fallback histórico/,
  );
  assert.match(
    sql,
    /v_gestion := public\.f3_negocio_gestionable\(p_negocio_id\);/,
  );
  assert.match(
    sql,
    /revoke all on function public\.f3_negocio_gestionable\(uuid\) from public, anon, authenticated;/,
  );
  assert.match(sql, /notify pgrst, 'reload schema';/);
});

test("el cliente de equipo pasa p_negocio_id solo si hay negocio activo", () => {
  assert.match(cliente, /getAccesoActual\(\)\?\.negocioId/);
  assert.match(cliente, /p_negocio_id: negocioId/);
  assert.match(
    cliente,
    /cliente\.rpc\("equipo_negocio", \{ p_negocio_id: negocioId \}\)/,
  );
  assert.match(cliente, /await cliente\.rpc\("equipo_negocio"\)/);
});

test("no se envía nunca p_negocio_id null", () => {
  assert.doesNotMatch(cliente, /p_negocio_id:\s*null/);
});

test("la pantalla de equipo recarga cuando cambia el negocio activo", () => {
  assert.match(
    adminEquipo,
    /const \{ nombreNegocio, negocioId, userId \} = useAcceso\(\)/,
  );
  assert.match(adminEquipo, /\[cargar, negocioId\]/);
  assert.match(adminEquipo, /\[negocioId\]/);
});

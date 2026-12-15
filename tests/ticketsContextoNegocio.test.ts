import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tramo 3B — tickets de negocio multi-negocio.
 *
 * Las RPC de tickets de negocio deben recibir p_negocio_id y validar que la
 * cuenta sea admin de ESE negocio. El formulario público y los wrappers de
 * superadmin quedan fuera de este cambio.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer(
  "supabase/migrations/20270141950000_tickets_contexto_negocio.sql",
);
const espejo = leer("supabase/sql/fase154-tickets-contexto-negocio.sql");
const cliente = leer("src/lib/ticketsNube.ts");
const soporte = leer("src/components/soporte/soporte-panel.tsx");

test("migración y espejo de tickets son idénticos", () => {
  assert.equal(sql, espejo);
});

test("SQL retira las firmas viejas y agrega p_negocio_id", () => {
  assert.match(
    sql,
    /drop function if exists public\.crear_ticket\(text, text, text, jsonb\);/,
  );
  assert.match(sql, /drop function if exists public\.mis_tickets\(integer\);/);
  assert.match(sql, /drop function if exists public\.mi_ticket\(uuid\);/);
  assert.match(
    sql,
    /drop function if exists public\.responder_ticket\(uuid, text\);/,
  );
  assert.match(sql, /drop function if exists public\.cerrar_ticket\(uuid\);/);
  assert.match(
    sql,
    /drop function if exists public\.f4_ticket_negocio_admin\(\);/,
  );

  assert.match(
    sql,
    /f4_ticket_negocio_admin\(\s*p_negocio_id uuid default null\s*\)/,
  );
  assert.match(
    sql,
    /crear_ticket\(\s*p_tipo text,\s*p_asunto text,\s*p_descripcion text,\s*p_metadata jsonb default '\{\}'::jsonb,\s*p_negocio_id uuid default null\s*\)/,
  );
  assert.match(
    sql,
    /mis_tickets\(\s*p_limit integer default 50,\s*p_negocio_id uuid default null\s*\)/,
  );
  assert.match(
    sql,
    /mi_ticket\(\s*p_id uuid,\s*p_negocio_id uuid default null\s*\)/,
  );
  assert.match(
    sql,
    /responder_ticket\(\s*p_id uuid,\s*p_mensaje text,\s*p_negocio_id uuid default null\s*\)/,
  );
  assert.match(
    sql,
    /cerrar_ticket\(\s*p_id uuid,\s*p_negocio_id uuid default null\s*\)/,
  );
});

test("el helper valida admin del contexto explícito y no cae al más antiguo", () => {
  assert.match(
    sql,
    /if p_negocio_id is not null then[\s\S]{0,180}public\.es_admin_negocio\(p_negocio_id\)[\s\S]{0,120}return p_negocio_id;/,
  );
  assert.match(
    sql,
    /v_negocio := public\.f4_ticket_negocio_admin\(p_negocio_id\);/,
  );
  assert.match(sql, /v_negocio := public\.f4_negocio_del_usuario\(\)/);
});

test("el cliente de tickets pasa p_negocio_id solo con negocio activo", () => {
  assert.match(cliente, /getAccesoActual\(\)\?\.negocioId/);
  for (const fn of [
    "crear_ticket",
    "mis_tickets",
    "mi_ticket",
    "responder_ticket",
    "cerrar_ticket",
  ]) {
    assert.match(cliente, new RegExp(`cliente\\.rpc\\("${fn}"`));
  }
  assert.match(cliente, /p_negocio_id: negocioId/);
  assert.doesNotMatch(cliente, /p_negocio_id:\s*null/);
});

test("soporte recarga y limpia la selección al cambiar el negocio activo", () => {
  assert.match(
    soporte,
    /const \{ cargando: cargandoAcceso, esAdmin, negocioId \} = useAcceso\(\)/,
  );
  assert.match(soporte, /\[cargandoAcceso, esAdmin, negocioId, cargar\]/);
  assert.match(soporte, /setSeleccionado\(null\)/);
  assert.match(soporte, /setDetalle\(null\)/);
});

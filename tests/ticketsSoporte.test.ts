import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Fase 149 — tickets de soporte.
 * La semántica con datos vive en supabase/tests/local/630_tickets_soporte.sql.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase149-tickets-soporte.sql");
const migracion = leer(
  "supabase/migrations/20270141840000_tickets_soporte.sql",
);

test("migración y espejo SQL", () => {
  assert.equal(migracion, sql);
});

test("esquema de tickets y mensajes", () => {
  assert.match(sql, /create table if not exists public\.tickets_soporte/);
  assert.match(sql, /create table if not exists public\.ticket_mensajes/);
  assert.match(sql, /duda', 'falla', 'plan_pago', 'carga_catalogo/);
  assert.match(sql, /abierto', 'en_revision', 'esperando_negocio/);
  assert.match(sql, /metadata/);
  assert.match(sql, /constraint tickets_soporte_publico_check/);
});

test("RLS estricta sin acceso directo", () => {
  assert.match(sql, /enable row level security/);
  assert.match(
    sql,
    /revoke all on table public\.tickets_soporte from anon, authenticated/,
  );
  assert.match(
    sql,
    /revoke all on table public\.ticket_mensajes from anon, authenticated/,
  );
});

test("RPCs de negocio y SuperAdmin", () => {
  assert.match(sql, /function public\.crear_ticket\(/);
  assert.match(sql, /function public\.mis_tickets\(/);
  assert.match(sql, /function public\.mi_ticket\(/);
  assert.match(sql, /function public\.responder_ticket\(/);
  assert.match(sql, /function public\.cerrar_ticket\(/);
  assert.match(sql, /function public\.admin_tickets\(/);
  assert.match(sql, /function public\.admin_ticket\(/);
  assert.match(sql, /function public\.admin_responder_ticket\(/);
  assert.match(sql, /es_superadmin_aal2/);
});

test("solicitud pública de catálogo con anti-abuso", () => {
  assert.match(sql, /crear_ticket_publico_catalogo/);
  assert.match(sql, /interval '24 hours'/);
  assert.match(sql, /rate_limited/);
  assert.match(sql, /p_honeypot/);
  assert.match(sql, /limite_tickets/);
  assert.match(sql, /modalidad/);
  assert.match(sql, /cantidad_estimada/);
  assert.match(sql, /No hay precio fijo|No se usa para precios/);
  assert.doesNotMatch(sql, /['"]precio['"]\s*:/i);
});

test("no toca solicitudes_soporte", () => {
  assert.doesNotMatch(sql, /solicitudes_soporte/);
});

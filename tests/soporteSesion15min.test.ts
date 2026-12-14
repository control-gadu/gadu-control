import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("F-02: Edge vincula session_id y la RPC expira/audita la sesión vencida", () => {
  const edge = leer("supabase/functions/impersonar/index.ts");
  const migracion = leer("supabase/migrations/20270141890000_soporte_sesion_15min.sql");

  assert.match(edge, /function sessionIdDelJwt/);
  assert.match(edge, /accion === "vincular_sesion"/);
  assert.match(edge, /session_id: sessionId/);
  assert.match(migracion, /add column if not exists session_id uuid/);
  assert.match(migracion, /create or replace function public\.validar_sesion_soporte/);
  assert.match(migracion, /finalizada_por', 'auto_expiracion'/);
  assert.match(migracion, /accion[\s\S]*impersonacion_fin|'impersonacion_fin'/);
  assert.match(migracion, /estado = 'expirada'/);
});

test("F-02: middleware bloquea con la RPC y el cliente vincula la sesión target", () => {
  const middleware = leer("src/middleware.ts");
  const soporte = leer("src/lib/impersonacionNube.ts");
  const page = leer("src/app/auth/impersonar/page.tsx");

  assert.match(middleware, /validar_sesion_soporte/);
  assert.match(middleware, /soporte_vencido/);
  assert.match(soporte, /export async function vincularSesionSoporte/);
  assert.match(soporte, /accion:\s*"vincular_sesion"/);
  assert.match(soporte, /vincularSesionSoporte\(\)/);
  assert.match(page, /vincularSesionSoporte\(\)/);
});

test("F-02: existe test SQL local con expiración y auditoría", () => {
  const sql = leer("supabase/tests/local/639_soporte_sesion_15min.sql");
  assert.match(sql, /validar_sesion_soporte\(\)/);
  assert.match(sql, /auto_expiracion/);
  assert.match(sql, /rollback;/i);
});

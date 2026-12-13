import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("Founder no pasa por el modal de Pro y conserva la landing", () => {
  const pagina = leer("src/app/mi-pagina/page.tsx");
  const landing = leer("src/lib/landingNube.ts");
  const sql = leer("supabase/sql/fase98-planes-freemium-pro-premium.sql");

  assert.match(pagina, /const esFounder =/);
  assert.match(pagina, /const liberaLanding = esFounder/);
  assert.match(pagina, /if \(!liberaLanding\)/);
  assert.match(landing, /guardarMiLanding/);
  assert.match(sql, /v_es_lifetime or coalesce\(v_plan\.libera_landing, false\)/);
  assert.match(sql, /'es_lifetime', v_panel->'es_lifetime'/);
});

test("el canje de código no toca a un Founder", () => {
  const sql = leer("supabase/sql/fase102-codigos-gadu.sql");

  assert.match(sql, /if coalesce\(v_susc\.es_lifetime, false\) then/);
  assert.match(sql, /'motivo', 'es_founder'/);
});

test("cuentas tiene búsqueda, filtro Founder y acceso al negocio", () => {
  const page = leer("src/app/superadmin/cuentas/page.tsx");

  assert.match(page, /Buscar cuentas/);
  assert.match(page, /FiltroCuentas/);
  assert.match(page, /Founder/);
  assert.match(page, /negocio\?\.esFounder/);
  assert.match(page, /\/superadmin\/negocios\/\$\{negocio\.negocioId\}/);
  assert.match(page, /Gestionar/);
});

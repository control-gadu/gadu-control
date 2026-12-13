import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Fase 144 — invitaciones Founder y defensa temporal.
 * La semántica con datos vive en supabase/tests/local/625_founder_invitaciones.sql.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase144-founder-invitaciones.sql");
const migracion = leer(
  "supabase/migrations/20270141790000_founder_invitaciones.sql",
);
const edge = leer("supabase/functions/enviar-invitacion-founder/index.ts");
const helper = leer("src/lib/founderInvitacionesNube.ts");
const panel = leer("src/components/superadmin/founder-invitaciones.tsx");
const onboarding = leer("src/lib/negocioNube.ts");
const routes = leer("src/lib/authRoutes.ts");

test("la tabla guarda hash, niveles y vencimiento de 14 días", () => {
  assert.match(sql, /create table if not exists public\.founder_invitaciones/);
  assert.match(sql, /email_normalizado text not null/);
  assert.match(sql, /token_hash\s+text not null unique/);
  assert.match(sql, /nivel in \('6m', '1y', 'lifetime'\)/);
  assert.match(sql, /pendiente_negocio/);
  assert.match(sql, /interval '14 days'/);
  assert.match(sql, /sha256\(convert_to/);
});

test("las RPCs cubren crear, listar, revocar, reenviar, aceptar y aplicar", () => {
  for (const rpc of [
    "admin_crear_invitacion_founder",
    "admin_founder_invitaciones",
    "admin_revocar_invitacion_founder",
    "admin_reenviar_invitacion_founder",
    "aceptar_invitacion_founder",
    "aplicar_founder_pendiente",
  ]) {
    assert.match(sql, new RegExp(`function public\\.${rpc}`));
  }
  assert.match(sql, /founder_lifetime_otorgado/);
  assert.match(sql, /founder_temporal_otorgado/);
  assert.match(sql, /interval '6 months'/);
  assert.match(sql, /interval '1 year'/);
});

test("el entitlement y la landing defienden un Founder temporal vencido", () => {
  assert.match(sql, /function public\.f4_founder_vigente/);
  assert.match(sql, /v_founder_vigente := public\.f4_founder_vigente/);
  assert.match(
    sql,
    /if v_es_lifetime and public\.f4_founder_vigente\(v_negocio\) then/,
  );
  assert.match(
    sql,
    /Defensivo: temporal vencido, aunque el cierre perezoso todavía no corrió/,
  );
});

test("la migración es espejo del SQL", () => {
  assert.equal(migracion, sql);
});

test("el email usa proveedor propio y cae a sin_proveedor", () => {
  assert.match(edge, /RESEND_API_KEY/);
  assert.match(edge, /sin_proveedor/);
  assert.doesNotMatch(edge, /inviteUserByEmail/);
  assert.match(edge, /es_superadmin_aal2/);
  assert.match(edge, /no_superadmin/);
});

test("la UI permite crear, copiar, reenviar y revocar", () => {
  assert.match(helper, /admin_crear_invitacion_founder/);
  assert.match(helper, /enviar-invitacion-founder/);
  assert.match(helper, /aceptar_invitacion_founder/);
  assert.match(helper, /aplicar_founder_pendiente/);
  assert.match(panel, /Copiar link/);
  assert.match(panel, /Reenviar/);
  assert.match(panel, /Revocar/);
  assert.match(onboarding, /aplicarFounderPendiente/);
});

test("la ruta /founder es pública y no colisiona con landings", () => {
  assert.match(routes, /"\/founder"/);
  assert.match(routes, /"\/founder\/"/);
});

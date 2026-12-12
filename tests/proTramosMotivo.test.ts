import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(
  new URL("../src/components/superadmin/pro/tramos-pro.tsx", import.meta.url),
  "utf8",
);
const nube = readFileSync(
  new URL("../src/lib/proCuposNube.ts", import.meta.url),
  "utf8",
);
const sql = readFileSync(
  new URL(
    "../supabase/migrations/20270141530000_superadmin_aal2_rpc_cobros_soporte.sql",
    import.meta.url,
  ),
  "utf8",
);

/**
 * P1.9: el editor de tramos exige motivo y lo manda a la RPC, que lo guarda
 * en audit_log sin tocar precios pactados de cupos existentes.
 */

test("TramosPro exige motivo antes de guardar", () => {
  assert.match(ui, /const \[motivo, setMotivo\]/);
  assert.match(ui, /if \(motivo\.trim\(\)\.length < 3\)/);
  assert.match(ui, /motivo: motivo\.trim\(\)/);
  assert.match(ui, /Motivo del cambio/);
});

test("la RPC recibe y audita el motivo", () => {
  assert.match(nube, /p_motivo: texto\(input\.motivo\)/);
  assert.match(sql, /'motivo', nullif\(btrim\(coalesce\(p_motivo, ''\)\), ''\)/);
});

test("el guardado de tramo no actualiza pro_cupos ni suscripciones", () => {
  const desde = sql.indexOf("create or replace function public.admin_guardar_tramo_pro");
  const hasta = sql.indexOf("-- testeo_metricas_admin", desde);
  assert.ok(desde > 0 && hasta > desde);

  const cuerpo = sql.slice(desde, hasta);
  assert.match(cuerpo, /update public\.pro_tramos/);
  assert.doesNotMatch(cuerpo, /update public\.pro_cupos/);
  assert.doesNotMatch(cuerpo, /update public\.suscripciones/);
});

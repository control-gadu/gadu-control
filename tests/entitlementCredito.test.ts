import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  construirEntitlementTurnos,
} from "../src/lib/entitlementTurnos.ts";
import {
  entitlementARespuesta,
  parsearCuerpo,
} from "../src/lib/entitlementTurnosServer.ts";

/**
 * P0.3 — contrato email/endpoint -> Turnos con crédito Pro.
 * El caso con datos reales vive en supabase/tests/local/636_entitlement_credito.sql.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sql = leer("supabase/sql/fase151-entitlement-credito-trial.sql");
const migracion = leer(
  "supabase/migrations/20270141860000_entitlement_credito_trial.sql",
);
const route = leer("src/app/api/gadu/entitlement-turnos/route.ts");

const UUID = "11111111-1111-4111-8111-111111111111";
const NEGOCIO = "22222222-2222-4222-8222-222222222222";
const HASTA = "2027-03-01T00:00:00.000Z";

test("migración y espejo", () => {
  assert.equal(migracion, sql);
});

test("el crédito se serializa como Pro pago con valid_until", () => {
  const entitlement = construirEntitlementTurnos(
    {
      subject: UUID,
      negocioId: NEGOCIO,
      plan: "pro",
      source: "paid",
      validUntil: HASTA,
    },
    new Date("2026-12-14T00:00:00.000Z"),
  );
  assert.equal(entitlement.ok, true);
  if (!entitlement.ok) return;

  const respuesta = entitlementARespuesta(entitlement);
  assert.equal(respuesta.plan, "pro");
  assert.equal(respuesta.pro, true);
  assert.equal(respuesta.source, "paid");
  assert.equal(respuesta.valid_until, HASTA);
  assert.equal(respuesta.trial, false);
  assert.equal(respuesta.es_pro, true);
  assert.deepEqual(respuesta.features, { turnos_pro: true });
  assert.equal(respuesta.negocio_id, NEGOCIO);
});

test("el trial conserva trial/source/fecha y no se pisa", () => {
  const entitlement = construirEntitlementTurnos(
    {
      subject: UUID,
      negocioId: NEGOCIO,
      plan: "pro",
      source: "trial",
      validUntil: HASTA,
      trialHasta: HASTA,
    },
    new Date("2026-12-14T00:00:00.000Z"),
  );
  assert.equal(entitlement.ok, true);
  if (!entitlement.ok) return;

  assert.equal(entitlement.trial, true);
  assert.equal(entitlement.source, "trial");
  assert.equal(entitlement.validUntil, HASTA);
  assert.equal(entitlement.trialHasta, HASTA);
});

test("el crédito no puede pisar Founder ni un Pro pago", () => {
  const founder = construirEntitlementTurnos(
    {
      subject: UUID,
      negocioId: NEGOCIO,
      plan: "founder",
      source: "founder",
    },
    new Date("2026-12-14T00:00:00.000Z"),
  );
  assert.equal(founder.ok, true);
  if (founder.ok) {
    assert.equal(founder.source, "founder");
    assert.equal(founder.validUntil, null);
  }

  const paid = construirEntitlementTurnos(
    {
      subject: UUID,
      negocioId: NEGOCIO,
      plan: "premium",
      source: "paid",
      validUntil: HASTA,
    },
    new Date("2026-12-14T00:00:00.000Z"),
  );
  assert.equal(paid.ok, true);
  if (paid.ok) {
    assert.equal(paid.plan, "premium");
    assert.equal(paid.validUntil, HASTA);
  }
});

test("el contrato acepta control_negocio_id y lo normaliza", () => {
  const cuerpo = parsearCuerpo(
    JSON.stringify({
      email: "Duenia@Gmail.com",
      control_negocio_id: NEGOCIO.toUpperCase(),
    }),
  );
  assert.equal(cuerpo.ok, true);
  if (!cuerpo.ok) return;
  assert.equal(cuerpo.cuerpo.email, "duenia@gmail.com");
  assert.equal(cuerpo.cuerpo.controlNegocioId, NEGOCIO);
});

test("la migración conserva trial antes de aplicar el crédito", () => {
  assert.match(sql, /if v_trial then\s+return p_json;/);
  assert.match(sql, /'\{source\}'/);
  assert.match(sql, /'"paid"'/);
  assert.match(sql, /valid_until/);
  assert.match(route, /controlNegocioId/);
  assert.match(route, /CABECERA_FIRMA/);
  assert.match(route, /CABECERA_SECRETO/);
});

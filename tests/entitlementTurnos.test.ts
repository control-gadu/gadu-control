import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DIAS_PRUEBA_PRO_TURNOS,
  MATRIZ_TURNOS_PRO,
  PLANES_CON_TURNOS_PRO,
  VERSION_ENTITLEMENT_TURNOS,
  construirEntitlementTurnos,
  featuresTurnosParaPlan,
  parseEntitlementTurnos,
  type EntitlementTurnos,
  type EntitlementTurnosError,
  type EntitlementTurnosOk,
} from "../src/lib/entitlementTurnos.ts";

/**
 * Paso 1 del Plan Pro compartido: contrato, matriz y parser puros.
 * No hay fetch, Supabase ni UI.
 */

const AHORA = new Date("2026-12-11T12:00:00.000Z");
const FUTURO = "2027-01-10T12:00:00.000Z";
const PASADO = "2026-12-10T12:00:00.000Z";

const USER = "11111111-1111-4111-8111-111111111111";
const NEGOCIO = "22222222-2222-4222-8222-222222222222";

function ok(valor: EntitlementTurnos): EntitlementTurnosOk {
  if (!valor.ok) {
    assert.fail(`Se esperaba ok, vino ${valor.motivo}: ${valor.error ?? ""}`);
  }
  return valor;
}

function error(valor: EntitlementTurnos): EntitlementTurnosError {
  if (valor.ok) assert.fail("Se esperaba un entitlement de error.");
  return valor;
}

function construir(
  cambios: Partial<Parameters<typeof construirEntitlementTurnos>[0]> = {},
): EntitlementTurnos {
  return construirEntitlementTurnos(
    {
      subject: USER,
      negocioId: NEGOCIO,
      plan: "pro",
      source: "paid",
      validUntil: FUTURO,
      issuedAt: AHORA.toISOString(),
      ...cambios,
    },
    AHORA,
  );
}

test("la matriz solo habilita Turnos Pro para Founder, Premium y Pro", () => {
  assert.deepEqual(MATRIZ_TURNOS_PRO, {
    founder: true,
    premium: true,
    pro: true,
    freemium: false,
  });
  assert.deepEqual(PLANES_CON_TURNOS_PRO, ["founder", "premium", "pro"]);
  assert.deepEqual(featuresTurnosParaPlan("founder"), { turnos_pro: true });
  assert.deepEqual(featuresTurnosParaPlan("premium"), { turnos_pro: true });
  assert.deepEqual(featuresTurnosParaPlan("pro"), { turnos_pro: true });
  assert.deepEqual(featuresTurnosParaPlan("freemium"), {
    turnos_pro: false,
  });
});

test("Founder es Pro vitalicio, sin vencimiento y sin trial", () => {
  const r = ok(
    construir({
      plan: "founder",
      source: "founder",
      validUntil: null,
    }),
  );

  assert.equal(r.version, VERSION_ENTITLEMENT_TURNOS);
  assert.equal(r.plan, "founder");
  assert.equal(r.pro, true);
  assert.equal(r.trial, false);
  assert.equal(r.source, "founder");
  assert.equal(r.validUntil, null);
  assert.equal(r.trialHasta, null);
  assert.deepEqual(r.features, { turnos_pro: true });
});

test("Founder ignora una fecha de vencimiento que no corresponde", () => {
  const r = ok(
    construir({
      plan: "founder",
      source: "founder",
      validUntil: PASADO,
    }),
  );

  assert.equal(r.pro, true);
  assert.equal(r.validUntil, null);
  assert.equal(r.trial, false);
});

test("Premium vigente habilita Turnos Pro", () => {
  const r = ok(construir({ plan: "premium" }));

  assert.equal(r.plan, "premium");
  assert.equal(r.pro, true);
  assert.equal(r.trial, false);
  assert.equal(r.source, "paid");
  assert.equal(r.validUntil, FUTURO);
  assert.deepEqual(r.features, { turnos_pro: true });
});

test("Pro vigente habilita Turnos Pro", () => {
  const r = ok(construir());

  assert.equal(r.plan, "pro");
  assert.equal(r.pro, true);
  assert.equal(r.trial, false);
  assert.equal(r.features.turnos_pro, true);
});

test("Pro vencido se normaliza a Freemium y no habilita Turnos", () => {
  const r = ok(construir({ validUntil: PASADO }));

  assert.equal(r.plan, "freemium");
  assert.equal(r.pro, false);
  assert.equal(r.trial, false);
  assert.equal(r.source, "paid");
  assert.equal(r.validUntil, PASADO);
  assert.deepEqual(r.features, { turnos_pro: false });
});

test("la prueba de 15 días cruza como Pro trial con fecha exacta", () => {
  const r = ok(
    construir({
      plan: "pro",
      source: "trial",
      validUntil: FUTURO,
      trialHasta: FUTURO,
    }),
  );

  assert.equal(DIAS_PRUEBA_PRO_TURNOS, 15);
  assert.equal(r.plan, "pro");
  assert.equal(r.pro, true);
  assert.equal(r.trial, true);
  assert.equal(r.source, "trial");
  assert.equal(r.validUntil, FUTURO);
  assert.equal(r.trialHasta, FUTURO);
  assert.deepEqual(r.features, { turnos_pro: true });
});

test("la prueba vencida no habilita Turnos y deja de ser trial", () => {
  const r = ok(
    construir({
      plan: "pro",
      source: "trial",
      validUntil: PASADO,
      trialHasta: PASADO,
    }),
  );

  assert.equal(r.plan, "freemium");
  assert.equal(r.pro, false);
  assert.equal(r.trial, false);
  assert.equal(r.source, "trial");
  assert.equal(r.validUntil, PASADO);
  assert.equal(r.trialHasta, PASADO);
  assert.deepEqual(r.features, { turnos_pro: false });
});

test("Freemium no habilita Turnos Pro", () => {
  const r = ok(
    construir({
      plan: "freemium",
      source: "freemium",
      validUntil: null,
    }),
  );

  assert.equal(r.plan, "freemium");
  assert.equal(r.pro, false);
  assert.equal(r.trial, false);
  assert.equal(r.source, "freemium");
  assert.equal(r.validUntil, null);
  assert.deepEqual(r.features, { turnos_pro: false });
});

test("un freemium vencido con source trial/paid se normaliza limpio", () => {
  for (const source of ["trial", "paid"] as const) {
    const r = ok(
      parseEntitlementTurnos(
        {
          version: VERSION_ENTITLEMENT_TURNOS,
          subject: USER,
          negocio_id: NEGOCIO,
          plan: "freemium",
          source,
          valid_until: PASADO,
          trial_hasta: source === "trial" ? PASADO : null,
          issued_at: AHORA.toISOString(),
        },
        AHORA,
      ),
    );

    assert.equal(r.plan, "freemium");
    assert.equal(r.pro, false);
    assert.equal(r.trial, false);
    assert.equal(r.source, "freemium");
    assert.equal(r.validUntil, null);
    assert.deepEqual(r.features, { turnos_pro: false });
  }
});

test("un source desconocido sigue siendo contrato inválido", () => {
  const r = error(
    parseEntitlementTurnos(
      {
        version: VERSION_ENTITLEMENT_TURNOS,
        subject: USER,
        negocio_id: NEGOCIO,
        plan: "freemium",
        source: "otro",
        issued_at: AHORA.toISOString(),
      },
      AHORA,
    ),
  );

  assert.equal(r.motivo, "contrato_invalido");
});

test("la trial se infiere por trialHasta aunque no venga source", () => {
  const r = ok(
    construir({
      source: undefined,
      trialHasta: FUTURO,
      validUntil: null,
    }),
  );

  assert.equal(r.source, "trial");
  assert.equal(r.trial, true);
  assert.equal(r.validUntil, FUTURO);
  assert.equal(r.plan, "pro");
});

test("trial sin fecha exacta es inválida", () => {
  const r = error(
    construir({
      source: "trial",
      validUntil: null,
      trialHasta: null,
    }),
  );

  assert.equal(r.motivo, "fecha_invalida");
});

test("trial con fechas distintas es inválida", () => {
  const r = error(
    construir({
      source: "trial",
      validUntil: FUTURO,
      trialHasta: PASADO,
    }),
  );

  assert.equal(r.motivo, "contrato_invalido");
});

test("trial solo aplica a Pro", () => {
  const r = error(
    construir({
      plan: "premium",
      source: "trial",
      validUntil: FUTURO,
      trialHasta: FUTURO,
    }),
  );

  assert.equal(r.motivo, "contrato_invalido");
});

test("un plan pago necesita validUntil", () => {
  const r = error(construir({ validUntil: null }));

  assert.equal(r.motivo, "fecha_invalida");
});

test("trialHasta no se acepta fuera de trial", () => {
  const r = error(construir({ source: "paid", trialHasta: FUTURO }));

  assert.equal(r.motivo, "contrato_invalido");
});

test("Founder exige source founder", () => {
  const r = error(
    construir({
      plan: "founder",
      source: "paid",
      validUntil: null,
    }),
  );

  assert.equal(r.motivo, "contrato_invalido");
});

test("Freemium exige source freemium", () => {
  const r = error(
    construir({
      plan: "freemium",
      source: "paid",
      validUntil: null,
    }),
  );

  assert.equal(r.motivo, "contrato_invalido");
});

test("rechaza subject, negocio, plan y source inválidos", () => {
  assert.equal(error(construir({ subject: "no-es-uuid" })).motivo, "contrato_invalido");
  assert.equal(
    error(construir({ negocioId: "no-es-uuid" })).motivo,
    "contrato_invalido",
  );
  assert.equal(
    error(construir({ plan: "oro" as never })).motivo,
    "plan_invalido",
  );
  assert.equal(
    error(construir({ source: "otro" as never })).motivo,
    "contrato_invalido",
  );
  assert.equal(error(construir({ issuedAt: "no-es-fecha" })).motivo, "fecha_invalida");
});

test("parsea snake_case y recalcula pro/features", () => {
  const r = ok(
    parseEntitlementTurnos(
      {
        ok: true,
        version: 1,
        subject: USER,
        negocio_id: NEGOCIO,
        plan: "pro",
        pro: false,
        trial: false,
        source: "paid",
        valid_until: FUTURO,
        trial_hasta: null,
        features: { turnos_pro: false },
        issued_at: AHORA.toISOString(),
      },
      AHORA,
    ),
  );

  assert.equal(r.plan, "pro");
  assert.equal(r.pro, true);
  assert.deepEqual(r.features, { turnos_pro: true });
  assert.equal(r.negocioId, NEGOCIO);
  assert.equal(r.validUntil, FUTURO);
});

test("parsea camelCase", () => {
  const r = ok(
    parseEntitlementTurnos(
      {
        ok: true,
        version: 1,
        subject: USER,
        negocioId: NEGOCIO,
        plan: "premium",
        source: "paid",
        validUntil: FUTURO,
        issuedAt: AHORA.toISOString(),
      },
      AHORA,
    ),
  );

  assert.equal(r.plan, "premium");
  assert.equal(r.pro, true);
  assert.equal(r.negocioId, NEGOCIO);
  assert.equal(r.validUntil, FUTURO);
});

test("parsea desde array y desde string JSON", () => {
  const payload = {
    ok: true,
    version: 1,
    subject: USER,
    plan: "founder",
    source: "founder",
    valid_until: null,
  };

  assert.equal(ok(parseEntitlementTurnos([payload], AHORA)).plan, "founder");
  assert.equal(
    ok(parseEntitlementTurnos(JSON.stringify(payload), AHORA)).plan,
    "founder",
  );
});

test("acepta ok:false con motivo y error", () => {
  const r = error(
    parseEntitlementTurnos(
      { ok: false, motivo: "sin_sesion", error: "Falta iniciar sesión." },
      AHORA,
    ),
  );

  assert.equal(r.motivo, "sin_sesion");
  assert.equal(r.error, "Falta iniciar sesión.");
});

test("rechaza versiones, planes y contratos inválidos", () => {
  assert.equal(
    error(parseEntitlementTurnos({ ok: true, version: 2 }, AHORA)).motivo,
    "contrato_invalido",
  );
  assert.equal(
    error(parseEntitlementTurnos({ ok: true, version: 1 }, AHORA)).motivo,
    "plan_invalido",
  );
  assert.equal(
    error(parseEntitlementTurnos({ origen: "turnos" }, AHORA)).motivo,
    "plan_invalido",
  );
  assert.equal(
    error(parseEntitlementTurnos({ ok: true, version: 1, subject: USER }, AHORA))
      .motivo,
    "plan_invalido",
  );
});

test("no acepta origen, email, precios, cupos ni pagos como beneficio", () => {
  const r = error(
    parseEntitlementTurnos(
      {
        ok: true,
        version: 1,
        subject: "no-es-uuid",
        origen: "turnos",
        email: "persona@ejemplo.com",
        plan: "pro",
        source: "paid",
        valid_until: FUTURO,
        precio_pactado_ars: 15000,
        cupo_numero: 3,
        cbu: "0000000000000000000000",
      },
      AHORA,
    ),
  );

  assert.equal(r.motivo, "contrato_invalido");
});

test("el contrato normalizado no filtra campos sensibles", () => {
  const r = ok(
    parseEntitlementTurnos(
      {
        ok: true,
        version: 1,
        subject: USER,
        negocio_id: NEGOCIO,
        plan: "pro",
        source: "paid",
        valid_until: FUTURO,
        precio_pactado_ars: 15000,
        cupo_numero: 3,
        cbu: "0000000000000000000000",
        email: "persona@ejemplo.com",
        pagos: [{ monto: 15000 }],
      },
      AHORA,
    ),
  );

  const serializado = JSON.stringify(r);
  assert.doesNotMatch(serializado, /precio_pactado_ars|cupo_numero|cbu|pagos/);
  assert.doesNotMatch(serializado, /persona@ejemplo\.com/);
  assert.equal(r.pro, true);
});

test("la matriz no se puede mutar desde el contrato", () => {
  const r = ok(construir());
  assert.equal(r.features.turnos_pro, true);
  assert.equal(MATRIZ_TURNOS_PRO.freemium, false);
  assert.equal(PLANES_CON_TURNOS_PRO.includes("freemium"), false);
});

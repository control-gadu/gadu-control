import { test } from "node:test";
import assert from "node:assert/strict";

import { planDe } from "../src/lib/suscripcionParsers.ts";
import { parseNegocioAdmin } from "../src/lib/negocioAdmin.ts";

/**
 * F-06: una Prueba Pro usa el plan comercial Pro con precio 0, pero no es un
 * plan gratuito. Las alertas de SuperAdmin dependen de `esGratis` y los días
 * restantes deben salir del estado de prueba, no quedar forzados a 0.
 */

const planPrueba = {
  id: "plan-pro",
  codigo: "pro",
  nombre: "Pro (prueba)",
  precio_usd: 0,
  limite_empleados: 1,
  limite_revendedores: 1,
  limite_productos: 50,
  dias_duracion: 30,
  es_gratis: false,
  es_prueba_pro: true,
};

const base = {
  id: "neg-1",
  nombre_negocio: "QA Prueba",
  plan: planPrueba,
  suscripcion: {
    estado: "activo",
    estado_efectivo: "trial",
    fecha_inicio: "2026-12-19T00:00:00.000Z",
    fecha_vencimiento: "2027-01-03T00:00:00.000Z",
    saldo_disponible: 0,
    es_lifetime: false,
    es_prueba_pro: true,
    dias_restantes: 14,
    bloqueada: false,
    motivo: "ok",
  },
  uso: { administradores: 1, empleados: 0, revendedores: 0 },
};

test("planDe no clasifica como gratis un plan Pro de Prueba con precio 0", () => {
  const plan = planDe(planPrueba);
  assert.ok(plan);
  assert.equal(plan.esGratis, false);

  const freemium = planDe({
    ...planPrueba,
    id: "plan-freemium",
    codigo: "freemium",
    nombre: "Freemium",
    es_prueba_pro: false,
  });
  assert.ok(freemium);
  assert.equal(freemium.esGratis, true);
});

test("parseNegocioAdmin mantiene trial, no gratis y los días reales", () => {
  const negocio = parseNegocioAdmin(base);
  assert.ok(negocio);
  assert.equal(negocio.suscripcion.esGratis, false);
  assert.equal(negocio.suscripcion.estadoEfectivo, "trial");
  assert.equal(negocio.suscripcion.diasRestantes, 14);
  assert.equal(negocio.plan?.esGratis, false);
});

test("estado_efectivo trial manda antes que precio 0 aunque falte el flag", () => {
  const negocio = parseNegocioAdmin({
    ...base,
    plan: { ...planPrueba, es_prueba_pro: false },
    suscripcion: { ...base.suscripcion, es_prueba_pro: false, dias_restantes: 7 },
  });
  assert.ok(negocio);
  assert.equal(negocio.suscripcion.esGratis, false);
  assert.equal(negocio.suscripcion.estadoEfectivo, "trial");
  assert.equal(negocio.suscripcion.diasRestantes, 7);
});

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  mensajeErrorPro,
  planLabelPro,
  puedeCancelar,
  puedeReembolsar,
  puedeRegistrarPago,
  precioMensualSugeridoPro,
  referenciaPagoPro,
  sugerirMontoPro,
} from "../src/lib/proCupos.ts";

/**
 * Reglas puras del panel de cobros Pro: precio sugerido, referencia,
 * elegibilidad de garantía/cancelación y traducción de errores.
 */

const AHORA = new Date("2026-12-20T00:00:00.000Z");

test("precio mensual sugerido según plan y cupo", () => {
  assert.equal(
    precioMensualSugeridoPro({ planCodigo: "pro", precioPactadoArs: 15000 }),
    15000,
  );
  assert.equal(
    precioMensualSugeridoPro({ planCodigo: "pro", precioPactadoArs: null }),
    35000,
  );
  assert.equal(
    precioMensualSugeridoPro({ planCodigo: "premium", precioPactadoArs: null }),
    70000,
  );
  assert.equal(
    precioMensualSugeridoPro(
      { planCodigo: "freemium", precioPactadoArs: null },
      20000,
    ),
    20000,
  );
  assert.equal(
    precioMensualSugeridoPro({ planCodigo: "freemium", precioPactadoArs: null }),
    35000,
  );
});

test("monto sugerido por período", () => {
  assert.equal(sugerirMontoPro(15000, 30), 15000);
  assert.equal(sugerirMontoPro(15000, 90, 0.05), 42750);
  assert.equal(sugerirMontoPro(20000, 365, 0.15), 204000);
  assert.equal(sugerirMontoPro(0, 30), 0);
  assert.equal(sugerirMontoPro(15000, 0), 0);
});

test("referencia de pago", () => {
  assert.equal(referenciaPagoPro("boutique", 27), "CUPO-27-boutique");
  assert.equal(referenciaPagoPro(null, 27), "CUPO-27");
  assert.equal(referenciaPagoPro("boutique", null), "PRO-boutique");
  assert.equal(referenciaPagoPro(null, null), null);
});

test("reembolso solo dentro de la garantía de 20 días", () => {
  assert.equal(
    puedeReembolsar(
      {
        esLifetime: false,
        garantiaEstado: "vigente",
        garantiaHasta: "2026-12-31T00:00:00.000Z",
      },
      AHORA,
    ),
    true,
  );
  assert.equal(
    puedeReembolsar(
      {
        esLifetime: false,
        garantiaEstado: "vigente",
        garantiaHasta: "2026-12-01T00:00:00.000Z",
      },
      AHORA,
    ),
    false,
  );
  assert.equal(
    puedeReembolsar(
      {
        esLifetime: false,
        garantiaEstado: "solicitada",
        garantiaHasta: "2026-12-31T00:00:00.000Z",
      },
      AHORA,
    ),
    true,
  );
  assert.equal(
    puedeReembolsar(
      {
        esLifetime: true,
        garantiaEstado: "vigente",
        garantiaHasta: "2026-12-31T00:00:00.000Z",
      },
      AHORA,
    ),
    false,
  );
});

test("cancelación y pago según plan", () => {
  assert.equal(
    puedeCancelar({
      esLifetime: false,
      estadoCobro: "al_dia",
      planCodigo: "pro",
    }),
    true,
  );
  assert.equal(
    puedeCancelar({
      esLifetime: false,
      estadoCobro: "al_dia",
      planCodigo: "freemium",
    }),
    false,
  );
  assert.equal(
    puedeCancelar({
      esLifetime: false,
      estadoCobro: "cancelado",
      planCodigo: "pro",
    }),
    false,
  );
  assert.equal(
    puedeCancelar({
      esLifetime: true,
      estadoCobro: "al_dia",
      planCodigo: "pro",
    }),
    false,
  );

  assert.equal(puedeRegistrarPago("pro", false), true);
  assert.equal(puedeRegistrarPago("freemium", false), true);
  assert.equal(puedeRegistrarPago("premium", false), false);
  assert.equal(puedeRegistrarPago("pro", true), false);
  assert.equal(planLabelPro("premium"), "Premium");
  assert.equal(planLabelPro("freemium"), "Pro");
});

test("traduce motivos de error a mensajes limpios", () => {
  assert.match(mensajeErrorPro("sin_sql"), /Fase 1/);
  assert.match(mensajeErrorPro("no_superadmin"), /superadmin/);
  assert.match(mensajeErrorPro("fuera_de_garantia"), /20 días/);
  assert.match(mensajeErrorPro("ya_reembolsado"), /ya fue reembolsado/);
  assert.match(mensajeErrorPro("es_founder"), /Founder/);
  assert.match(mensajeErrorPro("no_downgrade"), /Premium/);
  assert.match(mensajeErrorPro("no_downgrade"), /Pro/);
  assert.match(mensajeErrorPro("otro"), /Probá de nuevo/);
});

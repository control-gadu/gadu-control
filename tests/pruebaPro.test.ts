import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  esPruebaProActiva,
  etiquetaEstadoSuscripcion,
  evaluarSuscripcion,
} from "../src/lib/suscripcion.ts";
import { puedeCancelar } from "../src/lib/proCupos.ts";
import { parseResumenPro } from "../src/lib/resumenPro.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * Prueba Pro (Fase 114): overlay de 15 días sobre Freemium. No cambia el plan
 * guardado, el cupo ni el precio; al vencer vuelve a Freemium sin bloquear.
 */

const AHORA = new Date("2026-12-11T12:00:00.000Z");

test("la prueba Pro está activa solo si fue usada y no venció", () => {
  assert.equal(
    esPruebaProActiva("2026-12-26T12:00:00.000Z", true, AHORA),
    true,
  );
  assert.equal(
    esPruebaProActiva("2026-12-10T12:00:00.000Z", true, AHORA),
    false,
  );
  assert.equal(
    esPruebaProActiva("2026-12-26T12:00:00.000Z", false, AHORA),
    false,
  );
  assert.equal(esPruebaProActiva(null, true, AHORA), false);
});

test("durante la prueba no se bloquea y el estado efectivo es trial", () => {
  const evaluado = evaluarSuscripcion(
    {
      estado: "activo",
      fechaVencimiento: "2126-01-01T00:00:00.000Z",
      saldoDisponible: 0,
      esPruebaPro: true,
      proTrialHasta: "2026-12-26T12:00:00.000Z",
    },
    AHORA,
  );

  assert.equal(evaluado.estadoEfectivo, "trial");
  assert.equal(evaluado.vencida, false);
  assert.equal(evaluado.bloqueada, false);
  assert.equal(evaluado.motivo, "ok");
  assert.equal(evaluado.diasRestantes, 15);
});

test("etiqueta de prueba Pro sin cambiar el resto", () => {
  assert.equal(etiquetaEstadoSuscripcion("trial", true), "Prueba Pro");
  assert.equal(etiquetaEstadoSuscripcion("trial", false), "Prueba gratis");
  assert.equal(etiquetaEstadoSuscripcion("activo", false), "Activa");
});

test("SuperAdmin marca la prueba y no ofrece cancelar como plan pago", () => {
  const resumen = parseResumenPro({
    ok: true,
    bloques: [],
    negocios: [
      {
        negocio_id: "n-1",
        nombre_negocio: "Boutique",
        plan_codigo: "freemium",
        es_prueba_pro: true,
        pro_trial_hasta: "2026-12-26T12:00:00.000Z",
      },
    ],
  });

  assert.ok(resumen);
  const negocio = resumen?.negocios[0];
  assert.equal(negocio?.esPruebaPro, true);
  assert.equal(negocio?.proTrialHasta, "2026-12-26T12:00:00.000Z");
  assert.equal(
    negocio
      ? puedeCancelar({
          esLifetime: negocio.esLifetime,
          estadoCobro: negocio.estadoCobro,
          planCodigo: negocio.planCodigo,
          esPruebaPro: negocio.esPruebaPro,
        })
      : true,
    false,
  );
});

test("el flag global apagado no toca la prueba activa; solo oculta la oferta", () => {
  const tarjeta = leer("src/components/suscripcion/TrialProCard.tsx");
  const pagina = leer("src/app/suscripcion/page.tsx");

  // Default fail-closed y gate después de los estados activo / ya usada.
  assert.match(tarjeta, /habilitada = false/);
  const posActiva = tarjeta.indexOf("if (esPrueba) {");
  const posUsada = tarjeta.indexOf("if (usada) {");
  const posGate = tarjeta.indexOf("if (!habilitada) return null;");
  assert.ok(posActiva >= 0 && posUsada > posActiva && posGate > posUsada);

  // La página consulta el flag global y se lo pasa a la tarjeta.
  assert.match(pagina, /consultarPruebaProGlobal/);
  assert.match(pagina, /habilitada=\{pruebaProHabilitada\}/);
});

test("SuperAdmin sólo ofrece Dar prueba Pro a negocios elegibles y nunca a Founder ni ya usada", () => {
  const negocios = leer("src/components/superadmin/pro/negocios-pro.tsx");
  assert.match(negocios, /!negocio\.esLifetime/);
  assert.match(negocios, /!negocio\.proTrialUsado/);
  assert.match(negocios, /negocio\.planCodigo === "freemium"/);
  assert.match(negocios, /negocio\.cupoNumero === null/);
  assert.match(negocios, /pruebaTerminable =\s*!negocio\.esLifetime && negocio\.esPruebaPro/);
  assert.match(negocios, /onPrueba\(negocio, "iniciar"\)/);
  assert.match(negocios, /onPrueba\(negocio, "terminar"\)/);
});

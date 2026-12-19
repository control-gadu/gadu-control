import { test } from "node:test";
import assert from "node:assert/strict";

import {
  agruparPorBloque,
  parseResumenPro,
  textoEstadoCobro,
} from "../src/lib/resumenPro.ts";

/**
 * Parseo del resumen de SuperAdmin: 4 bloques + una fila por negocio.
 */

function fixture() {
  return {
    ok: true,
    bloques: [
      {
        tramo: 1,
        desde_cupo: 1,
        hasta_cupo: 20,
        precio_ars: 15000,
        etiqueta: "Lanzamiento 1–20",
        cupos_asignados: 20,
        cupos_activos: 18,
        mrr_ars: "270000",
      },
      {
        tramo: 4,
        desde_cupo: 61,
        hasta_cupo: null,
        precio_ars: 35000,
        etiqueta: "Estándar 61+",
        cupos_asignados: 0,
        cupos_activos: 0,
        mrr_ars: 0,
      },
    ],
    negocios: [
      {
        negocio_id: "n1",
        nombre_negocio: "Boutique Sol",
        slug: "boutique-sol",
        dueno_email: "ana@test.local",
        plan_codigo: "pro",
        es_lifetime: false,
        cupo_numero: 7,
        tramo: 1,
        precio_pactado_ars: "15000",
        fecha_visible_hasta: "2027-01-10T00:00:00.000Z",
        fecha_vencimiento: "2027-01-20T00:00:00.000Z",
        dias_restantes: 30,
        en_gracia: false,
        estado_efectivo: "activo",
        bloqueada: false,
        motivo: "ok",
        garantia_hasta: "2026-12-31T00:00:00.000Z",
        garantia_estado: "vigente",
        estado_cobro: "al_dia",
        ultimo_pago: {
          fecha: "2026-12-11T00:00:00.000Z",
          monto_ars: 15000,
          periodo_dias: 30,
          alias_usado: "gadu.pagos",
          metodo: "transferencia",
          comprobante_url: null,
        },
      },
    ],
  };
}

test("parsea bloques y negocios del resumen", () => {
  const resumen = parseResumenPro(fixture());
  assert.ok(resumen);
  if (!resumen) return;

  assert.equal(resumen.bloques.length, 2);
  const primero = resumen.bloques[0];
  assert.equal(primero.tramo, 1);
  assert.equal(primero.desdeCupo, 1);
  assert.equal(primero.hastaCupo, 20);
  assert.equal(primero.precioArs, 15000);
  assert.equal(primero.cuposAsignados, 20);
  assert.equal(primero.cuposActivos, 18);
  assert.equal(primero.mrrArs, 270000);

  const cuarto = resumen.bloques[1];
  assert.equal(cuarto.tramo, 4);
  assert.equal(cuarto.hastaCupo, null);

  assert.equal(resumen.negocios.length, 1);
  const negocio = resumen.negocios[0];
  assert.equal(negocio.negocioId, "n1");
  assert.equal(negocio.nombreNegocio, "Boutique Sol");
  assert.equal(negocio.slug, "boutique-sol");
  assert.equal(negocio.duenoEmail, "ana@test.local");
  assert.equal(negocio.planCodigo, "pro");
  assert.equal(negocio.esLifetime, false);
  assert.equal(negocio.cupoNumero, 7);
  assert.equal(negocio.tramo, 1);
  assert.equal(negocio.tramoEtiqueta, "Lanzamiento 1–20");
  assert.equal(negocio.precioPactadoArs, 15000);
  assert.equal(negocio.estadoCobro, "al_dia");
  assert.equal(negocio.ultimoPago?.montoArs, 15000);
  assert.equal(negocio.ultimoPago?.periodoDias, 30);
  assert.equal(negocio.ultimoPago?.aliasUsado, "gadu.pagos");
  assert.equal(negocio.proTrialUsado, false);
});

test("parsea pro_trial_usado para decidir la acción manual de la prueba Pro", () => {
  const resumen = parseResumenPro({
    ok: true,
    bloques: [],
    negocios: [
      { negocio_id: "usada", pro_trial_usado: true },
      { negocio_id: "activa", pro_trial_usado: "true", es_prueba_pro: true },
      { negocio_id: "nueva", pro_trial_usado: false },
    ],
  });
  assert.ok(resumen);
  if (!resumen) return;
  assert.equal(resumen.negocios[0].proTrialUsado, true);
  assert.equal(resumen.negocios[1].proTrialUsado, true);
  assert.equal(resumen.negocios[2].proTrialUsado, false);
});

test("tolera respuestas inválidas o parciales", () => {
  assert.equal(parseResumenPro(null), null);
  assert.equal(parseResumenPro({ ok: false }), null);
  assert.equal(parseResumenPro({}), null);

  const vacio = parseResumenPro({ ok: true, bloques: [], negocios: [] });
  assert.deepEqual(vacio, { bloques: [], negocios: [] });

  const basura = parseResumenPro({
    ok: true,
    bloques: [{ tramo: 9 }, { tramo: 1 }],
    negocios: [{ nombre_negocio: "sin id" }],
  });
  assert.ok(basura);
  if (!basura) return;
  assert.equal(basura.bloques.length, 1);
  assert.equal(basura.negocios.length, 0);
});

test("Founder y pagos incompletos se parsean con valores seguros", () => {
  const resumen = parseResumenPro({
    ok: true,
    bloques: [],
    negocios: [
      {
        negocio_id: "n2",
        nombre_negocio: "Founder",
        plan_codigo: "premium",
        es_lifetime: "true",
        tramo: null,
        precio_pactado_ars: null,
        ultimo_pago: null,
      },
    ],
  });
  assert.ok(resumen);
  if (!resumen) return;
  const negocio = resumen.negocios[0];
  assert.equal(negocio.esLifetime, true);
  assert.equal(negocio.tramo, null);
  assert.equal(negocio.tramoEtiqueta, "—");
  assert.equal(negocio.precioPactadoArs, null);
  assert.equal(negocio.ultimoPago, null);
  assert.equal(negocio.estadoCobro, "sin_suscripcion");
});

test("agrupa por tramo y deja los sin tramo aparte", () => {
  const resumen = parseResumenPro({
    ok: true,
    bloques: [],
    negocios: [
      { negocio_id: "a", tramo: 1 },
      { negocio_id: "b", tramo: 1 },
      { negocio_id: "c", tramo: 3 },
      { negocio_id: "d", tramo: null },
    ],
  });
  assert.ok(resumen);
  if (!resumen) return;

  const { porTramo, sinTramo } = agruparPorBloque(resumen);
  assert.equal(porTramo.get(1)?.length, 2);
  assert.equal(porTramo.get(3)?.length, 1);
  assert.equal(sinTramo.length, 1);
  assert.equal(sinTramo[0].negocioId, "d");
});

test("etiqueta los estados de cobro y cae a sin suscripción", () => {
  assert.equal(textoEstadoCobro("al_dia"), "Al día");
  assert.equal(textoEstadoCobro("en_gracia"), "En gracia");
  assert.equal(textoEstadoCobro("pendiente"), "Pendiente");
  assert.equal(textoEstadoCobro("garantia"), "Garantía");
  assert.equal(textoEstadoCobro("cancelado"), "Cancelado");
  assert.equal(textoEstadoCobro("otro"), "Sin suscripción");
});

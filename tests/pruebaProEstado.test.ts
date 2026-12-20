import { test } from "node:test";
import assert from "node:assert/strict";

import { parseEstadoPruebaPro } from "../src/lib/pruebaProEstado.ts";

/**
 * Fase 171 — parser puro de `prueba_pro_global_estado()`.
 *
 * `disponible` es lo único que decide si se ofrece la Prueba Pro:
 * flag administrable && compuerta de cupo 60 abierta. Fail-closed.
 */

test("payload completo de la Fase 171: expone el estado y disponible", () => {
  const estado = parseEstadoPruebaPro({
    ok: true,
    habilitada: true,
    cupos_pro_pagos: 61,
    cupos_pro_requeridos: 60,
    compuerta_abierta: true,
    disponible: true,
  });

  assert.deepEqual(estado, {
    ok: true,
    habilitada: true,
    compuertaAbierta: true,
    cuposPagos: 61,
    cuposRequeridos: 60,
    disponible: true,
  });
});

test("flag encendido con compuerta cerrada no habilita la oferta", () => {
  const estado = parseEstadoPruebaPro({
    ok: true,
    habilitada: true,
    cupos_pro_pagos: 59,
    cupos_pro_requeridos: 60,
    compuerta_abierta: false,
    disponible: false,
  });

  assert.equal(estado.ok, true);
  assert.equal(estado.habilitada, true);
  assert.equal(estado.compuertaAbierta, false);
  assert.equal(estado.cuposPagos, 59);
  assert.equal(estado.disponible, false);
});

test("flag apagado con compuerta abierta no habilita la oferta", () => {
  const estado = parseEstadoPruebaPro({
    ok: true,
    habilitada: false,
    cupos_pro_pagos: 60,
    cupos_pro_requeridos: 60,
    compuerta_abierta: true,
    disponible: true,
  });

  assert.equal(estado.habilitada, false);
  assert.equal(estado.compuertaAbierta, true);
  // aunque el servidor mande disponible=true, los flags mandan: fail-closed
  assert.equal(estado.disponible, false);
});

test("respuesta previa a la Fase 171 sin `disponible`: compone flag && compuerta", () => {
  const abierta = parseEstadoPruebaPro({
    ok: true,
    habilitada: true,
    cupos_pro_pagos: 60,
    cupos_pro_requeridos: 60,
    compuerta_abierta: true,
  });
  assert.equal(abierta.disponible, true);

  const cerrada = parseEstadoPruebaPro({
    ok: true,
    habilitada: true,
    cupos_pro_pagos: 10,
    cupos_pro_requeridos: 60,
    compuerta_abierta: false,
  });
  assert.equal(cerrada.disponible, false);
});

test("respuesta previa a la Fase 169 sin `compuerta_abierta`: fail-closed", () => {
  const estado = parseEstadoPruebaPro({ ok: true, habilitada: true });

  assert.equal(estado.ok, true);
  assert.equal(estado.habilitada, true);
  assert.equal(estado.compuertaAbierta, false);
  assert.equal(estado.cuposPagos, null);
  assert.equal(estado.cuposRequeridos, null);
  assert.equal(estado.disponible, false);
});

test("respuestas inválidas quedan ok:false y disponible:false", () => {
  for (const valor of [
    null,
    undefined,
    "texto",
    42,
    [],
    {},
    { ok: false },
    { ok: "true", habilitada: true, compuerta_abierta: true },
  ]) {
    const estado = parseEstadoPruebaPro(valor);
    assert.equal(estado.ok, false, `valor: ${JSON.stringify(valor)}`);
    assert.equal(estado.disponible, false);
    assert.equal(estado.habilitada, false);
    assert.equal(estado.compuertaAbierta, false);
  }
});

test("acepta la fila envuelta en array (PostgREST) y normaliza conteos", () => {
  const estado = parseEstadoPruebaPro([
    {
      ok: true,
      habilitada: true,
      cupos_pro_pagos: "60",
      cupos_pro_requeridos: "60",
      compuerta_abierta: true,
      disponible: true,
    },
  ]);

  assert.equal(estado.ok, true);
  assert.equal(estado.cuposPagos, 60);
  assert.equal(estado.cuposRequeridos, 60);
  assert.equal(estado.disponible, true);

  const invalidos = parseEstadoPruebaPro({
    ok: true,
    habilitada: false,
    cupos_pro_pagos: "no-numero",
    cupos_pro_requeridos: null,
    compuerta_abierta: false,
  });
  assert.equal(invalidos.cuposPagos, null);
  assert.equal(invalidos.cuposRequeridos, null);
});

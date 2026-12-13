import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  parsearOferta,
  parsearOpciones,
  parsearResultadoOferta,
} from "../src/lib/transferenciaOferta.ts";

const OFERTA = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  negocio_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  comprador_email: "compradora@test.local",
  estado: "pendiente",
  plan_codigo: "pro",
  plan_nombre: "Pro",
  plan_vence_en: "2027-01-01T00:00:00Z",
  opciones: { catalogo: true, clientes: false, landing: true },
  corte_en: "2026-12-13T00:00:00Z",
  expira_en: "2026-12-20T00:00:00Z",
};

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("parsea la oferta y la respuesta de creación", () => {
  const oferta = parsearOferta(OFERTA);
  assert.ok(oferta);
  assert.equal(oferta.estado, "pendiente");
  assert.equal(oferta.compradorEmail, "compradora@test.local");
  assert.equal(oferta.planCodigo, "pro");

  const creada = parsearResultadoOferta({
    ok: true,
    transferencia_id: OFERTA.id,
    estado: "pendiente",
    expira_en: OFERTA.expira_en,
  });
  assert.equal(creada.ok, true);
  assert.equal(creada.transferenciaId, OFERTA.id);
  assert.equal(creada.estado, "pendiente");
  assert.equal(creada.oferta, null);
});

test("parsea la oferta actual y el caso sin oferta", () => {
  const actual = parsearResultadoOferta({
    ok: true,
    transferencia: OFERTA,
  });
  assert.equal(actual.ok, true);
  assert.equal(actual.oferta?.id, OFERTA.id);

  const vacia = parsearResultadoOferta({ ok: true, transferencia: null });
  assert.equal(vacia.ok, true);
  assert.equal(vacia.oferta, null);
  assert.equal(vacia.transferenciaId, null);
});

test("sanea opciones y descarta claves desconocidas", () => {
  const opciones = parsearOpciones({
    catalogo: false,
    clientes: true,
    landing: false,
    pin: "NO",
    token: "NO",
  });
  assert.deepEqual(opciones, {
    catalogo: false,
    clientes: true,
    landing: false,
    consentimientoClientes: false,
  });
  assert.equal("pin" in opciones, false);
  assert.equal("token" in opciones, false);

  assert.deepEqual(parsearOpciones({}), {
    catalogo: true,
    clientes: false,
    landing: true,
    consentimientoClientes: false,
  });
});

test("motivos de error se conservan", () => {
  for (const motivo of [
    "sin_sesion",
    "sin_negocio",
    "no_dueno",
    "plan_no_elegible",
    "pendiente",
    "caja_abierta",
    "email_invalido",
    "sin_sql",
  ]) {
    const r = parsearResultadoOferta({ ok: false, motivo });
    assert.equal(r.ok, false, motivo);
    assert.equal(r.motivo, motivo);
  }
});

test("la red usa negocio activo explícito y no cambia dueno_id", () => {
  const red = leer("src/lib/transferenciaOfertaNube.ts");
  assert.match(red, /getAccesoActual\(\)\?\.negocioId/);
  assert.match(red, /p_negocio_id: negocioId/);
  assert.match(red, /iniciar_transferencia_negocio/);
  assert.match(red, /cancelar_transferencia_negocio/);
  assert.match(red, /aceptar_transferencia_negocio/);
  assert.doesNotMatch(red, /set\s+dueno_id|update\s+public\.negocios/i);
});

test("migración y espejo existen sin cambiar dueno_id", () => {
  const sql = leer(
    "supabase/migrations/20270141720000_negocio_transferencias_oferta.sql",
  );
  assert.match(sql, /create table if not exists public\.negocio_transferencias/);
  assert.match(sql, /negocio_transferencia_pendiente_uidx/);
  assert.match(sql, /iniciar_transferencia_negocio/);
  assert.match(sql, /cancelar_transferencia_negocio/);
  assert.doesNotMatch(sql, /update\s+public\.negocios/i);
  assert.equal(
    sql,
    leer("supabase/sql/fase137-negocio-transferencias-oferta.sql"),
  );
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DIAS_ATRIBUCION_REFERIDO,
  guardarCodigoReferidoNegocio,
  leerCodigoReferidoNegocio,
  limpiarCodigoReferidoNegocio,
  linkReferidoNegocio,
  normalizarCodigoReferidoNegocio,
} from "../src/lib/referidoNegocio.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

function almacenMemoria() {
  const datos = new Map<string, string>();
  return {
    getItem: (clave: string) => datos.get(clave) ?? null,
    setItem: (clave: string, valor: string) => {
      datos.set(clave, valor);
    },
    removeItem: (clave: string) => {
      datos.delete(clave);
    },
  };
}

test("normaliza sólo códigos G- de negocio, no UUID de vendedoras", () => {
  assert.equal(normalizarCodigoReferidoNegocio("g-7k2m9q"), "G-7K2M9Q");
  assert.equal(normalizarCodigoReferidoNegocio("G-ABC123"), "G-ABC123");
  assert.equal(normalizarCodigoReferidoNegocio("7K2M9Q"), null);
  assert.equal(
    normalizarCodigoReferidoNegocio("11111111-1111-4111-8111-111111111111"),
    null,
  );
});

test("primer toque: no pisa una atribución vigente", () => {
  const almacen = almacenMemoria();
  const ahora = Date.UTC(2027, 0, 1);

  assert.equal(guardarCodigoReferidoNegocio("G-AAAAAA", ahora, almacen), true);
  assert.equal(guardarCodigoReferidoNegocio("G-BBBBBB", ahora + 1000, almacen), false);
  assert.equal(leerCodigoReferidoNegocio(ahora + 2000, almacen), "G-AAAAAA");
});

test("la atribución vence a los 60 días", () => {
  const almacen = almacenMemoria();
  const ahora = Date.UTC(2027, 0, 1);
  const vencido = ahora + DIAS_ATRIBUCION_REFERIDO * 24 * 60 * 60 * 1000 + 1;

  guardarCodigoReferidoNegocio("G-AAAAAA", ahora, almacen);
  assert.equal(leerCodigoReferidoNegocio(vencido, almacen), null);
  assert.equal(guardarCodigoReferidoNegocio("G-BBBBBB", vencido, almacen), true);
  limpiarCodigoReferidoNegocio(almacen);
  assert.equal(leerCodigoReferidoNegocio(vencido, almacen), null);
});

test("el link usa /registro?ref=G-... y respeta el origen", () => {
  assert.equal(
    linkReferidoNegocio("g-abc123", "https://gaducontrol.vercel.app"),
    "https://gaducontrol.vercel.app/registro?ref=G-ABC123",
  );
  assert.equal(linkReferidoNegocio("G-ABC123"), "/registro?ref=G-ABC123");
});

test("SQL: código, tabla y RPC de atribución", () => {
  const sql = leer("supabase/sql/fase145-referidos-atribucion.sql");
  const migracion = leer(
    "supabase/migrations/20270141800000_referidos_atribucion.sql",
  );

  assert.equal(sql, migracion);
  assert.match(sql, /add column if not exists codigo_referido text/);
  assert.match(sql, /create table if not exists public\.negocios_referidos/);
  assert.match(sql, /unique references public\.negocios\(id\)/);
  assert.match(sql, /registrar_referido_negocio/);
  assert.match(sql, /mi_referido_resumen/);
  assert.match(sql, /auto_referido/);
  assert.match(sql, /ya_referido/);
  assert.doesNotMatch(sql, /(insert\s+into|update)\s+public\.pro_cupos/i);
  assert.doesNotMatch(sql, /(insert\s+into|update)\s+public\.suscripcion_pagos/i);
});

test("registro, onboarding y cuenta están conectados", () => {
  const registro = leer("src/components/auth/SolicitudAccesoForm.tsx");
  const onboarding = leer("src/lib/negocioNube.ts");
  const cuenta = leer("src/app/cuenta/page.tsx");

  assert.match(registro, /guardarCodigoReferidoNegocio/);
  assert.match(registro, /searchParams|URLSearchParams/);
  assert.match(onboarding, /registrarReferidoNegocio/);
  assert.match(onboarding, /codigoReferido/);
  assert.match(cuenta, /TarjetaReferidos/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  parsearOferta,
  parsearOfertasComprador,
} from "../src/lib/transferenciaOferta.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const OFERTA = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  negocio_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  negocio_nombre: "Boutique G6",
  comprador_email: "buyer@test.local",
  estado: "pendiente",
  plan_codigo: "pro",
  plan_nombre: "Pro",
  plan_vence_en: "2027-01-01T00:00:00Z",
  opciones: {
    catalogo: true,
    clientes: true,
    landing: true,
    consentimiento_clientes: true,
  },
  corte_en: "2026-12-13T00:00:00Z",
  expira_en: "2026-12-20T00:00:00Z",
};

test("parsea la oferta del comprador con nombre de negocio", () => {
  const ofertas = parsearOfertasComprador([OFERTA]);
  assert.equal(ofertas.length, 1);
  assert.equal(ofertas[0].negocioNombre, "Boutique G6");
  assert.equal(ofertas[0].opciones.consentimientoClientes, true);
  assert.equal(ofertas[0].compradorEmail, "buyer@test.local");
});

test("parsea historial con corte y estados", () => {
  const aceptada = parsearOferta({
    ...OFERTA,
    estado: "aceptada",
    corte_detalle: { productos: 2, clientes: 3, cash_closures: 1 },
    aceptado_en: "2026-12-14T00:00:00Z",
  });
  assert.ok(aceptada);
  assert.equal(aceptada.estado, "aceptada");
  assert.equal(aceptada.corteDetalle?.clientes, 3);
  assert.equal(aceptada.aceptadoEn, "2026-12-14T00:00:00Z");

  const cancelada = parsearOferta({
    ...OFERTA,
    estado: "cancelada",
    motivo_cancelacion: "me arrepentí",
  });
  assert.equal(cancelada?.motivoCancelacion, "me arrepentí");
});

test("la capa de comprador e historial no usa fallback", () => {
  const red = leer("src/lib/transferenciaOfertaNube.ts");
  assert.match(red, /transferencia_pendiente_comprador/);
  assert.match(red, /getAccesoActual\(\)\?\.negocioId/);
  assert.match(red, /from\("negocio_transferencias"\)/);
  assert.match(red, /\.eq\("negocio_id", negocioId\)/);
});

test("las vistas G6 muestran aceptación e historial", () => {
  const vendedor = leer("src/app/perfil/transferencia/page.tsx");
  const comprador = leer("src/app/perfil/transferencia/aceptar/page.tsx");

  assert.match(vendedor, /Historial de ofertas/);
  assert.match(vendedor, /corteDetalle/);
  assert.match(vendedor, /Aceptá la oferta acá/);
  assert.match(comprador, /consultarOfertasComprador/);
  assert.match(comprador, /aceptarOfertaTransferencia/);
  assert.match(comprador, /Aceptar y transferir/);
  assert.match(comprador, /corte contable/i);
});

test("la migración G6 y su espejo son idénticos", () => {
  const sql = leer(
    "supabase/migrations/20270141750000_transferencia_comprador_lectura.sql",
  );
  assert.match(sql, /transferencia_pendiente_comprador/);
  assert.match(sql, /comprador_email/);
  assert.match(sql, /negocio_nombre/);
  assert.doesNotMatch(sql, /update\s+public\.negocios/i);
  assert.equal(
    sql,
    leer("supabase/sql/fase140-transferencia-comprador.sql"),
  );
});

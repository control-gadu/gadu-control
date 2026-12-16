import { test } from "node:test";
import assert from "node:assert/strict";

import {
  normalizarWhatsappCobro,
  datosDeCobro,
  linkComprobante,
  mensajeComprobante,
} from "../src/lib/pagosInfo.ts";

test("sin contexto conserva el mensaje histórico de comprobante", () => {
  assert.equal(
    mensajeComprobante("Couture Boutique", "Emprendedor"),
    "¡Hola! Te envío el comprobante del pago de Couture Boutique (plan Emprendedor).",
  );
});

test("con contexto usa el mensaje unificado de la Fase 2", () => {
  const mensaje = mensajeComprobante("Couture Boutique", "Pro", {
    cuenta: "duena@test.local",
    cupo: 27,
    tramo: 2,
    monto: 20_000,
    alias: "paula.boutique",
    referencia: "GADU-COUTURE-BOUTIQUE-20261211",
    garantia: true,
  });

  assert.match(mensaje, /Comercio: Couture Boutique/);
  assert.match(mensaje, /Cupo: #27 · Tramo 2/);
  assert.match(mensaje, /Alias: paula\.boutique/);
  assert.match(mensaje, /Referencia: GADU-COUTURE-BOUTIQUE-20261211/);
});

test("el link de WhatsApp codifica el mensaje unificado", () => {
  const cobro = datosDeCobro({
    NEXT_PUBLIC_WHATSAPP_COBRO: "11 5555-0101",
  });
  const link = linkComprobante(cobro, "Couture Boutique", "Pro", {
    cuenta: "duena@test.local",
    cupo: 27,
    tramo: 2,
    referencia: "GADU-COUTURE-BOUTIQUE-20261211",
  });

  assert.ok(link);
  assert.match(link, /^https:\/\/wa\.me\/5491155550101\?text=/);
  const texto = decodeURIComponent(link.split("?text=")[1] ?? "");
  assert.match(texto, /Couture Boutique/);
  assert.match(texto, /#27/);
  assert.match(texto, /GADU-COUTURE-BOUTIQUE-20261211/);
});

test("normaliza el WhatsApp de cobro y descarta valores inválidos", () => {
  assert.equal(normalizarWhatsappCobro("11 5555-0101"), "5491155550101");
  assert.equal(
    normalizarWhatsappCobro("+54 9 351 555-4444"),
    "5493515554444",
  );
  assert.equal(normalizarWhatsappCobro(""), null);
  assert.equal(normalizarWhatsappCobro("123"), null);
  assert.equal(datosDeCobro({ NEXT_PUBLIC_WHATSAPP_COBRO: "abc" }).whatsapp, null);
});

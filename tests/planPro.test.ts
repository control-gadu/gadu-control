import { test } from "node:test";
import assert from "node:assert/strict";

import {
  BENEFICIOS_PREMIUM,
  BENEFICIOS_PRO,
  LIMITE_PRODUCTOS_FREEMIUM,
  PRECIOS_PLAN,
  bajadaUpgrade,
  limiteProductosDe,
  limiteProductosFallback,
  linkUpgradeWhatsApp,
  mensajeUpgradeWhatsApp,
  linkActivacionSuperadmin,
  puedeAgregarProducto,
  textoUsoProductos,
  tituloUpgrade,
} from "../src/lib/planPro.ts";

/**
 * Contrato de los topes y del upgrade Freemium -> Pro/Premium.
 */

test("el Freemium tiene 30 productos y los planes pagos sus topes", () => {
  assert.equal(LIMITE_PRODUCTOS_FREEMIUM, 30);
  assert.equal(limiteProductosDe(null), 30);
  assert.equal(limiteProductosDe({ limiteProductos: 100 }), 100);
  assert.equal(limiteProductosDe({ limiteProductos: 1000 }), 1000);
  assert.equal(limiteProductosDe({ limiteProductos: -5 }), 30);
});

test("el fallback de suscripción es conservador mientras no resolvió la suscripción", () => {
  assert.equal(limiteProductosFallback("premium", false), 1_000);
  assert.equal(limiteProductosFallback("freemium", true, true), 100);
  assert.equal(limiteProductosFallback("pro", true, true), 100);
  // Pro pago/trial sin suscripción resuelta no debe habilitar el producto 101.
  assert.equal(limiteProductosFallback("pro", true), 100);
  assert.equal(limiteProductosFallback("pro", true, false), 100);
  assert.equal(limiteProductosFallback("freemium", false), 30);
  assert.equal(limiteProductosFallback(null, false), 30);
});

test("puedeAgregarProducto respeta cada tope", () => {
  assert.equal(puedeAgregarProducto(30, 0), true);
  assert.equal(puedeAgregarProducto(30, 29), true);
  assert.equal(puedeAgregarProducto(30, 30), false);
  assert.equal(puedeAgregarProducto(100, 99), true);
  assert.equal(puedeAgregarProducto(100, 100), false);
  assert.equal(puedeAgregarProducto(1000, 999), true);
  assert.equal(puedeAgregarProducto(1000, 1000), false);
  assert.equal(puedeAgregarProducto(300, 299), true);
  assert.equal(puedeAgregarProducto(300, 300), false);
});

test("el indicador muestra el tope o el nombre del plan pago", () => {
  assert.equal(textoUsoProductos(30, 12), "12 / 30 productos usados");
  assert.equal(textoUsoProductos(30, 12, "Freemium"), "12 / 30 productos usados");
  assert.equal(textoUsoProductos(100, 12, "Pro"), "12 productos · Pro");
  assert.equal(textoUsoProductos(1000, 1, "Premium"), "1 producto · Premium");
});

test("los precios y beneficios de Pro/Premium están definidos", () => {
  assert.equal(PRECIOS_PLAN.pro, 35_000);
  assert.equal(PRECIOS_PLAN.premium, 70_000);
  assert.equal(BENEFICIOS_PRO.length, 3);
  assert.equal(BENEFICIOS_PREMIUM.length, 3);
  assert.match(BENEFICIOS_PRO[0]?.titulo ?? "", /300 productos/);
  for (const motivo of ["productos", "landing", "revendedoras", "general"] as const) {
    assert.ok(tituloUpgrade(motivo).length > 0);
    assert.ok(bajadaUpgrade(motivo).length > 0);
  }
});

test("el mensaje de WhatsApp pide el plan correcto e incluye el comercio", () => {
  const pro = mensajeUpgradeWhatsApp("pro", "Boutique Sol");
  assert.match(pro, /^Hola Franco, quiero activar el Plan Pro de GADU Control/);
  assert.match(pro, /publicar mi Landing Page con QR/);
  assert.match(pro, /Mi comercio es Boutique Sol\.$/);

  const premium = mensajeUpgradeWhatsApp("premium");
  assert.match(premium, /^Hola Franco, quiero activar el Plan Premium/);
  assert.equal(premium.includes("Mi comercio es"), false);
});

test("el mensaje agrega alias y link de activación cuando existen", () => {
  const mensaje = mensajeUpgradeWhatsApp("pro", "Boutique Sol", {
    alias: "paula.boutique",
    linkSuperadmin: "/superadmin/negocios/n-1?plan=pro&origen=activacion",
  });
  assert.match(mensaje, /Transferí el pago al alias paula\.boutique\./);
  assert.match(mensaje, /Link de activación: \/superadmin\/negocios\/n-1/);
  assert.match(mensaje, /Mi comercio es Boutique Sol\./);

  const link = linkActivacionSuperadmin("n-1", "premium");
  assert.equal(
    link,
    "/superadmin/negocios/n-1?plan=premium&origen=activacion",
  );
  assert.equal(
    linkActivacionSuperadmin("n-1", "pro", "https://gadu.test"),
    "https://gadu.test/superadmin/negocios/n-1?plan=pro&origen=activacion",
  );
  assert.equal(linkActivacionSuperadmin(null, "pro"), null);
});

test("el link usa el WhatsApp comercial configurado y no abre sin destinatario", () => {
  const sinNumero = linkUpgradeWhatsApp("pro", "Boutique Sol", {});
  assert.equal(sinNumero, null);

  const conNumero = linkUpgradeWhatsApp("premium", "Boutique Sol", {
    NEXT_PUBLIC_WHATSAPP_COBRO: "+54 9 351 555-4444",
  });
  assert.ok(conNumero);
  assert.match(conNumero, /^https:\/\/wa\.me\/5493515554444\?text=/);
  assert.match(decodeURIComponent(conNumero), /Plan Premium/);

  const local = linkUpgradeWhatsApp("pro", "Boutique Sol", {
    NEXT_PUBLIC_WHATSAPP_COBRO: "351 555-4444",
  });
  assert.ok(local);
  assert.match(local, /^https:\/\/wa\.me\/5493515554444\?text=/);
});

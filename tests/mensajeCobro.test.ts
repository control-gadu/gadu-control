import { test } from "node:test";
import assert from "node:assert/strict";

import {
  linkCobroPro,
  linkSolicitud,
  mensajeCobro,
  mensajeSolicitudCancelacion,
  mensajeSolicitudGarantia,
} from "../src/lib/mensajeCobro.ts";

/**
 * Mensaje único de WhatsApp: incluye lo necesario para conciliar el pago y
 * omite los campos vacíos.
 */

test("el mensaje completo incluye comercio, cuenta, cupo, monto, alias y referencia", () => {
  const mensaje = mensajeCobro({
    comercio: "Boutique Sol",
    slug: "boutique-sol",
    cuenta: "ana@test.local",
    plan: "Pro",
    cupo: 27,
    tramo: 2,
    monto: 20000,
    alias: "gadu.pagos",
    cbu: "0000003100010000000001",
    vence: "10/01/2027",
    referencia: "CUPO-27-BOUTIQUE-SOL",
    garantia: true,
    sinPermanencia: true,
  });

  assert.match(mensaje, /Plan Pro/);
  assert.match(mensaje, /Comercio: Boutique Sol \(boutique-sol\)/);
  assert.match(mensaje, /Cuenta: ana@test\.local/);
  assert.match(mensaje, /Cupo: #27 · Tramo 2/);
  assert.match(mensaje, /Monto: .*20\.000/);
  assert.match(mensaje, /Alias: gadu\.pagos/);
  assert.match(mensaje, /CBU\/CVU: 0000003100010000000001/);
  assert.match(mensaje, /Vence: 10\/01\/2027/);
  assert.match(mensaje, /Referencia: CUPO-27-BOUTIQUE-SOL/);
  assert.match(mensaje, /Garantía: 20 días/);
  assert.match(mensaje, /Sin permanencia/);
  assert.doesNotMatch(mensaje, /null|undefined/);
});

test("sin datos opcionales no inventa líneas ni valores", () => {
  const minimo = mensajeCobro({});
  assert.equal(minimo.split("\n").length, 1);
  assert.match(minimo, /Plan Pro/);
  assert.doesNotMatch(minimo, /null|undefined/);

  const soloComercio = mensajeCobro({ comercio: "Solo" });
  assert.match(soloComercio, /Comercio: Solo/);
  assert.doesNotMatch(soloComercio, /Cuenta:|Alias:|Cupo:|Monto:/);
});

test("link con destinatario y sin destinatario", () => {
  const conNumero = linkCobroPro("5491155550101", {
    comercio: "Boutique Sol",
  });
  assert.ok(conNumero);
  assert.match(conNumero, /^https:\/\/wa\.me\/5491155550101\?text=/);

  const sinNumero = linkCobroPro(null, { comercio: "Boutique Sol" });
  assert.equal(sinNumero, null);
});

test("el pedido de cancelación explica el acceso hasta el fin del período", () => {
  const mensaje = mensajeSolicitudCancelacion({
    comercio: "Boutique Sol",
    cupo: 5,
    accesoHasta: "10/01/2027",
  });
  assert.match(mensaje, /cancelar mi Plan Pro/i);
  assert.match(mensaje, /Boutique Sol \(cupo #5\)/);
  assert.match(mensaje, /hasta el 10\/01\/2027/);
  assert.match(mensaje, /no se renueva automáticamente/);
  const link = linkSolicitud("5491155550101", mensaje);
  assert.ok(link);
  assert.match(link, /^https:\/\/wa\.me\/5491155550101\?text=/);
  assert.equal(linkSolicitud(null, mensaje), null);
});

test("el pedido de garantía incluye activación y primer pago", () => {
  const mensaje = mensajeSolicitudGarantia({
    comercio: "Boutique Sol",
    cupo: 5,
    activadoEn: "11/12/2026",
    monto: 15000,
  });
  assert.match(mensaje, /garantía de 20 días/i);
  assert.match(mensaje, /Boutique Sol \(cupo #5\)/);
  assert.match(mensaje, /Activación: 11\/12\/2026/);
  assert.match(mensaje, /Primer pago: .*15\.000/);
  assert.match(mensaje, /devolución del primer mes/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  mensajeCompraProducto,
  urlCargaVenta,
  urlVenta,
} from "../src/lib/catalogo.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REF = "11111111-1111-4111-8111-111111111111";

/**
 * B3 — link directo de WhatsApp a /ventas/nueva.
 */

test("un producto genera producto_id", () => {
  const url = urlVenta({ productoId: A });
  assert.equal(url, `/ventas/nueva?producto_id=${A}`);
  assert.doesNotMatch(url, /vender=1/);
});

test("un producto con cantidad agrega cantidad", () => {
  const url = urlVenta({
    items: [{ productoId: A, cantidad: 2 }],
  });
  assert.match(url, /producto_id=aaaaaaaa/);
  assert.match(url, /cantidad=2/);
});

test("varios productos usan items=id:qty", () => {
  const url = urlVenta({
    items: [
      { productoId: A, cantidad: 2 },
      { productoId: B, cantidad: 1 },
    ],
  });
  const decodificada = decodeURIComponent(url);
  assert.match(decodificada, /items=/);
  assert.match(decodificada, new RegExp(`${A}:2`));
  assert.match(decodificada, new RegExp(`${B}:1`));
});

test("3 productos generan items= con el lote completo y conservan ref", () => {
  const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const url = urlVenta({
    items: [
      { productoId: A, cantidad: 1 },
      { productoId: B, cantidad: 2 },
      { productoId: C, cantidad: 3 },
    ],
    referido: REF,
  });
  const params = new URLSearchParams(url.split("?")[1] ?? "");
  assert.equal(params.get("items"), `${A}:1,${B}:2,${C}:3`);
  assert.equal(params.get("ref"), REF);
  assert.equal(params.get("producto_id"), null);
  assert.doesNotMatch(url, /vender=1/);
});

test("conserva ref y agrega el plan acordado", () => {
  const url = urlVenta({
    productoId: A,
    referido: REF,
    cuotas: 9,
    monto: 15000.4,
  });
  assert.match(url, /ref=/);
  assert.match(url, /cuotas=9/);
  assert.match(url, /monto=15000/);
  assert.doesNotMatch(url, /vender=1/);
});

test("descarta ids, cantidades y planes inválidos", () => {
  const url = urlVenta({
    items: [
      { productoId: "no-uuid", cantidad: 2 },
      { productoId: B, cantidad: 0 },
      { productoId: A, cantidad: 1 },
    ],
    cuotas: 0,
    monto: -5,
  });
  assert.equal(url, `/ventas/nueva?producto_id=${A}`);
  assert.doesNotMatch(url, /cuotas|monto/);
});

test("el mensaje de compra agrega la segunda línea de venta", () => {
  const mensaje = mensajeCompraProducto(
    "Aritos",
    "ACC-001",
    1000,
    "/catalogo/x/aritos",
    REF,
    null,
    null,
    "6 x $ 200",
    null,
    `/ventas/nueva?producto_id=${A}&ref=${REF}`,
  );
  // Validar que el mensaje NO contiene la ruta /ventas/nueva expuesta al cliente
  assert.doesNotMatch(mensaje, /\/ventas\/nueva/);
  assert.match(mensaje, /Contado/);
  // La consulta va limpia: sin link del catálogo.
  assert.doesNotMatch(mensaje, /Link:/);
});

test("urlCargaVenta con UN ítem usa la ficha pública con vender=1 (no /ventas/nueva)", () => {
  const url = urlCargaVenta({
    negocioSlug: "demo",
    items: [{ productoId: A, productoSlug: "aritos-dorados", cantidad: 2 }],
    referido: REF,
  });
  assert.ok(url);
  assert.match(url, /^\/catalogo\/demo\/aritos-dorados\?/);
  assert.match(url, /vender=1/);
  assert.match(url, new RegExp(`ref=${REF}`));
  assert.match(url, /cantidad=2/);
  assert.doesNotMatch(url, /\/ventas\/nueva/);
  assert.doesNotMatch(url, /producto_id=/);
});

test("urlCargaVenta sin slug de producto usa el id en la ficha pública", () => {
  const url = urlCargaVenta({
    negocioSlug: "demo",
    items: [{ productoId: A, cantidad: 1 }],
  });
  assert.equal(url, `/catalogo/demo/${A}?vender=1`);
});

test("urlCargaVenta con varios ítems abre primero el catálogo con vender=1 y conserva todos", () => {
  const url = urlCargaVenta({
    negocioSlug: "demo",
    items: [
      { productoId: A, productoSlug: "a", cantidad: 2 },
      { productoId: B, productoSlug: "b", cantidad: 1 },
    ],
    referido: REF,
  });
  assert.ok(url);
  assert.match(url, /^\/catalogo\/demo\?/);
  const params = new URLSearchParams(url.split("?")[1] ?? "");
  assert.equal(params.get("items"), `${A}:2,${B}:1`);
  assert.equal(params.get("ref"), REF);
  assert.equal(params.get("vender"), "1");
  assert.equal(params.get("producto_id"), null);
  assert.doesNotMatch(url, /\/ventas\/nueva/);
});

test("urlCargaVenta multi conserva plan, promo y ref en la URL del catálogo", () => {
  const url = urlCargaVenta({
    negocioSlug: "demo",
    items: [
      { productoId: A, productoSlug: "a", cantidad: 2 },
      { productoId: B, productoSlug: "b", cantidad: 1 },
    ],
    referido: REF,
    promo: true,
    promoCuotas: 6,
    promoMonto: 9999.5,
    cuotas: 9,
    monto: 15000.4,
  });

  assert.ok(url);
  assert.match(url, /^\/catalogo\/demo\?/);
  const params = new URLSearchParams(url.split("?")[1] ?? "");
  assert.equal(params.get("items"), `${A}:2,${B}:1`);
  assert.equal(params.get("vender"), "1");
  assert.equal(params.get("ref"), REF);
  assert.equal(params.get("promo"), "1");
  assert.equal(params.get("promo_cuotas"), "6");
  assert.equal(params.get("promo_monto"), "9999.5");
  assert.equal(params.get("cuotas"), "9");
  assert.equal(params.get("monto"), "15000");
  assert.equal(params.get("producto_id"), null);
  assert.doesNotMatch(url, /\/ventas\/nueva/);
});

test("urlCargaVenta multi descarta ítems inválidos antes de armar la URL del catálogo", () => {
  const url = urlCargaVenta({
    negocioSlug: "demo",
    items: [
      { productoId: "no-uuid", cantidad: 2 },
      { productoId: A, cantidad: 2 },
      { productoId: B, cantidad: 1 },
    ],
  });

  assert.ok(url);
  assert.match(url, /^\/catalogo\/demo\?/);
  const params = new URLSearchParams(url.split("?")[1] ?? "");
  assert.equal(params.get("items"), `${A}:2,${B}:1`);
  assert.equal(params.get("vender"), "1");
  assert.doesNotMatch(url, /no-uuid/);
});

test("urlCargaVenta con un ítem y plan acordado usa la ficha y conserva el plan en el link", () => {
  const url = urlCargaVenta({
    negocioSlug: "demo",
    items: [{ productoId: A, productoSlug: "a", cantidad: 1 }],
    cuotas: 9,
    monto: 15000,
  });
  assert.ok(url);
  assert.match(url, /^\/catalogo\/demo\/a\?/);
  assert.match(url, /vender=1/);
  assert.doesNotMatch(url, /\/ventas\/nueva/);
  const params = new URLSearchParams(url.split("?")[1] ?? "");
  assert.equal(params.get("cuotas"), "9");
  assert.equal(params.get("monto"), "15000");
});

test("urlCargaVenta sin ítems válidos devuelve null (no arma link)", () => {
  assert.equal(
    urlCargaVenta({ negocioSlug: "demo", items: [] }),
    null,
  );
  assert.equal(
    urlCargaVenta({
      negocioSlug: "demo",
      items: [{ productoId: A, cantidad: 0 }],
    }),
    null,
  );
});

test("el banner de una ficha con vender=1 entra por revisión previa (items=) y no por producto_id", () => {
  const banner = readFileSync(
    new URL("../src/components/catalogo/banner-intencion-venta.tsx", import.meta.url),
    "utf8",
  );
  assert.match(banner, /items=\$\{encodeURIComponent\(/);
  assert.match(banner, /cantidadEfectiva/);
  assert.match(banner, /cuotas=\$\{planCuotas\}/);
  assert.doesNotMatch(banner, /producto_id=/);
});

test("el link de venta no lleva datos del comprador (sin PII en la URL)", () => {
  const url = urlCargaVenta({
    negocioSlug: "demo",
    items: [
      { productoId: A, productoSlug: "aritos", cantidad: 2 },
      { productoId: B, productoSlug: "collar", cantidad: 1 },
    ],
    referido: REF,
  });
  assert.ok(url);
  assert.doesNotMatch(url, /nombre|apellido|whatsapp|tel[eé]fono|cliente=|comprador/i);
});

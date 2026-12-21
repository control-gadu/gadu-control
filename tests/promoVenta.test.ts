import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { urlVenta } from "../src/lib/catalogo.ts";

const venta = readFileSync(
  new URL("../src/app/ventas/nueva/page.tsx", import.meta.url),
  "utf8",
);
const acciones = readFileSync(
  new URL("../src/components/catalogo/acciones-producto.tsx", import.meta.url),
  "utf8",
);
const carrito = readFileSync(
  new URL("../src/components/catalogo/carrito-consulta.tsx", import.meta.url),
  "utf8",
);
const banner = readFileSync(
  new URL("../src/components/catalogo/banner-intencion-venta.tsx", import.meta.url),
  "utf8",
);

const ID = "11111111-1111-4111-8111-111111111111";

test("el link de venta preserva la marca de oferta relámpago", () => {
  const conPromo = new URL(
    `http://localhost${urlVenta({ productoId: ID, promo: true })}`,
  );
  assert.equal(conPromo.searchParams.get("producto_id"), ID);
  assert.equal(conPromo.searchParams.get("promo"), "1");
  assert.equal(
    new URL(`http://localhost${urlVenta({ productoId: ID })}`).searchParams.get(
      "promo",
    ),
    null,
  );
});

test("el link conserva cuotas y monto por cuota de la oferta", () => {
  const conPlan = new URL(
    `http://localhost${urlVenta({
      productoId: ID,
      promo: true,
      promoCuotas: 3,
      promoMonto: 28333.33,
    })}`,
  );
  assert.equal(conPlan.searchParams.get("promo_cuotas"), "3");
  assert.equal(conPlan.searchParams.get("promo_monto"), "28333.33");
});

test("Nueva venta detecta la promo y permite alternar el precio", () => {
  assert.match(venta, /consultarPromosActivas/);
  assert.match(venta, /calcularDescuentoPromo/);
  assert.match(venta, /precioPromo/);
  assert.match(venta, /alternarPrecioPromo/);
  assert.match(venta, /precioUnitario/);
});

test("WhatsApp usa la ficha pública y la consulta conserva la promo", () => {
  // El mensaje usa la ficha pública con `vender=1`; la promo vigente se
  // resuelve al abrir Nueva venta, no se escribe como ruta interna.
  assert.match(acciones, /vender=1/);
  assert.match(acciones, /mensajeCompraProducto\(/);
  assert.match(carrito, /promo: items\.some/);
});

test("la atribución de venta usa el UUID y no el nombre visible", () => {
  assert.match(acciones, /esRefVendedor\(referido\)/);
  assert.match(banner, /esRefVendedor\(referido\)/);
  assert.match(banner, /items=/);
  assert.doesNotMatch(banner, /producto_id=/);
  assert.doesNotMatch(acciones, /urlVenta\(/);
});

test("la compra por WhatsApp pide confirmación antes de abrir", () => {
  // Barrera anti-toque accidental: el CTA no navega directo, primero confirma.
  assert.match(acciones, /import \{ ConfirmDialog \}/);
  assert.match(acciones, /¿Querés comprar este producto\?/);
  assert.match(acciones, /Sí, abrir WhatsApp/);
  assert.match(acciones, /No, volver al catálogo/);
  assert.match(acciones, /evento\.preventDefault\(\)/);
  // Los clics con modificadores (abrir en otra pestaña) siguen pasando de largo.
  assert.match(acciones, /evento\.metaKey/);
  assert.match(acciones, /evento\.button !== 0/);
});

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEMO_CAJA,
  DEMO_NEGOCIO,
  DEMO_PRODUCTOS,
  DEMO_VENTAS,
} from "../src/lib/demoData.ts";

/**
 * El sandbox de demo debe ser autocontenido y de solo lectura:
 * 20 fotos locales, 5 categorías, ventas y caja de ejemplo sin Supabase.
 */

test("la demo tiene 20 productos con fotos, SKU y 5 categorías", () => {
  assert.equal(DEMO_PRODUCTOS.length, 20);
  assert.equal(new Set(DEMO_PRODUCTOS.map((p) => p.codigo)).size, 20);
  assert.equal(new Set(DEMO_PRODUCTOS.map((p) => p.categoria)).size, 5);
  for (const producto of DEMO_PRODUCTOS) {
    assert.match(
      producto.imagen,
      /^(https:\/\/images\.unsplash\.com\/photo-[^?]+\?auto=format&fit=crop&w=800&h=1000&q=80|\/catalogo\/[a-z]+-\d\.jpg)$/,
    );
    assert.ok(producto.precio > 0);
    assert.ok(producto.stock > 0);
  }
});

test("la demo incluye ventas y caja coherentes", () => {
  assert.ok(DEMO_VENTAS.length >= 4);
  assert.ok(DEMO_CAJA.ventasDelDia > 0);
  assert.equal(
    DEMO_CAJA.efectivo + DEMO_CAJA.transferencias,
    DEMO_CAJA.ventasDelDia,
  );
  assert.ok(DEMO_CAJA.saldo > 0);
});

test("el negocio de ejemplo usa nombre y slug neutrales", () => {
  assert.doesNotMatch(DEMO_NEGOCIO.nombre_negocio, /boutique/i);
  assert.doesNotMatch(DEMO_NEGOCIO.slug, /boutique/i);
  assert.equal(DEMO_NEGOCIO.nombre_negocio, "Couture Estudio");
  assert.equal(DEMO_NEGOCIO.slug, "couture-estudio");
});

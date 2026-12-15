import { test } from "node:test";
import assert from "node:assert/strict";

import {
  esEnlaceProductoVendedora,
  mensajeCompraProducto,
  urlCatalogo,
  urlProducto,
  urlProductoModo,
} from "../src/lib/catalogo.ts";

const REF = "11111111-1111-4111-8111-111111111111";

test("urlCatalogo conserva el ref del link de origen", () => {
  assert.equal(
    urlCatalogo("paula-m-control", "Ana Pérez"),
    "/catalogo/paula-m-control?ref=Ana%20P%C3%A9rez",
  );
  assert.equal(urlCatalogo("paula-m-control"), "/catalogo/paula-m-control");
  assert.equal(urlCatalogo("paula-m-control", "   "), "/catalogo/paula-m-control");
});

test("urlProductoModo cliente conserva ref y no agrega vender=1", () => {
  const url = urlProductoModo("paula-m-control", "aritos", REF, "cliente");

  assert.equal(
    url,
    `/catalogo/paula-m-control/aritos?ref=${encodeURIComponent(REF)}`,
  );
  assert.equal(url, urlProducto("paula-m-control", "aritos", REF));
  assert.doesNotMatch(url, /vender=1/);
});

test("urlProductoModo vendedora agrega vender=1 junto al ref", () => {
  const url = urlProductoModo("paula-m-control", "aritos", REF, "vendedora");

  assert.equal(
    url,
    `/catalogo/paula-m-control/aritos?ref=${encodeURIComponent(REF)}&vender=1`,
  );
  assert.equal(urlProductoModo("paula-m-control", "aritos", null, "vendedora"),
    "/catalogo/paula-m-control/aritos?vender=1");
});

test("el mensaje de compra reconoce el modo vendedora y no la limpia", () => {
  const url = urlProductoModo("paula-m-control", "aritos", REF, "vendedora");
  const mensaje = mensajeCompraProducto("Aritos", "ACC-001", 1000, url);

  assert.match(mensaje, /Para cargar la venta:/);
  assert.match(mensaje, /vender=1/);
  assert.equal(esEnlaceProductoVendedora(url), true);
  assert.equal(esEnlaceProductoVendedora(urlProductoModo("paula-m-control", "aritos", REF, "cliente")), false);
});

test("el mensaje de compra cliente sigue sin link de carga", () => {
  const mensaje = mensajeCompraProducto(
    "Aritos",
    "ACC-001",
    1000,
    urlProductoModo("paula-m-control", "aritos", REF, "cliente"),
  );

  assert.doesNotMatch(mensaje, /Para cargar la venta:/);
  assert.doesNotMatch(mensaje, /vender=1/);
});

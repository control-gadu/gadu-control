import { test } from "node:test";
import assert from "node:assert/strict";

import {
  mensajeCompraProducto,
  urlCombo,
  urlCompartirProducto,
  urlProducto,
  urlProductoModo,
} from "../src/lib/catalogo.ts";

/**
 * P5c — enlace limpio para copiar/compartir.
 *
 * Regla: compartir/copiar nunca lleva `vender=1`; el mensaje de compra sí lo
 * lleva (es el que abre la dueña para cargar la venta).
 */

const REF = "11111111-1111-4111-8111-111111111111";

test("la URL de compartir no agrega vender=1", () => {
  const url = urlCompartirProducto("paula-m-control", "aritos", REF);

  assert.doesNotMatch(url, /vender=1/);
  assert.match(url, /^\/catalogo\/paula-m-control\/aritos\?ref=/);
  assert.match(url, new RegExp(encodeURIComponent(REF)));
});

test("la URL de compartir conserva ref y escapa el slug", () => {
  const url = urlCompartirProducto("paula-m-control", "zapatillas nike", null);
  assert.match(url, /zapatillas%20nike/);
  assert.doesNotMatch(url, /\?ref=/);
});

test("la URL de compartir coincide con la canónica de la ficha", () => {
  assert.equal(
    urlCompartirProducto("paula-m-control", "aritos", REF),
    urlProducto("paula-m-control", "aritos", REF),
  );
  assert.equal(
    urlCompartirProducto("paula-m-control", "aritos", null),
    "/catalogo/paula-m-control/aritos",
  );
});

test("el mensaje de compra incluye la ficha pública para cargar la venta", () => {
  const url = urlProductoModo(
    "paula-m-control",
    "aritos",
    REF,
    "vendedora",
  );
  const mensaje = mensajeCompraProducto(
    "Aritos",
    "ACC-001",
    1000,
    url,
  );

  // La ficha pública con `vender=1` es la que reabre el banner de venta.
  assert.match(mensaje, /vender=1/);
  assert.match(mensaje, /Para cargar la venta:/);
  // Nunca se expone la ruta interna.
  assert.doesNotMatch(mensaje, /\/ventas\/nueva/);
  assert.match(mensaje, /Aritos/);
});

test("la URL de combo es limpia y conserva ref", () => {
  assert.equal(
    urlCombo("paula-m-control", "combo-verano"),
    "/catalogo/paula-m-control?combo=combo-verano",
  );
  const conRef = urlCombo("paula-m-control", "combo-verano", REF);
  assert.match(conRef, /combo=combo-verano/);
  assert.match(conRef, /ref=/);
  assert.doesNotMatch(conRef, /vender=1/);
  // Sin combo, cae al catálogo (con ref si hay).
  assert.equal(urlCombo("paula-m-control", null), "/catalogo/paula-m-control");
});

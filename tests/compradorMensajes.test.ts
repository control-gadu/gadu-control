import assert from "node:assert/strict";
import test from "node:test";

import { mensajeConsultaCatalogo } from "../src/components/catalogo/carrito.ts";
import { mensajeCompraProducto } from "../src/lib/catalogo.ts";
import {
  bloqueDatosComprador,
  parsearDatosComprador,
} from "../src/lib/comprador.ts";

const COMPRADOR = {
  nombre: "Ana",
  apellido: "Pérez",
  whatsapp: "11 5555-0101",
};

test("el mensaje de compra de la ficha incluye los datos del comprador", () => {
  const mensaje = mensajeCompraProducto(
    "Aritos",
    "ACC-001",
    1000,
    "/catalogo/demo/aritos?vender=1",
    "11111111-1111-4111-8111-111111111111",
    null,
    null,
    null,
    null,
    null,
    "ARS",
    COMPRADOR,
  );

  assert.match(mensaje, /Datos del comprador:/);
  assert.match(mensaje, /Nombre: Ana/);
  assert.match(mensaje, /Apellido: Pérez/);
  assert.match(mensaje, /WhatsApp: 11 5555-0101/);
});

test("la consulta del carrito incluye los datos del comprador", () => {
  const mensaje = mensajeConsultaCatalogo({
    items: [],
    consulta: "¿Hacen envío?",
    negocio: { nombre_negocio: "Demo", slug: "demo" },
    comprador: COMPRADOR,
  });

  assert.match(mensaje, /Datos del comprador:/);
  assert.match(mensaje, /Nombre: Ana/);
  assert.match(mensaje, /Apellido: Pérez/);
  assert.match(mensaje, /WhatsApp: 11 5555-0101/);
});

test("sin datos del comprador no se agrega el bloque", () => {
  const mensaje = mensajeConsultaCatalogo({
    items: [],
    consulta: "Hola",
    negocio: { nombre_negocio: "Demo", slug: "demo" },
  });

  assert.doesNotMatch(mensaje, /Datos del comprador:/);
});

test("los datos del mensaje se pueden volver a extraer", () => {
  const bloque = bloqueDatosComprador(COMPRADOR);
  const mensaje = [
    "¡Hola! Quiero hacer una consulta sobre estos productos del catálogo:",
    "",
    "• 2 × Aritos — $ 20.000",
    "",
    "Precio: $ 20.000",
    "",
    bloque,
    "",
    "Para cargar la venta: https://app/catalogo/demo/aritos?vender=1",
  ].join("\n");

  assert.deepEqual(parsearDatosComprador(mensaje), COMPRADOR);
});

test("el parser tolera un mensaje con viñetas y sin bloque", () => {
  assert.deepEqual(
    parsearDatosComprador(
      "- Nombre: Ana\n- Apellido: Pérez\n- WhatsApp: +54 9 11 5555-0101",
    ),
    {
      nombre: "Ana",
      apellido: "Pérez",
      whatsapp: "+54 9 11 5555-0101",
    },
  );
  assert.deepEqual(parsearDatosComprador("Hola, quisiera comprar"), {
    nombre: "",
    apellido: "",
    whatsapp: "",
  });
});

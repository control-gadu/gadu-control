import { test } from "node:test";
import assert from "node:assert/strict";

import {
  emparejarProductosDetectados,
  parsearMensajeVentaWhatsApp,
  parsearProductosWhatsApp,
} from "../src/lib/ventaWhatsApp.ts";

/**
 * Extractor de mensajes de WhatsApp pegados: líneas de productos/cantidades
 * (con o sin etiquetas) + datos del comprador (parser de comprador.ts).
 */

test("extrae 3 productos del mensaje generado por el catálogo", () => {
  const mensaje = [
    "¡Hola! Quiero hacer una consulta sobre estos productos del catálogo:",
    "",
    "• 2 × Aritos — $ 20.000",
    "• 1 × Collar dorado — $ 15.000",
    "• 3 × Remera negra talle M — $ 30.000",
    "",
    "Modalidad: Contado",
    "Total (contado): $ 65.000",
  ].join("\n");

  assert.deepEqual(parsearProductosWhatsApp(mensaje), [
    { nombre: "Aritos", cantidad: 2 },
    { nombre: "Collar dorado", cantidad: 1 },
    { nombre: "Remera negra talle M", cantidad: 3 },
  ]);
});

test("tolera un pegado real de móvil: CRLF, negritas, emojis y viñetas", () => {
  const mensaje = [
    "Hola! Quiero estos 👇",
    "",
    "*2 × Aritos de plata* — $ 20.000",
    "👉 1 × Collar dorado — $ 15.000",
    "• 3 Remeras negras",
    "",
    "Gracias!!",
  ].join("\r\n");

  assert.deepEqual(parsearProductosWhatsApp(mensaje), [
    { nombre: "Aritos de plata", cantidad: 2 },
    { nombre: "Collar dorado", cantidad: 1 },
    { nombre: "Remeras negras", cantidad: 3 },
  ]);
});

test("reconoce cantidad al final y 'unidades de'", () => {
  const mensaje = [
    "Aritos x2",
    "Collar dorado x 1 unid.",
    "2 unidades de Pulsera tejida",
    "3 unid Aros plateados",
  ].join("\n");

  assert.deepEqual(parsearProductosWhatsApp(mensaje), [
    { nombre: "Aritos", cantidad: 2 },
    { nombre: "Collar dorado", cantidad: 1 },
    { nombre: "Pulsera tejida", cantidad: 2 },
    { nombre: "Aros plateados", cantidad: 3 },
  ]);
});

test("no confunde los datos del comprador ni las líneas de totales con productos", () => {
  const mensaje = [
    "Datos del comprador:",
    "Nombre: Ana",
    "Apellido: Pérez",
    "WhatsApp: 11 5555-0101",
    "Total: $ 20.000",
    "Subtotal: $ 20.000",
    "Modalidad: Contado",
    "Mi consulta: ¿Hacen envío?",
    "Para cargar la venta: https://gadu.test/ventas/nueva?items=abc:1",
    "• 2 × Aritos — $ 20.000",
  ].join("\n");

  assert.deepEqual(parsearProductosWhatsApp(mensaje), [
    { nombre: "Aritos", cantidad: 2 },
  ]);
});

test("une repetidos por nombre normalizado y respeta los topes", () => {
  const repetidos = ["Aritos", "aritos", "ARITOS"].map((n) => `1 × ${n}`).join("\n");
  assert.deepEqual(parsearProductosWhatsApp(repetidos), [
    { nombre: "Aritos", cantidad: 3 },
  ]);

  assert.deepEqual(parsearProductosWhatsApp("150 × Aritos"), [
    { nombre: "Aritos", cantidad: 99 },
  ]);

  const muchos = Array.from({ length: 25 }, (_, i) => `1 × Producto ${i + 1}`).join("\n");
  assert.equal(parsearProductosWhatsApp(muchos).length, 20);
});

test("limpia comillas, precio final y el detalle de cuotas", () => {
  assert.deepEqual(
    parsearProductosWhatsApp('"2 × Blusa — $ 10.000 (3 x $ 5.000)"'),
    [{ nombre: "Blusa", cantidad: 2 }],
  );
  assert.deepEqual(parsearProductosWhatsApp("1 × Blusa $ 10.000"), [
    { nombre: "Blusa", cantidad: 1 },
  ]);
});

test("mensaje completo: datos del comprador + 3 productos con variantes", () => {
  const mensaje = [
    "Hola! quiero:",
    "1 × Remera roja talle S",
    "2 × Remera azul talle M",
    "1 × Aritos dorados",
    "",
    "Datos del comprador:",
    "Nombre: Ana",
    "Apellido: Pérez",
    "WhatsApp: 11 5555-0101",
  ].join("\n");

  const resultado = parsearMensajeVentaWhatsApp(mensaje);
  assert.deepEqual(resultado.comprador, {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
  assert.deepEqual(resultado.productos, [
    { nombre: "Remera roja talle S", cantidad: 1 },
    { nombre: "Remera azul talle M", cantidad: 2 },
    { nombre: "Aritos dorados", cantidad: 1 },
  ]);
});

test("mensaje sin datos del comprador no rompe (devuelve vacío) y viceversa", () => {
  assert.deepEqual(parsearMensajeVentaWhatsApp("Hola, quisiera comprar"), {
    comprador: { nombre: "", apellido: "", whatsapp: "" },
    productos: [],
  });
  assert.deepEqual(parsearMensajeVentaWhatsApp(null), {
    comprador: { nombre: "", apellido: "", whatsapp: "" },
    productos: [],
  });
});

test("empareja detectados con el catálogo: exacto, con acentos y parcial único", () => {
  const catalogo = [
    { id: "p1", nombre: "Aritos de plata" },
    { id: "p2", nombre: "Collar dorado" },
    { id: "p3", nombre: "Remera negra" },
  ];

  const exacto = emparejarProductosDetectados(
    [{ nombre: "Collar dorado", cantidad: 2 }],
    catalogo,
  );
  assert.deepEqual(exacto.coincidencias, [
    { productoId: "p2", nombre: "Collar dorado", cantidad: 2 },
  ]);
  assert.deepEqual(exacto.sinCoincidencia, []);

  const acentos = emparejarProductosDetectados(
    [{ nombre: "collar DORADO", cantidad: 1 }],
    catalogo,
  );
  assert.equal(acentos.coincidencias[0]?.productoId, "p2");

  const parcial = emparejarProductosDetectados(
    [{ nombre: "Aritos", cantidad: 2 }],
    catalogo,
  );
  assert.deepEqual(parcial.coincidencias, [
    { productoId: "p1", nombre: "Aritos de plata", cantidad: 2 },
  ]);

  const sin = emparejarProductosDetectados(
    [{ nombre: "Zapatos rojos", cantidad: 1 }],
    catalogo,
  );
  assert.deepEqual(sin.coincidencias, []);
  assert.deepEqual(sin.sinCoincidencia, [{ nombre: "Zapatos rojos", cantidad: 1 }]);
});

test("emparejar suma coincidencias del mismo producto y no adivina si hay ambigüedad", () => {
  const catalogo = [
    { id: "p1", nombre: "Aritos" },
    { id: "p2", nombre: "Aritos de plata" },
    { id: "p3", nombre: "Aritos dorados" },
  ];

  // "Aritos" es exacto de p1, no ambiguo.
  const exacto = emparejarProductosDetectados(
    [{ nombre: "Aritos", cantidad: 2 }],
    catalogo,
  );
  assert.deepEqual(exacto.coincidencias, [
    { productoId: "p1", nombre: "Aritos", cantidad: 2 },
  ]);

  // Coincidencia parcial inequívoca: "Collar" -> único "Collar dorado".
  const parcial = emparejarProductosDetectados(
    [{ nombre: "Collar", cantidad: 1 }],
    [{ id: "p9", nombre: "Collar dorado" }],
  );
  assert.equal(parcial.coincidencias.length, 1);
  assert.equal(parcial.coincidencias[0]?.productoId, "p9");

  // Con catálogo sin "Aritos" exacto, el parcial es ambiguo (2) -> no adivina.
  const ambiguo = emparejarProductosDetectados(
    [{ nombre: "Aritos", cantidad: 1 }],
    [catalogo[1], catalogo[2]],
  );
  assert.deepEqual(ambiguo.coincidencias, []);
  assert.equal(ambiguo.sinCoincidencia.length, 1);
});

test("emparejar fusiona dos detectados que caen en el mismo producto (tope 99)", () => {
  const catalogo = [{ id: "p1", nombre: "Aritos de plata" }];
  const resultado = emparejarProductosDetectados(
    [
      { nombre: "Aritos de plata", cantidad: 60 },
      { nombre: "Aritos", cantidad: 50 },
    ],
    catalogo,
  );
  assert.deepEqual(resultado.coincidencias, [
    { productoId: "p1", nombre: "Aritos de plata", cantidad: 99 },
  ]);
});

test("límite conocido: las variantes de color no son estructuradas; se fusionan por producto", () => {
  // `productos.variantes` (color) no viajan en `?items=` ni en ItemCarrito:
  // el preview trabaja con productoId + cantidad. Dos líneas textuales del
  // mismo producto con distinto color se emparejan al mismo producto y suman.
  const catalogo = [{ id: "p1", nombre: "Remera" }];
  const resultado = emparejarProductosDetectados(
    [
      { nombre: "Remera roja talle S", cantidad: 1 },
      { nombre: "Remera azul talle M", cantidad: 2 },
    ],
    catalogo,
  );

  assert.deepEqual(resultado.coincidencias, [
    { productoId: "p1", nombre: "Remera", cantidad: 3 },
  ]);
  assert.deepEqual(resultado.sinCoincidencia, []);
});

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DATOS_COMPRADOR_VACIO,
  MAX_TEXTO_COMPRADOR,
  bloqueDatosComprador,
  buscarClientesSimilares,
  normalizarDatosComprador,
  normalizarNombrePersona,
  normalizarTelefonoComprador,
  nombreCompletoComprador,
  parsearDatosComprador,
  tieneDatosComprador,
} from "../src/lib/comprador.ts";
import type { ClienteBuscable } from "../src/lib/comprador.ts";

/**
 * Datos del comprador del catálogo: normalización, bloque de WhatsApp, parser
 * para /ventas/nueva y detección de clientes parecidos.
 */

const DATOS_ANA = {
  nombre: "Ana",
  apellido: "Pérez",
  whatsapp: "11 5555-0101",
};

/* -------------------------------------------------------------------------- */
/* Normalización                                                              */
/* -------------------------------------------------------------------------- */

test("normalizarDatosComprador devuelve siempre un objeto completo", () => {
  assert.deepEqual(DATOS_COMPRADOR_VACIO, {
    nombre: "",
    apellido: "",
    whatsapp: "",
  });
  assert.deepEqual(normalizarDatosComprador(null), DATOS_COMPRADOR_VACIO);
  assert.deepEqual(normalizarDatosComprador(undefined), DATOS_COMPRADOR_VACIO);
  assert.deepEqual(normalizarDatosComprador({}), DATOS_COMPRADOR_VACIO);
  assert.deepEqual(normalizarDatosComprador({ nombre: "Ana" }), {
    nombre: "Ana",
    apellido: "",
    whatsapp: "",
  });
});

test("normaliza espacios, controles y HTML", () => {
  assert.deepEqual(
    normalizarDatosComprador({
      nombre: "  Ana   María ",
      apellido: "<b>Pérez</b>\u0000",
      whatsapp: "\t11  5555-0101\n",
    }),
    { nombre: "Ana María", apellido: "Pérez", whatsapp: "11 5555-0101" },
  );
});

test("quita etiquetas, bloques y entidades HTML", () => {
  assert.deepEqual(
    normalizarDatosComprador({
      nombre: '<script>alert("x")</script>Ana',
      apellido: "<i>Pérez</i> &amp; Gómez",
      whatsapp:
        '<a href="https://wa.me/5491155550101">011 5555-0101</a>',
    }),
    {
      nombre: "Ana",
      apellido: "Pérez & Gómez",
      whatsapp: "011 5555-0101",
    },
  );

  // Etiquetas que venían codificadas también se limpian.
  assert.deepEqual(
    normalizarDatosComprador({ nombre: "&lt;b&gt;Ana&lt;/b&gt;" }),
    { nombre: "Ana", apellido: "", whatsapp: "" },
  );
});

test("topa nombres a 60 caracteres y WhatsApp a 30", () => {
  const limpio = normalizarDatosComprador({
    nombre: "N".repeat(80),
    apellido: "A".repeat(80),
    whatsapp: "1".repeat(80),
  });

  assert.equal(limpio.nombre, "N".repeat(60));
  assert.equal(limpio.apellido, "A".repeat(60));
  assert.equal(limpio.whatsapp, "1".repeat(30));
});

test("tieneDatosComprador distingue datos útiles de basura", () => {
  assert.equal(tieneDatosComprador(null), false);
  assert.equal(tieneDatosComprador(undefined), false);
  assert.equal(tieneDatosComprador({}), false);
  assert.equal(
    tieneDatosComprador({
      nombre: "   ",
      apellido: "<b></b>",
      whatsapp: "\u0000",
    }),
    false,
  );
  assert.equal(tieneDatosComprador({ nombre: "Ana" }), true);
  assert.equal(tieneDatosComprador({ apellido: "Pérez" }), true);
  assert.equal(tieneDatosComprador({ whatsapp: "11 5555-0101" }), true);
});

test("nombreCompletoComprador une las partes limpias", () => {
  assert.equal(nombreCompletoComprador(DATOS_ANA), "Ana Pérez");
  assert.equal(nombreCompletoComprador({ nombre: "  Ana  ", apellido: "" }), "Ana");
  assert.equal(nombreCompletoComprador({ apellido: "Pérez" }), "Pérez");
  assert.equal(nombreCompletoComprador({}), "");
  assert.equal(nombreCompletoComprador(null), "");
});

/* -------------------------------------------------------------------------- */
/* Bloque de WhatsApp                                                         */
/* -------------------------------------------------------------------------- */

test("bloqueDatosComprador arma el bloque exacto y omite campos vacíos", () => {
  assert.equal(
    bloqueDatosComprador(DATOS_ANA),
    "Datos del comprador:\nNombre: Ana\nApellido: Pérez\nWhatsApp: 11 5555-0101",
  );
  assert.equal(
    bloqueDatosComprador({ nombre: "Ana" }),
    "Datos del comprador:\nNombre: Ana",
  );
  assert.equal(
    bloqueDatosComprador({ apellido: "Pérez", whatsapp: "11 5555-0101" }),
    "Datos del comprador:\nApellido: Pérez\nWhatsApp: 11 5555-0101",
  );
  assert.equal(bloqueDatosComprador({}), "");
  assert.equal(bloqueDatosComprador(null), "");
  assert.equal(bloqueDatosComprador({ nombre: "<b></b>" }), "");
});

test("el bloque se puede parsear de vuelta", () => {
  assert.deepEqual(
    parsearDatosComprador(bloqueDatosComprador(DATOS_ANA)),
    DATOS_ANA,
  );
});

/* -------------------------------------------------------------------------- */
/* Parser                                                                     */
/* -------------------------------------------------------------------------- */

test("parsearDatosComprador extrae el bloque desde un mensaje completo", () => {
  const mensaje = [
    "Hola, quiero hacer este pedido:",
    "",
    "Datos del comprador:",
    "Nombre: Ana",
    "Apellido: Pérez",
    "WhatsApp: 11 5555-0101",
    "",
    "Productos:",
    "• Anillo de plata x1 — $ 15.000",
    "• Pulsera x2 — $ 8.000",
    "",
    "Precio: $ 23.000",
    "Total: $ 23.000",
    "Link: https://gadu.app/catalogo/demo",
  ].join("\r\n");

  assert.deepEqual(parsearDatosComprador(mensaje), DATOS_ANA);
});

test("parsearDatosComprador tolera viñetas, mayúsculas, espacios y negritas", () => {
  const texto = [
    "•  NOMBRE : Ana",
    "- APELLIDO:   Pérez  ",
    "▪  *WhatsApp:*  11 5555-0101",
    "",
  ].join("\n");

  assert.deepEqual(parsearDatosComprador(texto), DATOS_ANA);

  // El asterisco como viñeta de WhatsApp también se tolera.
  assert.deepEqual(
    parsearDatosComprador(
      "* Nombre: Ana\n* Apellido: Pérez\n* WhatsApp: 11 5555-0101",
    ),
    DATOS_ANA,
  );
});

test("parsearDatosComprador acepta Teléfono como alias y prioriza WhatsApp", () => {
  assert.deepEqual(
    parsearDatosComprador(
      "Nombre: Ana\nApellido: Pérez\nTeléfono: 011 5555-0101",
    ),
    { nombre: "Ana", apellido: "Pérez", whatsapp: "011 5555-0101" },
  );

  assert.deepEqual(
    parsearDatosComprador(
      "Nombre: Ana\nApellido: Pérez\nTeléfono: 011 4444-2222\nWhatsApp: 11 5555-0101",
    ),
    DATOS_ANA,
  );
});

test("parsearDatosComprador devuelve vacío si no encuentra el bloque", () => {
  const textos = [
    null,
    undefined,
    "",
    "   \n\t ",
    "Hola",
    "Datos del comprador:",
    "Producto: Anillo\nNombre del producto: Anillo\nPrecio: $ 1.000\nTotal: $ 1.000",
    "Datos del comprador:\nNombre:\nApellido:   \nWhatsApp:",
  ];

  for (const texto of textos) {
    assert.deepEqual(
      parsearDatosComprador(texto),
      DATOS_COMPRADOR_VACIO,
      String(texto),
    );
  }

  // Un bloque incompleto conserva sólo lo que sí vino con valor.
  assert.deepEqual(
    parsearDatosComprador(
      "Datos del comprador:\nNombre: Ana\nApellido:\nWhatsApp:",
    ),
    { nombre: "Ana", apellido: "", whatsapp: "" },
  );
});

/* -------------------------------------------------------------------------- */
/* Coincidencias                                                              */
/* -------------------------------------------------------------------------- */

test("normalizarNombrePersona ignora mayúsculas, acentos y espacios", () => {
  assert.equal(normalizarNombrePersona("  ÁNA   PÉREZ "), "ana perez");
  assert.equal(normalizarNombrePersona("Ana Peña"), "ana pena");
  assert.equal(normalizarNombrePersona(""), "");
  assert.equal(normalizarNombrePersona(null), "");
});

test("normalizarTelefonoComprador unifica los formatos argentinos", () => {
  const esperado = "5491155550101";

  for (const telefono of [
    "11 5555-0101",
    "+54 9 11 5555-0101",
    "011 5555-0101",
    "(011) 5555-0101",
    "54 9 11 5555 0101",
    "+54 11 5555-0101",
    "11 15 5555 0101",
    "011 15 5555 0101",
    "+54 9 11 15 5555 0101",
    "9 11 5555-0101",
    "0054 9 11 5555-0101",
    "5491155550101",
  ]) {
    assert.equal(
      normalizarTelefonoComprador(telefono),
      esperado,
      `teléfono: ${telefono}`,
    );
  }

  assert.equal(normalizarTelefonoComprador("sin número"), "");
  assert.equal(normalizarTelefonoComprador(null), "");
  assert.equal(normalizarTelefonoComprador(undefined), "");
});

test("buscarClientesSimilares coincide por teléfono aunque cambie el formato", () => {
  const clientes = [
    { id: "c1", nombre: "Otra Persona", telefono: "+54 9 11 5555-0101" },
    { id: "c2", nombre: "Otra Persona", telefono: "011 5555-0101" },
    { id: "c3", nombre: "Otra Persona", telefono: "11 5555-0102" },
  ];

  for (const whatsapp of [
    "11 5555-0101",
    "+54 9 11 5555-0101",
    "011 5555-0101",
    "11 15 5555 0101",
  ]) {
    const resultado = buscarClientesSimilares(clientes, { whatsapp });

    assert.deepEqual(
      resultado.map((coincidencia) => coincidencia.cliente.id),
      ["c1", "c2"],
      `whatsapp: ${whatsapp}`,
    );
    assert.deepEqual(
      resultado.map((coincidencia) => coincidencia.motivos),
      [["telefono"], ["telefono"]],
      `whatsapp: ${whatsapp}`,
    );
  }
});

test("buscarClientesSimilares coincide por nombre ignorando acentos, mayúsculas y espacios", () => {
  const clientes = [
    { id: "acentos", nombre: "ANA   PÉREZ", telefono: null },
    { id: "sin-acentos", nombre: "Ana Perez", telefono: "11 2222-3333" },
    { id: "gomez", nombre: "Ana Gómez", telefono: null },
    { id: "mariana", nombre: "Mariana Pérez", telefono: null },
  ];

  const resultado = buscarClientesSimilares(clientes, {
    nombre: "Ana",
    apellido: "Perez",
  });

  assert.deepEqual(
    resultado.map((coincidencia) => coincidencia.cliente.id),
    ["acentos", "sin-acentos"],
  );
  assert.deepEqual(
    resultado.map((coincidencia) => coincidencia.motivos),
    [["nombre"], ["nombre"]],
  );
});

test("ordena primero por teléfono, combina motivos y no repite clientes", () => {
  const clientes = [
    { id: "solo-nombre", nombre: "Ana Pérez", telefono: "11 2222-3333" },
    { id: "solo-telefono", nombre: "Otra Persona", telefono: "011 5555-0101" },
    { id: "ambos", nombre: "ANA PEREZ", telefono: "+54 9 11 5555-0101" },
    { id: "ajeno", nombre: "Ana Gómez", telefono: "11 9999-8888" },
  ];

  const resultado = buscarClientesSimilares(clientes, DATOS_ANA);

  assert.deepEqual(
    resultado.map((coincidencia) => coincidencia.cliente.id),
    ["solo-telefono", "ambos", "solo-nombre"],
  );
  assert.deepEqual(
    resultado.map((coincidencia) => coincidencia.motivos),
    [["telefono"], ["telefono", "nombre"], ["nombre"]],
  );
});

test("buscarClientesSimilares no devuelve nombres ni teléfonos parecidos", () => {
  const clientes = [
    { id: "otro-nombre", nombre: "Ana Gómez", telefono: "11 5555-0102" },
    { id: "solo-pila", nombre: "Ana", telefono: "11 6666-7777" },
    {
      id: "apellido-similar",
      nombre: "Mariana Pérez",
      telefono: "+54 9 11 6666-7777",
    },
    {
      id: "mismo-prefijo",
      nombre: "Otra Persona",
      telefono: "+54 9 11 5555-0102",
    },
  ];

  assert.deepEqual(buscarClientesSimilares(clientes, DATOS_ANA), []);
});

test("buscarClientesSimilares devuelve [] si no hay datos para buscar", () => {
  const clientes = [
    { id: "c1", nombre: "Ana Pérez", telefono: "11 5555-0101" },
  ];

  assert.deepEqual(buscarClientesSimilares(clientes, null), []);
  assert.deepEqual(buscarClientesSimilares(clientes, undefined), []);
  assert.deepEqual(buscarClientesSimilares(clientes, {}), []);
  assert.deepEqual(
    buscarClientesSimilares(clientes, {
      nombre: "  ",
      apellido: "<b></b>",
      whatsapp: "\u0000",
    }),
    [],
  );
  assert.deepEqual(buscarClientesSimilares([], DATOS_ANA), []);
});

test("buscarClientesSimilares no modifica la lista ni los clientes", () => {
  const clientes: readonly ClienteBuscable[] = Object.freeze([
    { id: "a", nombre: "Ana Pérez", telefono: "011 5555-0101" },
    { id: "b", nombre: "Otro Cliente", telefono: "+54 9 11 5555-0101" },
    { id: "c", nombre: "Ana Gómez", telefono: null },
  ]);
  const antes = clientes.map((cliente) => ({ ...cliente }));

  const resultado = buscarClientesSimilares(clientes, DATOS_ANA);

  assert.deepEqual(clientes, antes);
  assert.notEqual(resultado, clientes);
  assert.deepEqual(
    resultado.map((coincidencia) => coincidencia.cliente.id),
    ["a", "b"],
  );
  assert.deepEqual(
    resultado.map((coincidencia) => coincidencia.motivos),
    [["telefono", "nombre"], ["telefono"]],
  );
});

/* -------------------------------------------------------------------------- */
/* Parser — Casos borde y variaciones reales de WhatsApp                      */
/* -------------------------------------------------------------------------- */

test("parsearDatosComprador acepta etiquetas abreviadas: Tel, Cel, Celular, Phone, Móvil, Movil", () => {
  const base = "Nombre: Ana\nApellido: Pérez\n";
  for (const etiqueta of ["Tel", "Cel", "Celular", "Phone", "Móvil", "Movil", "Contacto", "Cliente"]) {
    const texto = `${base}${etiqueta}: 11 5555-0101`;
    const resultado = parsearDatosComprador(texto);
    assert.deepEqual(
      resultado,
      { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" },
      `falló con etiqueta: ${etiqueta}`,
    );
  }
});

test("parsearDatosComprador tolera emojis antes de la etiqueta", () => {
  const texto = "👤 Nombre: Ana\n📱 WhatsApp: 11 5555-0101\n👤 Apellido: Pérez";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

test("parsearDatosComprador tolera markdown **Negrita** y __Subrayado__ en etiquetas", () => {
  const texto = "**Nombre**: Ana\n__Apellido__: Pérez\n**WhatsApp**: 11 5555-0101";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

test("parsearDatosComprador tolera líneas reenviadas con prefijo '>'", () => {
  const texto = "> Nombre: Ana\n> Apellido: Pérez\n> WhatsApp: 11 5555-0101";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

test("parsearDatosComprador tolera viñetas Unicode adicionales (❯, ➤, ✦, ★, ◆, ◇, ■, □, ●, ○)", () => {
  const viñetas = ["❯", "➤", "✦", "★", "◆", "◇", "■", "□", "●", "○"];
  for (const v of viñetas) {
    const texto = `${v} Nombre: Ana\n${v} Apellido: Pérez\n${v} WhatsApp: 11 5555-0101`;
    assert.deepEqual(
      parsearDatosComprador(texto),
      { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" },
      `falló con viñeta: ${v}`,
    );
  }
});

test("parsearDatosComprador tolera etiquetas con dos puntos pegados y espacios extra", () => {
  const variantes = [
    { linea: "Nombre :Ana", espera: { nombre: "Ana", apellido: "Pérez", whatsapp: "" } },
    { linea: "Nombre:  Ana", espera: { nombre: "Ana", apellido: "Pérez", whatsapp: "" } },
    { linea: "Nombre :  Ana", espera: { nombre: "Ana", apellido: "Pérez", whatsapp: "" } },
    { linea: "Apellido : Pérez", espera: { nombre: "Ana", apellido: "Pérez", whatsapp: "" } },
    { linea: "WhatsApp:11 5555-0101", espera: { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" } },
    { linea: "WhatsApp : 11 5555-0101", espera: { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" } },
  ];
  for (const { linea, espera } of variantes) {
    const texto = `Nombre: Ana\nApellido: Pérez\n${linea}`;
    const resultado = parsearDatosComprador(texto);
    assert.deepEqual(resultado, espera, `falló con: ${linea}`);
  }
});

test("parsearDatosComprador ignora líneas que no son del bloque del comprador (Precio, Total, Producto)", () => {
  const texto = [
    "Datos del comprador:",
    "Nombre: Ana",
    "Apellido: Pérez",
    "WhatsApp: 11 5555-0101",
    "",
    "Producto: Anillo",
    "Precio: $ 15.000",
    "Total: $ 15.000",
    "Cantidad: 1",
  ].join("\n");
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

test("parsearDatosComprador tolera salto de línea Windows (\\r\\n) y solo \\r", () => {
  const crlf = "Nombre: Ana\r\nApellido: Pérez\r\nWhatsApp: 11 5555-0101";
  const cr = "Nombre: Ana\rApellido: Pérez\rWhatsApp: 11 5555-0101";
  assert.deepEqual(parsearDatosComprador(crlf), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
  assert.deepEqual(parsearDatosComprador(cr), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

test("parsearDatosComprador prioriza WhatsApp sobre Teléfono aunque Teléfono venga primero", () => {
  const texto = "Teléfono: 011 4444-2222\nNombre: Ana\nWhatsApp: 11 5555-0101\nApellido: Pérez";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

test("parsearDatosComprador conserva la primera aparición si hay campos repetidos", () => {
  const texto = "Nombre: Ana\nNombre: Ana María\nApellido: Pérez\nWhatsApp: 11 5555-0101";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

test("parsearDatosComprador tolera líneas con tabuladores y espacios múltiples", () => {
  const texto = "Nombre:\tAna\t\nApellido:\t\tPérez\t\nWhatsApp:\t11 5555-0101\t";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

test("parsearDatosComprador devuelve vacío si el mensaje solo tiene 'Datos del comprador:' sin campos", () => {
  const texto = "Datos del comprador:\nNombre:\nApellido:\nWhatsApp:";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "",
    apellido: "",
    whatsapp: "",
  });
});

/* -------------------------------------------------------------------------- */
/* Parser — Etiquetas alternativas adicionales                                 */
/* -------------------------------------------------------------------------- */

test("parsearDatosComprador acepta 'Contacto:' y 'Cliente:' como alias de WhatsApp", () => {
  for (const etiqueta of ["Contacto", "Cliente"]) {
    const texto = `Nombre: Ana\nApellido: Pérez\n${etiqueta}: 11 5555-0101`;
    const resultado = parsearDatosComprador(texto);
    assert.deepEqual(
      resultado,
      { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" },
      `falló con etiqueta: ${etiqueta}`,
    );
  }
});

test("parsearDatosComprador tolera etiquetas con tilde: Móvil, Teléfono", () => {
  for (const etiqueta of ["Móvil", "Teléfono", "Celular"]) {
    const texto = `Nombre: Ana\nApellido: Pérez\n${etiqueta}: 11 5555-0101`;
    const resultado = parsearDatosComprador(texto);
    assert.deepEqual(
      resultado,
      { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" },
      `falló con etiqueta: ${etiqueta}`,
    );
  }
});

/* -------------------------------------------------------------------------- */
/* Viñetas adicionales                                                        */
/* -------------------------------------------------------------------------- */

test("parsearDatosComprador tolera viñetas numéricas con paréntesis: 1) 2) 3)", () => {
  const texto = "1) Nombre: Ana\n2) Apellido: Pérez\n3) WhatsApp: 11 5555-0101";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

test("parsearDatosComprador tolera viñetas con corchetes: [1] [2] [3]", () => {
  const texto = "[1] Nombre: Ana\n[2] Apellido: Pérez\n[3] WhatsApp: 11 5555-0101";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "11 5555-0101",
  });
});

/* -------------------------------------------------------------------------- */
/* Parser — Adornos combinados, etiquetas compuestas y valores sucios          */
/* -------------------------------------------------------------------------- */

test("parsearDatosComprador tolera adornos combinados: viñeta + emoji y emoji + viñeta", () => {
  assert.deepEqual(
    parsearDatosComprador(
      "• 👤 Nombre: Ana\n• 📱 WhatsApp: 11 5555-0101\n• 🏷 Apellido: Pérez",
    ),
    DATOS_ANA,
  );
  assert.deepEqual(
    parsearDatosComprador("☎️ Teléfono: 11 5555-0101\nNombre: Ana\nApellido: Pérez"),
    DATOS_ANA,
  );
  assert.deepEqual(
    parsearDatosComprador("✅ Apellido: Pérez\n👤 Nombre: Ana\n📞 WhatsApp: 11 5555-0101"),
    DATOS_ANA,
  );
});

test("parsearDatosComprador acepta numeración con emoji de teclado (1️⃣, 2️⃣)", () => {
  const texto =
    "1️⃣ Nombre: Ana\n2️⃣ Apellido: Pérez\n3️⃣ WhatsApp: 11 5555-0101";
  assert.deepEqual(parsearDatosComprador(texto), DATOS_ANA);
});

test("parsearDatosComprador acepta 'Nombre completo' y 'Nombre y apellido'", () => {
  for (const etiqueta of ["Nombre completo", "Nombre y apellido", "Nombre y apellidos"]) {
    const texto = `${etiqueta}: Ana Pérez\nWhatsApp: 11 5555-0101`;
    assert.deepEqual(
      parsearDatosComprador(texto),
      { nombre: "Ana Pérez", apellido: "", whatsapp: "11 5555-0101" },
      `falló con: ${etiqueta}`,
    );
  }
});

test("parsearDatosComprador acepta varios campos en una misma línea con | o ;", () => {
  assert.deepEqual(
    parsearDatosComprador("Nombre: Ana | Apellido: Pérez | WhatsApp: 11 5555-0101"),
    DATOS_ANA,
  );
  assert.deepEqual(
    parsearDatosComprador("Nombre: Ana; Apellido: Pérez; WhatsApp: 11 5555-0101"),
    DATOS_ANA,
  );
});

test("parsearDatosComprador saca comillas y emojis decorativos del valor", () => {
  assert.deepEqual(
    parsearDatosComprador(
      'Nombre: "Ana"\nApellido: “Pérez”\nWhatsApp: 📱 11 5555-0101 📞',
    ),
    DATOS_ANA,
  );
  assert.deepEqual(
    parsearDatosComprador("Nombre: 👤 Ana\nApellido: Pérez 🏷\nWhatsApp: 11 5555-0101"),
    DATOS_ANA,
  );
});

test("parsearDatosComprador extrae el número desde un link de WhatsApp", () => {
  assert.deepEqual(
    parsearDatosComprador(
      "Nombre: Ana\nApellido: Pérez\nWhatsApp: https://wa.me/5491155550101?text=hola",
    ),
    { nombre: "Ana", apellido: "Pérez", whatsapp: "5491155550101" },
  );
  assert.deepEqual(
    parsearDatosComprador(
      "Nombre: Ana\nApellido: Pérez\nWhatsApp: api.whatsapp.com/send?phone=%2B5491155550101",
    ),
    { nombre: "Ana", apellido: "Pérez", whatsapp: "5491155550101" },
  );
});

test("parsearDatosComprador acepta Número/Nro y Teléfono celular como teléfono", () => {
  for (const etiqueta of ["Número", "Nro", "Nro.", "Teléfono celular"]) {
    const texto = `Nombre: Ana\nApellido: Pérez\n${etiqueta}: 11 5555-0101`;
    assert.deepEqual(
      parsearDatosComprador(texto),
      DATOS_ANA,
      `falló con: ${etiqueta}`,
    );
  }
});

test("parsearDatosComprador no recorre más allá del tope defensivo de texto", () => {
  const relleno = "x".repeat(MAX_TEXTO_COMPRADOR);
  assert.deepEqual(
    parsearDatosComprador(`${relleno}\nNombre: Ana`),
    DATOS_COMPRADOR_VACIO,
  );
  // Los datos que sí entran antes del tope se leen normalmente.
  assert.equal(parsearDatosComprador(`Nombre: Ana\n${relleno}`).nombre, "Ana");
});

test("extrae dinámicamente el bloque del mensaje real (sin texto fijo)", () => {
  // Mensaje tal como llega desde WhatsApp: cualquier comprador, mismos rótulos.
  const texto = [
    "¡Hola! Quiero hacer una consulta sobre estos productos del catálogo:",
    "",
    "• 1 × Aritos — $ 20.000",
    "",
    "Datos del comprador:",
    "Nombre: Mariela",
    "Apellido: Moyano",
    "Whatsapp: 3512390305",
  ].join("\n");

  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Mariela",
    apellido: "Moyano",
    whatsapp: "3512390305",
  });
});

test("otro comprador completo con el mismo formato se extrae igual (no hay caso fijo)", () => {
  const texto =
    "Datos del comprador:\nNombre: Lucía\nApellido: Fernández\nWhatsapp: 11 4444 2222";
  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Lucía",
    apellido: "Fernández",
    whatsapp: "11 4444 2222",
  });
});

test("parsearDatosComprador acepta whatsapp en minúscula y WHATSAPP en mayúsculas", () => {
  assert.deepEqual(
    parsearDatosComprador("Nombre: Ana\nApellido: Pérez\nwhatsapp: 11 5555-0101"),
    { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" },
  );
  assert.deepEqual(
    parsearDatosComprador("Nombre: Ana\nApellido: Pérez\nWHATSAPP: 11 5555-0101"),
    { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" },
  );
  assert.deepEqual(
    parsearDatosComprador("Nombre: Ana\nApellido: Pérez\nWsp: 11 5555-0101"),
    { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" },
  );
  assert.deepEqual(
    parsearDatosComprador("Nombre: Ana\nApellido: Pérez\nWpp: 11 5555-0101"),
    { nombre: "Ana", apellido: "Pérez", whatsapp: "11 5555-0101" },
  );
});

test("parsearDatosComprador extrae datos de un mensaje real de respuesta de WhatsApp", () => {
  const texto = [
    "Hola, te paso mis datos para el pedido:",
    "",
    "Datos del comprador:",
    "Nombre: Ana",
    "Apellido: Pérez",
    "Whatsapp: +54 9 11 5555-0101",
    "",
    "Quería los dos productos del enlace.",
  ].join("\n");

  assert.deepEqual(parsearDatosComprador(texto), {
    nombre: "Ana",
    apellido: "Pérez",
    whatsapp: "+54 9 11 5555-0101",
  });
});

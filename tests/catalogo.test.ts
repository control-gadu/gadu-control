import { test } from "node:test";
import assert from "node:assert/strict";

import { whatsappPhone } from "../src/lib/format.ts";
import {
  aplicarReservasCatalogo,
  categoriasCatalogo,
  buscarProductos,
  filtrarCatalogo,
  categoriaVisible,
  compararCategoriaNombre,
  ordenarProductosCatalogo,
  descripcionProducto,
  esSlugValido,
  esUuidProducto,
  etiquetaDisponibilidad,
  filtrarProductosPorCategoria,
  inicialesNegocio,
  linkWhatsapp,
  linkWhatsappCompartir,
  linkWhatsappCompraProducto,
  linkWhatsappNegocio,
  linkWhatsappProducto,
  mensajeCompraProducto,
  mensajeCompartirCatalogo,
  mensajeCompartirProducto,
  mensajeProducto,
  mensajeProductoConReferido,
  normalizarReferido,
  normalizarSlug,
  normalizarVariantes,
  normalizarWhatsapp,
  precioCatalogo,
  precioCuota,
  preciosProducto,
  resumenCuotasCoherente,
  productosVisibles,
  textoCuotas,
  urlAbsoluta,
  urlCatalogo,
  urlOcasionCatalogo,
  urlProducto,
  type ProductoCatalogo,
} from "../src/lib/catalogo.ts";
import type { ReservaEncargo } from "../src/lib/reservaEncargo.ts";
import {
  deserializarAcceso,
  serializarAcceso,
  type Acceso,
} from "../src/lib/accesoActual.ts";

/**
 * Tests puros del catálogo público: slugs, links de WhatsApp y textos.
 *
 * No tocan red ni base: si un link se arma mal, la clienta no puede escribirle
 * a Paula, así que esta es la parte que más barato sale blindar.
 */

const ACCESO_BASE: Acceso = {
  userId: "11111111-1111-1111-1111-111111111111",
  email: "paula@test.local",
  nombre: "Paula",
  rol: "admin",
  negocioId: "99999999-9999-9999-9999-999999999999",
  nombreNegocio: "Couture Boutique",
  slug: "couture-boutique",
  telefono: "11 5555-0101",
  activo: true,
  fuente: "nube",
  consultadoEn: "2026-11-14T00:00:00.000Z",
};

function producto(extra: Partial<ProductoCatalogo> = {}): ProductoCatalogo {
  return {
    id: "0f4c2b8e-1111-4111-8111-111111111111",
    nombre: "Blusa de seda",
    categoria: "Ropa",
    descripcion: null,
    precio_venta: 15900,
    stock_actual: 4,
    imagen_url: null,
    ...extra,
  };
}

test("normaliza el slug que llega por la URL", () => {
  assert.equal(normalizarSlug("Couture-Boutique"), "couture-boutique");
  assert.equal(normalizarSlug("  paula-m-control  "), "paula-m-control");
  assert.equal(normalizarSlug("couture%2Dboutique"), "couture-boutique");
  assert.equal(normalizarSlug(""), "");
  assert.equal(normalizarSlug(null), "");
  // Un porcentaje roto no debe romper la página.
  assert.equal(normalizarSlug("100%"), "100%");
});

test("solo acepta slugs seguros", () => {
  for (const slug of ["paula-m-control", "couture2", "a-b-c"]) {
    assert.equal(esSlugValido(slug), true, `esperaba válido: ${slug}`);
  }
  for (const slug of [
    "",
    " ",
    "Paula M",
    "paula_m",
    "paula--m",
    "-paula",
    "paula-",
    "a/b",
    "a?b",
    "a%20b",
    null,
    undefined,
  ]) {
    assert.equal(esSlugValido(slug), false, `esperaba inválido: ${slug}`);
  }
});

test("el normalizador de WhatsApp coincide con el de lib/format", () => {
  // Si alguien toca uno de los dos, este test avisa antes de que las clientas
  // reciban un link que abre un chat inexistente.
  for (const telefono of [
    "11 5555-0101",
    "11 15 5555 0101",
    "+54 9 11 5555-0101",
    "011 4444-2222",
    "5491122334455",
    "",
    null,
    undefined,
    "sin numero",
  ]) {
    assert.equal(
      normalizarWhatsapp(telefono),
      whatsappPhone(telefono),
      `discrepancia para ${String(telefono)}`,
    );
  }
});

test("arma las URLs internas del catálogo", () => {
  assert.equal(urlCatalogo("Couture-Boutique"), "/catalogo/couture-boutique");
  assert.equal(
    urlProducto("couture-boutique", "0f4c2b8e-1111-4111-8111-111111111111"),
    "/catalogo/couture-boutique/0f4c2b8e-1111-4111-8111-111111111111",
  );
  assert.equal(
    urlProducto("couture-boutique", "mules-de-terciopelo"),
    "/catalogo/couture-boutique/mules-de-terciopelo",
  );
  assert.equal(
    urlProducto("couture-boutique", "mules-de-terciopelo", "Ana"),
    "/catalogo/couture-boutique/mules-de-terciopelo?ref=Ana",
  );
  assert.equal(
    urlOcasionCatalogo("couture-boutique", "navidad"),
    "/catalogo/couture-boutique?ocasion=navidad",
  );
  assert.equal(
    urlOcasionCatalogo("couture-boutique", "navidad", "Ana"),
    "/catalogo/couture-boutique?ocasion=navidad&ref=Ana",
  );
  assert.equal(esUuidProducto("0f4c2b8e-1111-4111-8111-111111111111"), true);
  assert.equal(esUuidProducto("mules-de-terciopelo"), false);
  assert.equal(urlAbsoluta("/catalogo/x", "https://paula.app/"), "https://paula.app/catalogo/x");
  assert.equal(urlAbsoluta("catalogo/x", "https://paula.app"), "https://paula.app/catalogo/x");
});

test("el mensaje de consulta es exactamente el pedido", () => {
  assert.equal(
    mensajeProducto("Blusa de seda"),
    "¡Hola! Vi el producto Blusa de seda en tu catálogo y me interesa.",
  );
  assert.equal(
    mensajeProducto("  Blusa de seda  "),
    "¡Hola! Vi el producto Blusa de seda en tu catálogo y me interesa.",
  );
});

test("los links de WhatsApp llevan destinatario y mensaje", () => {
  const link = linkWhatsappProducto("11 5555-0101", "Blusa de seda");
  assert.ok(link);
  assert.match(link, /^https:\/\/wa\.me\/5491155550101\?text=/);
  assert.equal(
    decodeURIComponent(link.split("?text=")[1]),
    "¡Hola! Vi el producto Blusa de seda en tu catálogo y me interesa.",
  );

  // Sin teléfono no hay botón (nunca un link roto).
  assert.equal(linkWhatsappProducto(null, "Blusa"), null);
  assert.equal(linkWhatsappProducto("", "Blusa"), null);
  assert.equal(linkWhatsappNegocio(null, "Couture"), null);

  const linkVacio = linkWhatsapp("11 5555-0101", "   ");
  assert.ok(linkVacio);
  assert.ok(linkVacio.length > 0);

  const negocio = linkWhatsappNegocio("+54 9 11 5555-0101", "Couture Boutique");
  assert.ok(negocio);
  assert.ok(negocio.includes("5491155550101"));
  assert.equal(
    decodeURIComponent(negocio.split("?text=")[1]),
    "¡Hola! Vi tu catálogo de Couture Boutique y quería consultarte.",
  );
});

test("compartir sin destinatario usa wa.me/?text", () => {
  const link = linkWhatsappCompartir("Hola!");
  assert.equal(link, "https://wa.me/?text=Hola!");
  assert.equal(
    linkWhatsappCompartir("Mensaje con espacios y ñ"),
    "https://wa.me/?text=Mensaje%20con%20espacios%20y%20%C3%B1",
  );
});

test("el texto para compartir un producto incluye nombre, precio y link", () => {
  const url = "https://paula.app/catalogo/couture-boutique/abc";
  const mensaje = mensajeCompartirProducto("Blusa de seda", 45200, url);

  assert.equal(
    mensaje,
    `¡Hola! Mirá este producto en mi catálogo: Blusa de seda - ${precioCatalogo(45200)}. Link: ${url}`,
  );
});

test("el texto para compartir el catálogo soporta negocio desconocido", () => {
  const conNombre = mensajeCompartirCatalogo("Couture", "https://x/catalogo/couture");
  assert.ok(conNombre.includes("Couture"));
  assert.ok(conNombre.includes("https://x/catalogo/couture"));

  const sinNombre = mensajeCompartirCatalogo(null, "https://x/catalogo/couture");
  assert.ok(sinNombre.includes("mi catálogo"));
});

test("la descripción usa la cargada o un fallback honesto", () => {
  assert.equal(
    descripcionProducto(producto({ descripcion: "  Seda natural.  " })),
    "Seda natural.",
  );
  assert.ok(
    descripcionProducto(producto({ descripcion: "   ", categoria: "Ropa" })).includes(
      "Ropa",
    ),
  );
  assert.ok(
    descripcionProducto(producto({ descripcion: null, categoria: null })).includes(
      "Consultanos",
    ),
  );
});

test("las iniciales del negocio sirven para el logo de respaldo", () => {
  assert.equal(inicialesNegocio("Couture Boutique"), "CB");
  assert.equal(inicialesNegocio("Paula M control"), "PM");
  assert.equal(inicialesNegocio("  solo  "), "S");
  assert.equal(inicialesNegocio(""), "PM");
  assert.equal(inicialesNegocio(null), "PM");
});

test("la etiqueta de disponibilidad avisa solo con 1 o 2 unidades", () => {
  assert.equal(etiquetaDisponibilidad(0), "Agotado");
  assert.equal(etiquetaDisponibilidad(1), "¡Última unidad!");
  assert.equal(etiquetaDisponibilidad(2), "¡Últimas 2 unidades!");
  assert.equal(etiquetaDisponibilidad(3), null);
  assert.equal(etiquetaDisponibilidad(4), null);
  assert.equal(etiquetaDisponibilidad(10), null);
  assert.equal(etiquetaDisponibilidad(-5), "Agotado");
});

test("el precio del catálogo no muestra centavos", () => {
  const precio = precioCatalogo(15900);
  assert.ok(precio.startsWith("$"), `esperaba $ al inicio: ${precio}`);
  assert.ok(precio.includes("15.900"), `esperaba 15.900: ${precio}`);
  assert.equal(precioCatalogo(0).includes("0"), true);
});

test("el acceso cachea slug y teléfono para el panel privado", () => {
  const reconstruido = deserializarAcceso(serializarAcceso(ACCESO_BASE));
  assert.ok(reconstruido);
  assert.equal(reconstruido?.slug, "couture-boutique");
  assert.equal(reconstruido?.telefono, "11 5555-0101");

  // Caches viejos (Fase 1) no rompen: quedan en null.
  const viejo = deserializarAcceso(
    JSON.stringify({
      userId: ACCESO_BASE.userId,
      rol: "admin",
      negocioId: ACCESO_BASE.negocioId,
      nombreNegocio: ACCESO_BASE.nombreNegocio,
      activo: true,
      consultadoEn: ACCESO_BASE.consultadoEn,
    }),
  );
  assert.equal(viejo?.slug, null);
  assert.equal(viejo?.telefono, null);
});

/* -------------------------------------------------------------------------- */
/* Fase 7: filtros, grilla y atribución por link                              */
/* -------------------------------------------------------------------------- */

function productoDe(
  id: string,
  nombre: string,
  categoria: string | null,
  stock: number,
  codigo: string | null = null,
): ProductoCatalogo {
  return {
    id,
    nombre,
    categoria,
    codigo,
    descripcion: null,
    precio_venta: 1000,
    stock_actual: stock,
    imagen_url: null,
  };
}

test("las categorías de la barra de filtros son únicas y ordenadas", () => {
  const productos = [
    productoDe("1", "Blusa", "Carteras", 3),
    productoDe("2", "Perfume", "Perfumes", 3),
    productoDe("3", "Bolso", " carteras ", 3),
    productoDe("4", "Sin categoría", null, 3),
    productoDe("5", "Vacía", "   ", 3),
  ];

  assert.deepEqual(categoriasCatalogo(productos), ["Carteras", "Perfumes"]);
  assert.deepEqual(categoriasCatalogo([]), []);
});

test("las categorías genéricas se agrupan en Otros y no ensucian filtros", () => {
    const productos = [
      productoDe("1", "Producto General", "General", 3),
      productoDe("2", "Licuadora", "Electro", 3),
      productoDe("3", "Blusa", "Ropa", 3),
      productoDe("4", "Cartera", "Accesorios & Carteras", 3),
    ];

    assert.deepEqual(categoriasCatalogo(productos), [
      "Accesorios & Carteras",
      "Otros",
      "Ropa",
    ]);
    assert.equal(categoriaVisible("General"), "Otros");
    assert.equal(categoriaVisible("Electro"), "Otros");
    assert.equal(categoriaVisible("Ropa"), "Ropa");
    assert.equal(categoriaVisible("   "), "");
  });

  test("el catálogo ordena por categoría y luego por nombre", () => {
    const productos = [
      productoDe("1", "Zapatilla", "Calzado", 3),
      productoDe("2", "Blusa", "Ropa", 3),
      productoDe("3", "Aros", "Accesorios & Carteras", 3),
      productoDe("4", "Camisa", "Ropa", 3),
      productoDe("5", "Bota", "Calzado", 3),
    ];

    assert.deepEqual(
      ordenarProductosCatalogo(productos).map((producto) => producto.nombre),
      ["Aros", "Bota", "Zapatilla", "Blusa", "Camisa"],
    );
    assert.ok(compararCategoriaNombre(productos[1]!, productos[3]!) < 0);
    assert.ok(compararCategoriaNombre(productos[1]!, productos[2]!) > 0);
  });

  test("el filtro por categoría es instantáneo y tolera mayúsculas", () => {
  const productos = [
    productoDe("1", "Blusa", "Carteras", 3),
    productoDe("2", "Perfume", "Perfumes", 3),
    productoDe("3", "Bolso", "Carteras", 1),
  ];

  assert.equal(filtrarProductosPorCategoria(productos, "carteras").length, 2);
  assert.equal(filtrarProductosPorCategoria(productos, "Perfumes").length, 1);
  assert.equal(filtrarProductosPorCategoria(productos, null).length, 3);
  assert.equal(filtrarProductosPorCategoria(productos, "Todas").length, 3);
  assert.equal(filtrarProductosPorCategoria(productos, "No existe").length, 0);
});

test("los productos sin stock no llegan a la grilla", () => {
  const productos = [
    productoDe("1", "Con stock", "Carteras", 1),
    productoDe("2", "Agotado", "Carteras", 0),
    productoDe("3", "Stock raro", "Carteras", Number.NaN),
  ];

  assert.deepEqual(
    productosVisibles(productos).map((producto) => producto.id),
    ["1"],
  );
});

/* -------------------------------------------------------------------------- */
/* Reserva por encargo: stock visible y deslistado                            */
/* -------------------------------------------------------------------------- */

const AHORA_RESERVA = "2026-12-17T12:00:00.000Z";

function reservaCatalogo(
  parcial: Partial<ReservaEncargo> = {},
): ReservaEncargo {
  return {
    id: "reserva-1",
    producto_id: "1",
    cantidad: 1,
    plazo_horas: 5,
    creada_en: "2026-12-17T07:00:00.000Z",
    vence_en: "2026-12-17T17:00:00.000Z",
    estado: "vigente",
    ...parcial,
  };
}

test("aplicarReservasCatalogo descuenta el stock visible y marca reservado sin mutar", () => {
  const original = productoDe("1", "Blusa", "Ropa", 5);
  const reservas = [
    reservaCatalogo({ id: "r1", producto_id: "1", cantidad: 2 }),
    reservaCatalogo({ id: "r2", producto_id: "1", cantidad: 1 }),
  ];

  const resultado = aplicarReservasCatalogo([original], reservas, AHORA_RESERVA);

  assert.equal(resultado.length, 1);
  assert.equal(resultado[0]?.stock_actual, 2);
  assert.equal(resultado[0]?.reservado, 3);
  // El stock real y el objeto original no se tocan.
  assert.equal(original.stock_actual, 5);
  assert.equal(original.reservado, undefined);
  assert.notEqual(resultado[0], original);
});

test("una reserva vigente puede deslistar el producto de productosVisibles", () => {
  const productos = [
    productoDe("1", "Blusa", "Ropa", 2),
    productoDe("2", "Falda", "Ropa", 3),
  ];

  // Se reserva todo el stock de la blusa: sale del catálogo.
  const completas = productosVisibles(
    productos,
    [reservaCatalogo({ producto_id: "1", cantidad: 2 })],
    AHORA_RESERVA,
  );
  assert.deepEqual(
    completas.map((producto) => producto.id),
    ["2"],
  );

  // Con una reserva parcial sigue listada, con stock visible y reservado.
  const parciales = productosVisibles(
    productos,
    [reservaCatalogo({ producto_id: "1", cantidad: 1 })],
    AHORA_RESERVA,
  );
  const blusa = parciales.find((producto) => producto.id === "1");
  assert.ok(blusa);
  assert.equal(blusa.stock_actual, 1);
  assert.equal(blusa.reservado, 1);

  // Los productos originales conservan su stock_actual real.
  assert.equal(productos[0]?.stock_actual, 2);
});

test("reservas vencidas, convertidas o liberadas no descuentan stock visible", () => {
  const productos = [productoDe("1", "Blusa", "Ropa", 3)];
  const ahora = AHORA_RESERVA;
  const reservas = [
    reservaCatalogo({ id: "vencida", vence_en: "2026-12-17T11:00:00.000Z" }),
    reservaCatalogo({ id: "convertida", estado: "convertida", cantidad: 3 }),
    reservaCatalogo({ id: "liberada", estado: "liberada", cantidad: 2 }),
  ];

  const resultado = aplicarReservasCatalogo(productos, reservas, ahora);
  assert.equal(resultado[0]?.stock_actual, 3);
  assert.equal(resultado[0]?.reservado, 0);
  assert.deepEqual(
    productosVisibles(productos, reservas, ahora).map((p) => p.id),
    ["1"],
  );
});

test("productosVisibles sin reservas mantiene el comportamiento de siempre", () => {
  const productos = [
    productoDe("1", "Con stock", "Carteras", 1),
    productoDe("2", "Agotado", "Carteras", 0),
  ];
  const resultado = productosVisibles(productos);
  assert.deepEqual(
    resultado.map((producto) => producto.id),
    ["1"],
  );
  assert.equal(resultado[0]?.stock_actual, 1);
  assert.equal(resultado[0]?.reservado, undefined);
});

test("normalizarReferido limpia el nombre de quien recomienda", () => {
  assert.equal(normalizarReferido("  Ana  Pérez "), "Ana Pérez");
  assert.equal(normalizarReferido("Ana%20P%C3%A9rez"), "Ana Pérez");
  assert.equal(normalizarReferido("<script>Ana</script>"), "script Ana /script");
  assert.equal(normalizarReferido("   "), null);
  assert.equal(normalizarReferido(null), null);
  assert.ok((normalizarReferido("x".repeat(120)) ?? "").length <= 60);
});

test("el link con ?ref propaga la atribución a la ficha y al mensaje", () => {
  assert.equal(
    urlProducto("couture-boutique", "prod-1", "Ana Pérez"),
    "/catalogo/couture-boutique/prod-1?ref=Ana%20P%C3%A9rez",
  );
  assert.equal(
    urlProducto("couture-boutique", "prod-1", null),
    "/catalogo/couture-boutique/prod-1",
  );

  assert.equal(
    mensajeProductoConReferido("Blusa de seda", "Ana"),
    "¡Hola! Vi el producto Blusa de seda en tu catálogo y me interesa. Me lo recomendó Ana.",
  );

  const link = linkWhatsappProducto("11 5555-0101", "Blusa de seda", "Ana");
  assert.ok(link);
  const texto = decodeURIComponent(link.split("?text=")[1]);
  assert.match(texto, /Me lo recomendó Ana/);

  // Sin ref se mantiene el mensaje de siempre.
  const sinRef = linkWhatsappProducto("11 5555-0101", "Blusa de seda");
  assert.ok(sinRef);
  assert.doesNotMatch(decodeURIComponent(sinRef.split("?text=")[1]), /recomendó/);
});

test("normaliza variantes y descarta colores vacíos o imágenes peligrosas", () => {
    const variantes = normalizarVariantes([
      { color: " Negro ", imagen: "https://cdn.test/negro.jpg" },
      { color: "negro", imagen: "https://cdn.test/duplicado.jpg" },
      { color: "Azul", imagen: "javascript:alert(1)" },
      { color: "", imagen: "https://cdn.test/vacia.jpg" },
      "Rojo",
    ]);

    assert.deepEqual(variantes, [
      { color: "Negro", imagen: "https://cdn.test/negro.jpg" },
      { color: "Azul", imagen: null },
    ]);
    assert.deepEqual(normalizarVariantes(null), []);
  });

  test("el mensaje de compra incluye el color elegido", () => {
    const url = "https://paula.app/catalogo/couture-boutique/prod-1";
    const mensaje = mensajeCompraProducto(
      "Blusa de seda",
      "VES-001",
      15900,
      url,
      null,
      "Negro",
    );

    assert.ok(mensaje.includes("Quiero comprar Blusa de seda en color Negro"));
    assert.ok(mensaje.includes("VES-001"));
    assert.equal(mensaje.includes(url), false);
  });

  test("el mensaje de compra incluye nombre, SKU, precio y link exactos", () => {
  const url = "https://paula.app/catalogo/couture-boutique/prod-1";
  const precio = precioCatalogo(15900);

  assert.equal(
    mensajeCompraProducto(" Blusa de seda ", " VES-001 ", 15900, ` ${url} `),
    `¡Hola! Vi este producto en tu catálogo y me interesa: Blusa de seda (VES-001). Precio: ${precio}.`,
  );
});

test("sin SKU el mensaje omite el paréntesis", () => {
  const url = "https://paula.app/catalogo/couture-boutique/prod-1";

  for (const codigo of [null, undefined, "", "   "]) {
    const mensaje = mensajeCompraProducto("Blusa de seda", codigo, 15900, url);
    assert.ok(mensaje.includes("Blusa de seda. Precio:"));
    assert.doesNotMatch(mensaje, /\(/);
  }
});

test("con ref agrega la atribución una sola vez al final", () => {
  const url = "https://paula.app/catalogo/couture-boutique/prod-1";
  const conSku = mensajeCompraProducto("Blusa de seda", "VES-001", 15900, url);

  const mensaje = mensajeCompraProducto(
    "Blusa de seda",
    "VES-001",
    15900,
    url,
    "  Ana Pérez  ",
  );

  assert.equal(mensaje, `${conSku} Me lo recomendó Ana Pérez.`);
  assert.equal(mensaje.match(/Me lo recomendó/g)?.length, 1);
  assert.equal(mensaje.match(/Ana Pérez/g)?.length, 1);
});

test("el contrato de URL de la compra es canónico y absoluto", () => {
  const ruta = urlProducto("couture-boutique", "prod-1");
  assert.equal(
    ruta,
    "/catalogo/couture-boutique/prod-1",
  );
  assert.equal(
    urlAbsoluta(ruta, "https://paula.app/"),
    "https://paula.app/catalogo/couture-boutique/prod-1",
  );
  assert.equal(ruta.includes("?ref="), false);

  // La ficha puede llevar ref para la vuelta/atribución, pero no el canónico.
  assert.equal(
    urlProducto("couture-boutique", "prod-1", "Ana Pérez"),
    "/catalogo/couture-boutique/prod-1?ref=Ana%20P%C3%A9rez",
  );
});

test("el link de compra usa el WhatsApp del negocio y el mismo mensaje", () => {
  const url = "https://paula.app/catalogo/couture-boutique/prod-1";
  const link = linkWhatsappCompraProducto(
    "11 5555-0101",
    "Blusa de seda",
    "VES-001",
    15900,
    url,
    "Ana",
  );

  assert.ok(link);
  assert.match(link, /^https:\/\/wa\.me\/5491155550101\?text=/);
  assert.equal(
    decodeURIComponent(link.split("?text=")[1]),
    mensajeCompraProducto("Blusa de seda", "VES-001", 15900, url, "Ana"),
  );

  // Sin teléfono no hay CTA (la UI igual ofrece copiar el link).
  assert.equal(
    linkWhatsappCompraProducto(null, "Blusa de seda", "VES-001", 15900, url),
    null,
  );
});

test("el buscador filtra por nombre, SKU y categoría sin acentos", () => {
  const productos = [
    productoDe("1", "Cartera de cuero cognac", "Accesorios", 2, "COU-ACC-001"),
    productoDe("2", "Perfume Ámbar", "Perfumes", 4, "COU-PER-001"),
    productoDe("3", "Vestido midi de satén", "Ropa", 5, "COU-ROP-001"),
  ];

  assert.deepEqual(
    buscarProductos(productos, "cartera").map((p) => p.id),
    ["1"],
  );
  assert.deepEqual(
    buscarProductos(productos, "cou-per").map((p) => p.id),
    ["2"],
  );
  assert.deepEqual(
    buscarProductos(productos, "ambar").map((p) => p.id),
    ["2"],
  );
  assert.deepEqual(
    buscarProductos(productos, "ropa").map((p) => p.id),
    ["3"],
  );
  assert.equal(buscarProductos(productos, "   ").length, 3);
  assert.equal(buscarProductos(productos, "no existe").length, 0);
});

test("buscador y píldora de categoría se combinan", () => {
  const productos = [
    productoDe("1", "Cartera de cuero", "Accesorios", 2, "COU-ACC-001"),
    productoDe("2", "Aros de plata", "Accesorios", 8, "COU-ACC-002"),
    productoDe("3", "Vestido midi", "Ropa", 5, "COU-ROP-001"),
  ];

  assert.deepEqual(
    filtrarCatalogo(productos, "aros", "Accesorios").map((p) => p.id),
    ["2"],
  );
  // Buscar algo de otra categoría con el filtro activo no lo muestra.
  assert.equal(filtrarCatalogo(productos, "vestido", "Accesorios").length, 0);
  assert.deepEqual(
    filtrarCatalogo(productos, "", "Accesorios").map((p) => p.id),
    ["1", "2"],
  );
  assert.equal(filtrarCatalogo(productos, "", null).length, 3);
});

/* -------------------------------------------------------------------------- */
/* Fase 41 — dos precios (contado y cuotas)                                   */
/* -------------------------------------------------------------------------- */

test("precioCuota reparte el total y no inventa cuotas", () => {
  // 340.000 en 6 cuotas = 56.667 (redondeado al peso).
  assert.equal(precioCuota(340000, 6), 56667);
  assert.equal(precioCuota(120000), 20000); // CUOTAS_REFERENCIA = 6
  assert.equal(precioCuota(100000, 1), 100000);
  // Sin precio en cuotas o con valores inválidos no hay cuota.
  assert.equal(precioCuota(null, 6), 0);
  assert.equal(precioCuota(undefined, 6), 0);
  assert.equal(precioCuota(0, 6), 0);
  assert.equal(precioCuota(-1000, 6), 0);
  assert.equal(precioCuota(Number.NaN, 6), 0);
  // Cantidad inválida tampoco rompe.
  assert.equal(precioCuota(100000, 0), 0);
  assert.equal(precioCuota(100000, -3), 0);
});

test("textoCuotas arma la leyenda N x $M y devuelve vacío sin cuotas", () => {
  const texto = textoCuotas(15000, 3);
  assert.match(texto, /^3 x /);
  assert.match(texto, /5\.000/);
  // 1 cuota también usa el formato N x $M.
  assert.match(textoCuotas(100000, 1), /^1 x /);
  // Sin precio en cuotas: cadena vacía (la UI oculta la línea).
  assert.equal(textoCuotas(null), "");
  assert.equal(textoCuotas(0), "");
  assert.equal(textoCuotas(undefined), "");
});

test("preciosProducto formatea las cuotas en la moneda del negocio", () => {
  const producto = {
    precio_venta: 300000,
    precio_cuotas: 300000,
    cantidad_cuotas: 3,
  };
  const ars = preciosProducto(producto);
  const usd = preciosProducto(producto, "USD");

  assert.match(ars.resumenCuotas!, /^\d+ x \$[\s\u00a0]100\.000$/);
  assert.match(usd.resumenCuotas!, /^\d+ x US\$[\s\u00a0]100\.000,00$/);
  assert.equal(resumenCuotasCoherente(producto, "USD"), usd.resumenCuotas);
});

test("preciosProducto normaliza contado, oferta y plan N x $M", () => {
  const conPlan = preciosProducto({
    precio_venta: 280000,
    precio_oferta: 250000,
    precio_cuotas: 300000,
    cantidad_cuotas: 3,
  });
  assert.deepEqual(conPlan, {
    contado: 280000,
    oferta: 250000,
    contadoVigente: 250000,
    cuotas: 300000,
    cantidadCuotas: 3,
    valorCuota: 100000,
    resumenCuotas: `3 x ${precioCatalogo(100000)}`,
  });

  // Oferta igual o mayor al contado no es oferta.
  assert.equal(
    preciosProducto({ precio_venta: 100, precio_oferta: 100 }).oferta,
    null,
  );
  assert.equal(
    preciosProducto({ precio_venta: 100, precio_oferta: 150 }).oferta,
    null,
  );
  assert.equal(
    preciosProducto({ precio_venta: 100, precio_oferta: 0 }).oferta,
    null,
  );

  // Sólo contado: plan null y contadoVigente = contado.
  const soloContado = preciosProducto({
    precio_venta: 90000,
    precio_cuotas: null,
    cantidad_cuotas: null,
  });
  assert.equal(soloContado.oferta, null);
  assert.equal(soloContado.cuotas, null);
  assert.equal(soloContado.cantidadCuotas, null);
  assert.equal(soloContado.valorCuota, 0);
  assert.equal(soloContado.resumenCuotas, null);
  assert.equal(soloContado.contadoVigente, 90000);

  // Cuotas 0 o negativas se ignoran (se tratan como "sin cuotas").
  assert.equal(preciosProducto({ precio_venta: 100, precio_cuotas: 0 }).cuotas, null);
  assert.equal(preciosProducto({ precio_venta: 100, precio_cuotas: -5 }).cuotas, null);

  // Legado (total sin N): el resumen cae al total, sin inventar cantidad.
  const legado = preciosProducto({ precio_venta: 90000, precio_cuotas: 120000 });
  assert.equal(legado.cantidadCuotas, null);
  assert.equal(legado.valorCuota, 20000); // total / CUOTAS_REFERENCIA
  assert.equal(legado.resumenCuotas, precioCatalogo(120000));

  // Una cantidad inválida (0, negativa o decimal) también cae a legado.
  for (const cantidad of [0, -3, 2.5]) {
    const invalida = preciosProducto({
      precio_venta: 90000,
      precio_cuotas: 120000,
      cantidad_cuotas: cantidad,
    });
    assert.equal(invalida.cantidadCuotas, null, String(cantidad));
    assert.equal(invalida.resumenCuotas, precioCatalogo(120000));
  }
});

test("el mensaje de compra muestra el plan N x $M sólo si existe", () => {
  const url = "https://paula.test/catalogo/couture/vestido";
  const resumen = `3 x ${precioCatalogo(5000)}`;

  const sinCuotas = mensajeCompraProducto("Vestido", "VES-1", 280000, url);
  assert.match(sinCuotas, /Precio: \$/);
  assert.doesNotMatch(sinCuotas, /en cuotas/i);

  const conCuotas = mensajeCompraProducto(
    "Vestido",
    "VES-1",
    280000,
    url,
    null,
    null,
    null,
    resumen,
  );
  assert.match(conCuotas, /Contado/);
  assert.match(conCuotas, /en cuotas 3 x /);
  assert.match(conCuotas, /5\.000/);
  assert.match(conCuotas, /VES-1/);
  // La consulta va limpia: sin link del catálogo.
  assert.doesNotMatch(conCuotas, /https:\/\/paula\.test/);
  assert.doesNotMatch(conCuotas, /Link:/);

  // El link de WhatsApp también lo incluye (encodeado).
  const link = linkWhatsappCompraProducto(
    "11 5555 0101",
    "Vestido",
    "VES-1",
    280000,
    url,
    null,
    null,
    null,
    resumen,
  );
  assert.ok(link);
  assert.match(decodeURIComponent(link!), /en cuotas 3 x /);
});

test("compartir producto desde la app incluye el plan cuando existe", () => {
  const url = "https://paula.test/catalogo/couture/vestido";
  assert.equal(
    mensajeCompartirProducto("Vestido", 280000, url),
    `¡Hola! Mirá este producto en mi catálogo: Vestido - ${precioCatalogo(280000)}. Link: ${url}`,
  );
  const conCuotas = mensajeCompartirProducto(
    "Vestido",
    280000,
    url,
    `3 x ${precioCatalogo(5000)}`,
  );
  assert.match(conCuotas, /Contado/);
  assert.match(conCuotas, /en cuotas 3 x /);
});

test("resumenCuotasCoherente oculta planes incompletos o inválidos", () => {
  assert.equal(
    resumenCuotasCoherente({
      precio_venta: 300000,
      precio_cuotas: 300000,
      cantidad_cuotas: 3,
    }),
    `3 x ${precioCatalogo(100000)}`,
  );
  // Total sin cantidad (legado) no se muestra como si fuera un plan.
  assert.equal(
    resumenCuotasCoherente({ precio_venta: 90000, precio_cuotas: 120000 }),
    null,
  );
  assert.equal(
    resumenCuotasCoherente({
      precio_venta: 0,
      precio_cuotas: 120000,
      cantidad_cuotas: 3,
    }),
    null,
  );
  assert.equal(
    resumenCuotasCoherente({
      precio_venta: 1000,
      precio_cuotas: 0,
      cantidad_cuotas: 3,
    }),
    null,
  );
  assert.equal(
    resumenCuotasCoherente({
      precio_venta: 1000,
      precio_cuotas: 3000,
      cantidad_cuotas: 0,
    }),
    null,
  );
});

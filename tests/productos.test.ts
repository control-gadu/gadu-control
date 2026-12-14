import { test } from "node:test";
import assert from "node:assert/strict";

import {
  codigoAutomatico,
  codigoEnUso,
  construirCopiaProducto,
  nombreCopia,
  normalizarCodigo,
  prefijoCodigo,
} from "../src/lib/producto.ts";
import { construirCategorias } from "../src/components/productos/categorias.ts";
import {
  esProductoEnPapelera,
  estadoProductoCatalogo,
} from "../src/lib/productosPapelera.ts";

/**
 * Helpers puros del panel de productos (Fase 10).
 *
 * No repiten los tests del catálogo: acá se cubre el SKU (normalización y
 * duplicados) y la lista de categorías sugeridas del formulario.
 */

test("normalizarCodigo pasa a mayúsculas y limpia los extremos", () => {
  assert.equal(normalizarCodigo(" ves-001 "), "VES-001");
  assert.equal(normalizarCodigo("abc"), "ABC");
  assert.equal(normalizarCodigo("  Ves-01  "), "VES-01");

  // Un código vacío no existe: la base lo guarda como null.
  assert.equal(normalizarCodigo(""), null);
  assert.equal(normalizarCodigo("   "), null);
  assert.equal(normalizarCodigo(null), null);
  assert.equal(normalizarCodigo(undefined), null);

  // Los espacios internos se respetan: el código es tal como se cargó.
  assert.equal(normalizarCodigo(" ves 001 "), "VES 001");
});

test("codigoEnUso compara sin distinguir mayúsculas", () => {
  const productos = [
    { id: "p1", codigo: "VES-001" },
    { id: "p2", codigo: null },
    { id: "p3" },
  ];

  assert.equal(codigoEnUso(productos, "ves-001"), true);
  assert.equal(codigoEnUso(productos, " VES-001 "), true);
  assert.equal(codigoEnUso(productos, "CAM-002"), false);

  // Sin código (o vacío) nunca hay duplicado.
  assert.equal(codigoEnUso(productos, ""), false);
  assert.equal(codigoEnUso(productos, "   "), false);
  assert.equal(codigoEnUso(productos, null), false);
  assert.equal(codigoEnUso(productos, undefined), false);

  // Al editar, el propio producto no cuenta como duplicado.
  assert.equal(codigoEnUso(productos, "ves-001", "p1"), false);
  assert.equal(codigoEnUso(productos, "ves-001", "p2"), true);
  assert.equal(codigoEnUso([], "VES-001"), false);
});

test("construirCategorias suma, deduplica, ignora vacías y ordena", () => {
  const categorias = construirCategorias(
    ["Ropa", "Calzado"],
    [" Ropa ", "General", "", null, undefined, "Accesorios", "  Accesorios  "],
  );

  assert.deepEqual(categorias, [
    "Accesorios",
    "Calzado",
    "General",
    "Ropa",
  ]);

  assert.deepEqual(construirCategorias(["Único"], []), ["Único"]);
  assert.deepEqual(construirCategorias([], []), []);
});

test("la papelera no confunde un oculto con un dado de baja", () => {
  assert.equal(estadoProductoCatalogo({ activo: true, oculto: true }), "activo");
  assert.equal(esProductoEnPapelera({ activo: true, oculto: true }), false);
  assert.equal(esProductoEnPapelera({ activo: false }), true);
  assert.equal(
    esProductoEnPapelera({ activo: false, pausado_por_plan: true }),
    false,
  );
});

/* -------------------------------------------------------------------------- */
/* Fase 44 — duplicar producto                                                */
/* -------------------------------------------------------------------------- */

test("nombreCopia numera sin apilar sufijos", () => {
  assert.equal(nombreCopia("Vestido midi"), "Vestido midi (copia)");
  assert.equal(
    nombreCopia("Vestido midi", [{ nombre: "Vestido midi (copia)" }]),
    "Vestido midi (copia 2)",
  );
  assert.equal(
    nombreCopia("Vestido midi", [
      { nombre: "Vestido midi (copia)" },
      { nombre: "Vestido midi (copia 2)" },
    ]),
    "Vestido midi (copia 3)",
  );

  // Duplicar una copia no genera " (copia) (copia)".
  assert.equal(
    nombreCopia("Vestido midi (copia)", [{ nombre: "Vestido midi (copia)" }]),
    "Vestido midi (copia 2)",
  );

  // Compara sin acentos ni mayúsculas.
  assert.equal(
    nombreCopia("Diseño Ñandú", [{ nombre: "DISENO NANDU (COPIA)" }]),
    "Diseño Ñandú (copia 2)",
  );

  // Nombre vacío: cae a un texto usable.
  assert.equal(nombreCopia("   "), "Producto (copia)");
  assert.equal(nombreCopia(""), "Producto (copia)");

  // Nunca pasa del largo máximo.
  const largo = nombreCopia("x".repeat(220));
  assert.ok(largo.length <= 140, String(largo.length));
  assert.ok(largo.endsWith("(copia)"));
});

test("construirCopiaProducto copia lo comercial y limpia SKU y stock", () => {
  const original = {
    nombre: "Vestido midi",
    categoria: "Ropa",
    descripcion: "Gasa",
    codigo: "VES-1",
    variantes: [{ color: "Negro", imagen: "https://x/negro.jpg" }],
    etiquetas: ["nuevo", "oferta"],
    guia_talles: "S: 80cm",
    precio_venta: 1000,
    precio_oferta: 900,
    precio_cuotas: 1500,
    cantidad_cuotas: 3,
    precio_costo: 500,
    stock_actual: 7,
    imagen_url: "https://x/principal.jpg",
  };

  const copia = construirCopiaProducto(original, [], { esAdmin: true });

  assert.equal(copia.nombre, "Vestido midi (copia)");
  // Lo único que NO se copia: el SKU (único por negocio) y el stock.
  assert.equal(copia.codigo, null);
  assert.equal(copia.stock_actual, 0);
  // Todo lo comercial viaja.
  assert.equal(copia.categoria, "Ropa");
  assert.equal(copia.descripcion, "Gasa");
  assert.equal(copia.precio_venta, 1000);
  assert.equal(copia.precio_oferta, 900);
  assert.equal(copia.precio_cuotas, 1500);
  assert.equal(copia.cantidad_cuotas, 3);
  assert.equal(copia.precio_costo, 500);
  assert.equal(copia.guia_talles, "S: 80cm");
  assert.equal(copia.imagen_url, "https://x/principal.jpg");
  assert.deepEqual(copia.etiquetas, ["nuevo", "oferta"]);
  assert.deepEqual(copia.variantes, [
    { color: "Negro", imagen: "https://x/negro.jpg" },
  ]);
});

test("construirCopiaProducto respeta el rol y no comparte referencias", () => {
  const original = {
    nombre: "Cartera",
    categoria: "Accesorios",
    variantes: [{ color: "Rojo", imagen: null }],
    etiquetas: ["oferta"],
    precio_venta: 500,
    precio_costo: 300,
    stock_actual: 4,
  };

  // Una empleada nunca recibe el costo.
  const deEmpleada = construirCopiaProducto(original, [], { esAdmin: false });
  assert.equal(deEmpleada.precio_costo, 0);

  // Mutar la copia no toca el original.
  const deAdmin = construirCopiaProducto(original, [], { esAdmin: true });
  deAdmin.variantes[0]!.color = "Azul";
  deAdmin.etiquetas.push("temporada");
  assert.equal(original.variantes[0]!.color, "Rojo");
  assert.deepEqual(original.etiquetas, ["oferta"]);

  // Campos opcionales ausentes se normalizan.
  const minimo = construirCopiaProducto({
    nombre: "Bufanda",
    precio_venta: 100,
    precio_costo: 0,
    stock_actual: 0,
  });
  assert.equal(minimo.categoria, "General");
  assert.equal(minimo.descripcion, null);
  assert.equal(minimo.guia_talles, null);
  assert.equal(minimo.imagen_url, null);
  assert.equal(minimo.precio_oferta, null);
  assert.equal(minimo.precio_cuotas, null);
  assert.deepEqual(minimo.variantes, []);
  assert.deepEqual(minimo.etiquetas, []);
  assert.equal(minimo.codigo, null);
});

/* -------------------------------------------------------------------------- */
/* Fase 53 — SKU automático                                                   */
/* -------------------------------------------------------------------------- */

test("prefijoCodigo sale de la categoría (o del nombre) sin acentos", () => {
  assert.equal(prefijoCodigo("Zapatillas", "Calzado"), "CALZ");
  assert.equal(prefijoCodigo("Diseño", "Accesorios"), "ACCE");
  assert.equal(prefijoCodigo("Zapatillas", ""), "ZAPA");
  assert.equal(prefijoCodigo("Ñandú", null), "NAND");
  // Sin nombre ni categoría: prefijo seguro.
  assert.equal(prefijoCodigo("", ""), "PROD");
  assert.equal(prefijoCodigo(null, undefined), "PROD");
  // Categorías con símbolos.
  assert.equal(prefijoCodigo("X", "  ropa / kids "), "ROPA");
});

test("codigoAutomatico arranca en 001 y evita colisiones", () => {
  assert.equal(codigoAutomatico("Zapatillas", "Calzado", []), "CALZ-001");

  const existentes = [
    { codigo: "CALZ-001" },
    { codigo: "calz-002" }, // case-insensitive
    { codigo: null },
  ];
  assert.equal(codigoAutomatico("Zapatillas", "Calzado", existentes), "CALZ-003");

  // Otro prefijo arranca su propio correlativo.
  assert.equal(
    codigoAutomatico("Aritos", "Accesorios", existentes),
    "ACCE-001",
  );
});

test("codigoAutomatico no repite aunque el original use minúsculas", () => {
  const existentes = [{ codigo: "calz-001" }, { codigo: "CALZ-002" }];
  assert.equal(codigoAutomatico("Zapatillas", "Calzado", existentes), "CALZ-003");
});

test("codigoAutomatico considera SKU de productos pausados e inactivos", () => {
  const existentes = [
    { id: "activo", codigo: "BLAN-001", activo: true },
    { id: "pausado", codigo: "BLAN-002", activo: false, pausado_por_plan: true },
    { id: "inactivo", codigo: "BLAN-003", activo: false },
  ];

  assert.equal(
    codigoAutomatico("Herramienta", "Blanquería", existentes),
    "BLAN-004",
  );
  assert.equal(codigoEnUso(existentes, "blan-002"), true);
  assert.equal(codigoEnUso(existentes, "BLAN-003", "inactivo"), false);
});

test("duplicar con conCodigo genera un SKU nuevo y no copia el original", () => {
  const original = {
    nombre: "Zapatillas",
    categoria: "Calzado",
    codigo: "CALZ-001",
    precio_venta: 1000,
    precio_costo: 500,
    stock_actual: 3,
  };

  const sinCodigo = construirCopiaProducto(original, [original], { esAdmin: true });
  assert.equal(sinCodigo.codigo, null);

  const conCodigo = construirCopiaProducto(original, [original], {
    esAdmin: true,
    conCodigo: true,
  });
  assert.equal(conCodigo.codigo, "CALZ-002");
  assert.equal(conCodigo.nombre, "Zapatillas (copia)");
});

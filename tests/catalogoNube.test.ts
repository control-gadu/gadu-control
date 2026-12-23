import { test } from "node:test";
import assert from "node:assert/strict";

import {
  interpretarRespuestaCatalogo,
  interpretarRespuestaProducto,
  parseProducto,
} from "../src/lib/catalogoNube.ts";

/**
 * Fase 45 — el catálogo público distingue "no existe" de "no se pudo leer".
 *
 * Sólo se testea el intérprete puro: no hay red, ni Supabase, ni Next.
 */

const NEGOCIO = {
  id: "neg-1",
  nombre_negocio: "Paula M",
  slug: "paula-m",
  telefono: "5491100000000",
  logo_url: null,
  tema_catalogo: "clasico",
  instagram_url: null,
};

const PRODUCTO = {
  id: "prod-1",
  nombre: "Vestido midi",
  slug: "vestido-midi",
  categoria: "Ropa",
  descripcion: "Gasa",
  codigo: "VES-1",
  variantes: [],
  etiquetas: ["nuevo"],
  precio_oferta: null,
  precio_cuotas: 1500,
  cantidad_cuotas: 3,
  guia_talles: null,
  precio_venta: 1000,
  stock_actual: 5,
  imagen_url: null,
};

test("catálogo: error de la RPC se reporta como error, no como inexistente", () => {
  const estado = interpretarRespuestaCatalogo(null, {
    code: "PGRST204",
    message:
      "Could not find the 'cantidad_cuotas' column of 'productos' in the schema cache",
  });

  assert.equal(estado.estado, "error");
  if (estado.estado !== "error") return;
  assert.equal(estado.motivo, "rpc");
  assert.equal(estado.codigo, "PGRST204");
  assert.match(estado.detalle ?? "", /cantidad_cuotas/);
});

test("catálogo: null sin error significa que el slug no existe", () => {
  assert.deepEqual(interpretarRespuestaCatalogo(null), { estado: "no_existe" });
  assert.deepEqual(interpretarRespuestaCatalogo(undefined), {
    estado: "no_existe",
  });
});

test("catálogo: respuesta válida se parsea completa", () => {
  const estado = interpretarRespuestaCatalogo({
    negocio: NEGOCIO,
    productos: [PRODUCTO],
  });

  assert.equal(estado.estado, "ok");
  if (estado.estado !== "ok") return;
  assert.equal(estado.datos.negocio.slug, "paula-m");
  assert.equal(estado.datos.negocio.nombre_negocio, "Paula M");
  assert.equal(estado.datos.productos.length, 1);

  const producto = estado.datos.productos[0]!;
  assert.equal(producto.nombre, "Vestido midi");
  assert.equal(producto.precio_venta, 1000);
  assert.equal(producto.precio_cuotas, 1500);
  assert.equal(producto.cantidad_cuotas, 3);
  assert.deepEqual(producto.etiquetas, ["nuevo"]);
});

test("catálogo: una respuesta con forma inesperada es error de RPC", () => {
  for (const basura of ["texto", 42, {}, { negocio: null, productos: [] }]) {
    const estado = interpretarRespuestaCatalogo(basura);
    assert.equal(estado.estado, "error", JSON.stringify(basura));
  }
});

test("catálogo: la RPC puede devolver un array con un solo elemento", () => {
  const estado = interpretarRespuestaCatalogo([
    { negocio: NEGOCIO, productos: [PRODUCTO] },
  ]);
  assert.equal(estado.estado, "ok");
});

test("catálogo: cantidad_cuotas inválida se normaliza a null", () => {
  const estado = interpretarRespuestaCatalogo({
    negocio: NEGOCIO,
    productos: [
      { ...PRODUCTO, cantidad_cuotas: 2.5 },
      { ...PRODUCTO, id: "prod-2", cantidad_cuotas: 0 },
      { ...PRODUCTO, id: "prod-3", cantidad_cuotas: null },
    ],
  });

  assert.equal(estado.estado, "ok");
  if (estado.estado !== "ok") return;
  assert.deepEqual(
    estado.datos.productos.map((producto) => producto.cantidad_cuotas),
    [null, null, null],
  );
});

test("producto: error, inexistente y válido", () => {
  const conError = interpretarRespuestaProducto(null, {
    code: "42703",
    message: 'column "precio_cuotas" does not exist',
  });
  assert.equal(conError.estado, "error");
  if (conError.estado === "error") {
    assert.equal(conError.motivo, "rpc");
    assert.equal(conError.codigo, "42703");
  }

  assert.deepEqual(interpretarRespuestaProducto(null), { estado: "no_existe" });

  const ok = interpretarRespuestaProducto({
    negocio: NEGOCIO,
    producto: PRODUCTO,
  });
  assert.equal(ok.estado, "ok");
  if (ok.estado !== "ok") return;
  assert.equal(ok.datos.producto.slug, "vestido-midi");
  assert.equal(ok.datos.negocio.slug, "paula-m");

  // Un JSON sin producto válido es error, no "no existe".
  const sinProducto = interpretarRespuestaProducto({ negocio: NEGOCIO });
  assert.equal(sinProducto.estado, "error");
});

test("parseProducto incluye foto_estado y foto_actualizada_en (Fase 158)", () => {
  const producto = parseProducto({
    id: "prod-1",
    nombre: "Test",
    categoria: "Test",
    descripcion: null,
    codigo: "TEST-1",
    variantes: [],
    etiquetas: [],
    precio_oferta: null,
    precio_cuotas: 1500,
    cantidad_cuotas: 3,
    guia_talles: null,
    precio_venta: 1000,
    stock_actual: 5,
    imagen_url: "https://example.com/foto.jpg",
    imagenes: ["https://example.com/foto.jpg"],
    foto_estado: "verde",
    foto_actualizada_en: "2026-11-15T10:00:00.000Z",
  });

  assert.ok(producto);
  assert.equal(producto.foto_estado, "verde");
  assert.equal(producto.foto_actualizada_en, "2026-11-15T10:00:00.000Z");
});

test("parseProducto maneja campos semáforo ausentes o nulos", () => {
  const producto = parseProducto({
    id: "prod-1",
    nombre: "Test",
    categoria: "Test",
    descripcion: null,
    codigo: null,
    variantes: [],
    etiquetas: [],
    precio_oferta: null,
    precio_cuotas: null,
    cantidad_cuotas: null,
    guia_talles: null,
    precio_venta: 1000,
    stock_actual: 5,
    imagen_url: "https://example.com/foto.jpg",
    imagenes: ["https://example.com/foto.jpg"],
    // foto_estado y foto_actualizada_en ausentes
  });

  assert.ok(producto);
  assert.equal(producto.foto_estado, null);
  assert.equal(producto.foto_actualizada_en, null);
});

test("parseProducto normaliza foto_estado inválido a null", () => {
  const producto = parseProducto({
    id: "prod-1",
    nombre: "Test",
    categoria: "Test",
    descripcion: null,
    codigo: null,
    variantes: [],
    etiquetas: [],
    precio_oferta: null,
    precio_cuotas: null,
    cantidad_cuotas: null,
    guia_talles: null,
    precio_venta: 1000,
    stock_actual: 5,
    imagen_url: "https://example.com/foto.jpg",
    imagenes: ["https://example.com/foto.jpg"],
    foto_estado: "invalido",
    foto_actualizada_en: "2026-11-15T10:00:00.000Z",
  });

  assert.ok(producto);
  assert.equal(producto.foto_estado, null);
  assert.equal(producto.foto_actualizada_en, "2026-11-15T10:00:00.000Z");
});

test("catálogo: aviso de catálogo se lee del negocio", () => {
  const estado = interpretarRespuestaCatalogo({
    negocio: {
      ...NEGOCIO,
      modo_catalogo: "dia",
      moneda: "ARS",
      envios_texto: null,
      landing_aviso_catalogo: "Precios de ejemplo",
      landing_aviso_catalogo_activo: true,
    },
    productos: [],
  });

  assert.equal(estado.estado, "ok");
  if (estado.estado !== "ok") return;
  assert.equal(estado.datos.negocio.aviso_catalogo, "Precios de ejemplo");
  assert.equal(estado.datos.negocio.aviso_catalogo_activo, true);
});

test("catálogo: aviso inactivo cuando falta o está vacío", () => {
  const sinActivo = interpretarRespuestaCatalogo({
    negocio: {
      ...NEGOCIO,
      modo_catalogo: "dia",
      moneda: "ARS",
      envios_texto: null,
    },
    productos: [],
  });
  assert.equal(sinActivo.estado, "ok");
  if (sinActivo.estado !== "ok") return;
  assert.equal(sinActivo.datos.negocio.aviso_catalogo, null);
  assert.equal(sinActivo.datos.negocio.aviso_catalogo_activo, false);

  const vacio = interpretarRespuestaCatalogo({
    negocio: {
      ...NEGOCIO,
      modo_catalogo: "dia",
      moneda: "ARS",
      envios_texto: null,
      landing_aviso_catalogo: "   ",
      landing_aviso_catalogo_activo: true,
    },
    productos: [],
  });
  assert.equal(vacio.estado, "ok");
  if (vacio.estado !== "ok") return;
  assert.equal(vacio.datos.negocio.aviso_catalogo, null);
  assert.equal(vacio.datos.negocio.aviso_catalogo_activo, false);
});

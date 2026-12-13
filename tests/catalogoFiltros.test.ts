import assert from "node:assert/strict";
import test from "node:test";

import {
  filtrarPorPromocion,
  type ProductoCatalogo,
} from "../src/lib/catalogo.ts";

function producto(
  id: string,
  etiquetas: string[],
  precioOferta: number | null = null,
): ProductoCatalogo {
  return {
    id,
    slug: id,
    nombre: id,
    categoria: "Vestidos",
    descripcion: null,
    codigo: null,
    variantes: [],
    etiquetas,
    precio_oferta: precioOferta,
    guia_talles: null,
    precio_venta: 100,
    stock_actual: 5,
    imagen_url: null,
  };
}

test("los filtros rápidos incluyen todas las etiquetas promocionales", () => {
  const productos = [
    producto("oferta", ["oferta"]),
    producto("nuevo", ["nuevo"]),
    producto("temporada", ["temporada"]),
    producto("vendido", ["mas_vendido"]),
    producto("sin-filtro", []),
  ];

  assert.deepEqual(
    filtrarPorPromocion(productos, "ofertas").map((item) => item.id),
    ["oferta"],
  );
  assert.deepEqual(
    filtrarPorPromocion(productos, "novedades").map((item) => item.id),
    ["nuevo", "temporada"],
  );
  assert.deepEqual(
    filtrarPorPromocion(productos, "temporada").map((item) => item.id),
    ["temporada"],
  );
  assert.deepEqual(
    filtrarPorPromocion(productos, "vendidos").map((item) => item.id),
    ["vendido"],
  );
});

test("ofertas incluye precio de oferta válido", () => {
  const productos = [
    producto("precio", ["nuevo"], 80),
    producto("precio-invalido", ["nuevo"], 120),
    producto("sin-descuento", ["nuevo"]),
  ];

  assert.deepEqual(
    filtrarPorPromocion(productos, "ofertas").map((item) => item.id),
    ["precio"],
  );
});

test("sin filtro devuelve todos los productos", () => {
  const productos = [producto("a", []), producto("b", ["nuevo"])];
  assert.equal(filtrarPorPromocion(productos, null).length, 2);
});

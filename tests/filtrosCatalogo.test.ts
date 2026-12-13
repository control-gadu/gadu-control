import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ETIQUETA_DEL_FILTRO,
  FILTROS_RAPIDOS,
  conteosPorFiltro,
  filtrosVisibles,
  textoVacioFiltro,
} from "../src/components/catalogo/filtros.ts";
import type { ProductoCatalogo } from "../src/lib/catalogo.ts";

/**
 * Fase 50 — chips del catálogo público.
 *
 * El bug: con 199 productos importados (sin etiquetas comerciales) los chips
 * "Novedades", "Más vendidos" y "Nueva temporada" daban 0 y la clienta veía
 * una grilla vacía con un mensaje que culpaba a la búsqueda.
 */

function producto(extra: Partial<ProductoCatalogo> = {}): ProductoCatalogo {
  return {
    id: "p-1",
    nombre: "Vestido midi",
    categoria: "Ropa",
    descripcion: null,
    precio_venta: 1000,
    stock_actual: 3,
    imagen_url: null,
    etiquetas: [],
    precio_oferta: null,
    ...extra,
  };
}

test("FILTROS_RAPIDOS mantiene el orden y las etiquetas de la vidriera", () => {
  assert.deepEqual(
    FILTROS_RAPIDOS.map((filtro) => filtro.etiqueta),
    ["Todas", "Ofertas", "Novedades", "Más vendidos", "Nueva temporada"],
  );
  assert.equal(FILTROS_RAPIDOS[0]?.valor, null);
});

test("sin etiquetas, solo Todas tiene productos (el bug reproducido)", () => {
  const productos = [
    producto({ id: "1" }),
    producto({ id: "2" }),
    producto({ id: "3" }),
  ];

  const conteos = conteosPorFiltro(productos);

  assert.equal(conteos[0]?.cantidad, 3); // Todas
  for (const filtro of conteos.slice(1)) {
    assert.equal(filtro.cantidad, 0, filtro.etiqueta);
  }
});

test("los chips cuentan cada etiqueta comercial", () => {
  const productos = [
    producto({ id: "1", etiquetas: ["nuevo"] }),
    producto({ id: "2", etiquetas: ["oferta"] }),
    producto({ id: "3", etiquetas: ["temporada"] }),
    producto({ id: "4", etiquetas: ["mas_vendido"] }),
    producto({ id: "5", etiquetas: ["nuevo", "oferta"] }),
    producto({ id: "6" }),
  ];

  const conteos = conteosPorFiltro(productos);
  const porEtiqueta = Object.fromEntries(
    conteos.map((filtro) => [filtro.etiqueta, filtro.cantidad]),
  );

  assert.equal(porEtiqueta["Todas"], 6);
  assert.equal(porEtiqueta["Novedades"], 3);
  assert.equal(porEtiqueta["Ofertas"], 2);
  assert.equal(porEtiqueta["Nueva temporada"], 1);
  assert.equal(porEtiqueta["Más vendidos"], 1);
});

test("Ofertas también cuenta el precio de oferta cargado", () => {
  const conDescuento = producto({
    id: "1",
    precio_venta: 1000,
    precio_oferta: 800,
  });
  const sinDescuento = producto({
    id: "2",
    precio_venta: 1000,
    precio_oferta: 1000,
  });

  const [todas, ofertas] = conteosPorFiltro([conDescuento, sinDescuento]);

  assert.equal(todas?.cantidad, 2);
  // El precio igual al contado no es oferta.
  assert.equal(ofertas?.cantidad, 1);
});

test("los productos sin stock no cuentan en ningún chip", () => {
  const conteos = conteosPorFiltro([
    producto({ id: "1", etiquetas: ["nuevo"], stock_actual: 0 }),
    producto({ id: "2", etiquetas: ["nuevo"], stock_actual: 2 }),
    producto({ id: "3", stock_actual: Number.NaN }),
  ]);

  assert.equal(conteos[0]?.cantidad, 1);
  assert.equal(conteos[2]?.cantidad, 1);
});

test("textoVacioFiltro explica la etiqueta y no culpa a la búsqueda", () => {
  assert.equal(textoVacioFiltro(null), null);

  for (const filtro of ["novedades", "vendidos", "temporada"] as const) {
    const texto = textoVacioFiltro(filtro);
    assert.ok(texto, filtro);
    assert.match(texto.titulo, /no hay|todavía no hay/i);
    assert.ok(
      texto.detalle.includes(ETIQUETA_DEL_FILTRO[filtro]),
      `el detalle menciona «${ETIQUETA_DEL_FILTRO[filtro]}»`,
    );
    assert.doesNotMatch(texto.titulo, /búsqueda/i);
  }

  const ofertas = textoVacioFiltro("ofertas");
  assert.ok(ofertas);
  assert.match(ofertas.detalle, /precio de oferta/i);
});

test("filtrosVisibles omite Todas, ceros y conserva el activo", () => {
  const conteos = [
    { valor: null, etiqueta: "Todas", cantidad: 4 },
    { valor: "ofertas", etiqueta: "Ofertas", cantidad: 0 },
    { valor: "novedades", etiqueta: "Novedades", cantidad: 2 },
    { valor: "vendidos", etiqueta: "M�s vendidos", cantidad: 0 },
  ] as const;

  assert.deepEqual(
    filtrosVisibles(conteos, null).map((filtro) => filtro.valor),
    ["novedades"],
  );
  assert.deepEqual(
    filtrosVisibles(conteos, "ofertas").map((filtro) => filtro.valor),
    ["ofertas", "novedades"],
  );
});

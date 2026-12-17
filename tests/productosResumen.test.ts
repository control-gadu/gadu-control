import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  RESUMEN_PRODUCTOS_VACIO,
  UMBRAL_STOCK_BAJO,
  crearResumidorProductosCacheado,
  esProductoDelListadoLocal,
  ordenarProductosPorNombre,
  resumirProductos,
  sonProductosIguales,
} from "../src/lib/productosResumen.ts";
import type { Producto } from "../src/types/models.ts";

/**
 * Tramo T4 — Resumen de `useProductos` con caché por firma de contenido.
 *
 * Probamos la lógica pura extraída (filtro, orden, máscara de costo y
 * valorización) y la caché que evita re-ordenar/recálcular cuando la lectura
 * de IndexedDB trae los mismos productos.
 */

function producto(extra: Partial<Producto> = {}): Producto {
  return {
    id: "p-1",
    user_id: "u-1",
    nombre: "Aritos",
    categoria: "Accesorios",
    precio_costo: 10,
    precio_venta: 20,
    stock_actual: 5,
    imagen_url: null,
    activo: true,
    created_at: "2026-01-01T00:00:00.000Z",
    ...extra,
  };
}

/* -------------------------------------------------------------------------- */
/* Lógica pura                                                                 */
/* -------------------------------------------------------------------------- */

test("filtra inactivos y pausados por plan, y conserva los activos", () => {
  const productos = [
    producto({ id: "activo", nombre: "Activo" }),
    producto({ id: "papelera", nombre: "Inactivo", activo: false }),
    producto({ id: "pausado", nombre: "Pausado", pausado_por_plan: true }),
    producto({ id: "sin-activo", nombre: "Sin activo", activo: true }),
  ];

  const resumen = resumirProductos(productos, true);

  assert.deepEqual(
    resumen.productos.map((fila) => fila.id),
    ["activo", "sin-activo"],
  );
  assert.equal(esProductoDelListadoLocal(producto({ activo: false })), false);
  assert.equal(esProductoDelListadoLocal(producto({ pausado_por_plan: true })), false);
  assert.equal(esProductoDelListadoLocal(producto()), true);
});

test("ordena por nombre en español sin mutar el arreglo ni los productos", () => {
  const productos = [
    producto({ id: "z", nombre: "Zorro" }),
    producto({ id: "c", nombre: "Camisa" }),
    producto({ id: "a", nombre: "Aretes" }),
  ];
  const antes = productos.map((fila) => fila.id);

  const resumen = resumirProductos(productos, true);

  assert.deepEqual(
    resumen.productos.map((fila) => fila.nombre),
    ["Aretes", "Camisa", "Zorro"],
  );
  // La entrada no se toca (antes se ordenaba el array leído in-place).
  assert.deepEqual(
    productos.map((fila) => fila.id),
    antes,
  );

  const ordenados = ordenarProductosPorNombre(productos);
  assert.notEqual(ordenados, productos);
  assert.deepEqual(
    ordenados.map((fila) => fila.id),
    ["a", "c", "z"],
  );
});

test("enmascara el costo para no-admin sin tocar el producto original", () => {
  const original = producto({ id: "x", precio_costo: 1234 });

  const admin = resumirProductos([original], true);
  assert.equal(admin.productos[0]?.precio_costo, 1234);

  const empleado = resumirProductos([original], false);
  assert.equal(empleado.productos[0]?.precio_costo, 0);
  // El objeto de entrada no se modifica.
  assert.equal(original.precio_costo, 1234);
  // La valorización a costo también queda enmascarada para no-admin.
  assert.equal(empleado.valorInventario, 0);
});

test("cuenta stock bajo con el umbral (incluye sin stock)", () => {
  const productos = [
    producto({ id: "0", stock_actual: 0 }),
    producto({ id: "1", stock_actual: 1 }),
    producto({ id: "3", stock_actual: 3 }),
    producto({ id: "4", stock_actual: 4 }),
    producto({ id: "10", stock_actual: 10 }),
  ];

  assert.equal(resumirProductos(productos, true).lowStockCount, 3);
  assert.equal(resumirProductos(productos, true, 1).lowStockCount, 2);
  assert.equal(UMBRAL_STOCK_BAJO, 3);
});

test("valoriza inventario a costo y a venta con redondeo a 2 decimales", () => {
  const productos = [
    producto({
      id: "a",
      nombre: "Aretes",
      precio_costo: 10.115,
      precio_venta: 20.105,
      stock_actual: 3,
    }),
    producto({
      id: "b",
      nombre: "Bolsos",
      precio_costo: 100.5,
      precio_venta: 150.25,
      stock_actual: 2,
    }),
  ];

  const resumen = resumirProductos(productos, true);

  // 10.115*3 + 100.5*2 = 231.345 → 231.35
  assert.equal(resumen.valorInventario, 231.35);
  // 20.105*3 + 150.25*2 = 360.815 → 360.82 (evita el error de punto flotante)
  assert.equal(resumen.valorVentaInventario, 360.82);
});

test("el resumen vacío es estable y todo en cero", () => {
  assert.deepEqual(RESUMEN_PRODUCTOS_VACIO.productos, []);
  assert.equal(RESUMEN_PRODUCTOS_VACIO.lowStockCount, 0);
  assert.equal(RESUMEN_PRODUCTOS_VACIO.valorInventario, 0);
  assert.equal(RESUMEN_PRODUCTOS_VACIO.valorVentaInventario, 0);
});

/* -------------------------------------------------------------------------- */
/* Caché por firma de contenido                                                */
/* -------------------------------------------------------------------------- */

test("mismo contenido en nuevas referencias devuelve el mismo resumen", () => {
  const resumir = crearResumidorProductosCacheado();
  const primera = resumir(
    [
      producto({ id: "a", nombre: "Aretes" }),
      producto({ id: "b", nombre: "Bolsos" }),
    ],
    true,
  );
  // Como hace IndexedDB: objetos nuevos con el mismo contenido.
  const segunda = resumir(
    [
      producto({ id: "a", nombre: "Aretes" }),
      producto({ id: "b", nombre: "Bolsos" }),
    ],
    true,
  );

  assert.equal(segunda, primera);
  assert.equal(segunda.productos, primera.productos);
});

test("si cambia un dato del producto, recalcula el resumen", () => {
  const resumir = crearResumidorProductosCacheado();
  const primera = resumir([producto({ id: "a", stock_actual: 5 })], true);
  const segunda = resumir([producto({ id: "a", stock_actual: 1 })], true);

  assert.notEqual(segunda, primera);
  assert.equal(primera.lowStockCount, 0);
  assert.equal(segunda.lowStockCount, 1);
});

test("el rol y el umbral forman parte de la clave de caché", () => {
  const resumir = crearResumidorProductosCacheado();
  const base = [producto({ id: "a", precio_costo: 100, stock_actual: 2 })];

  const empleado = resumir(base, false);
  const admin = resumir(base, true);
  assert.notEqual(admin, empleado);
  assert.equal(empleado.productos[0]?.precio_costo, 0);
  assert.equal(admin.productos[0]?.precio_costo, 100);

  const conUmbral3 = resumir(base, true, 3);
  const conUmbral1 = resumir(base, true, 1);
  assert.notEqual(conUmbral1, conUmbral3);
  assert.equal(conUmbral3.lowStockCount, 1);
  assert.equal(conUmbral1.lowStockCount, 0);
});

test("cambios en productos filtrados (inactivos) no invalidan la caché", () => {
  const resumir = crearResumidorProductosCacheado();
  const activo = producto({ id: "a", nombre: "Aretes" });
  const primera = resumir(
    [activo, producto({ id: "inactivo", activo: false, nombre: "Viejo" })],
    true,
  );
  const segunda = resumir(
    [activo, producto({ id: "inactivo", activo: false, nombre: "Otro" })],
    true,
  );

  assert.equal(segunda, primera);
  assert.deepEqual(
    segunda.productos.map((fila) => fila.id),
    ["a"],
  );
});

test("limpiar() descarta la entrada cacheada", () => {
  const resumir = crearResumidorProductosCacheado();
  const datos = [producto({ id: "a" })];
  const primera = resumir(datos, true);

  resumir.limpiar();

  const segunda = resumir(datos, true);
  assert.notEqual(segunda, primera);
});

test("sonProductosIguales compara por contenido (incluye arrays anidados)", () => {
  const a = [
    producto({ id: "a", etiquetas: ["nuevo"], imagenes: ["data:image/png;base64,AAA"] }),
    producto({ id: "b" }),
  ];
  const b = [
    producto({ id: "a", etiquetas: ["nuevo"], imagenes: ["data:image/png;base64,AAA"] }),
    producto({ id: "b" }),
  ];

  assert.equal(sonProductosIguales(a, b), true);
  assert.equal(sonProductosIguales(a, [a[0]!, producto({ id: "b", stock_actual: 1 })]), false);
  assert.equal(sonProductosIguales(a, [a[0]!]), false);
  assert.equal(
    sonProductosIguales(a, [
      producto({ id: "a", etiquetas: ["otra"], imagenes: ["data:image/png;base64,AAA"] }),
      producto({ id: "b" }),
    ]),
    false,
  );
});

/* -------------------------------------------------------------------------- */
/* Integración estática en useProductos                                        */
/* -------------------------------------------------------------------------- */

const useData = readFileSync(
  new URL("../src/hooks/useData.ts", import.meta.url),
  "utf8",
);

function bloqueUseProductos(): string {
  const inicio = useData.indexOf("export function useProductos():");
  const fin = useData.indexOf("export function useProductosPapelera", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró useProductos");
  return useData.slice(inicio, fin);
}

test("useProductos delega en el resumidor cacheado y mantiene el contrato", () => {
  const bloque = bloqueUseProductos();

  assert.match(bloque, /resumirProductosCacheado\(/);
  assert.match(bloque, /RESUMEN_PRODUCTOS_VACIO/);
  assert.match(bloque, /STOCK_BAJO_UMBRAL/);
  assert.match(bloque, /useDexieLiveQueryWithTimeout<ResumenProductosLocal>/);
  assert.match(bloque, /productos: resumen\.productos/);
  assert.match(bloque, /lowStockCount: resumen\.lowStockCount/);
  assert.match(bloque, /valorInventario: resumen\.valorInventario/);
  assert.match(bloque, /valorVentaInventario: resumen\.valorVentaInventario/);
  assert.match(bloque, /isLoading/);
  assert.match(bloque, /error: error\?\.message \?\? dbStatus\.error/);
});

test("el hook ya no ordena ni recalcula adentro de la consulta", () => {
  const bloque = bloqueUseProductos();

  assert.match(bloque, /db\.productos\.toArray\(\)/);
  assert.doesNotMatch(bloque, /productos\.sort\(/);
  assert.doesNotMatch(bloque, /localeCompare/);
  assert.doesNotMatch(bloque, /\.reduce\(/);
  assert.doesNotMatch(bloque, /productos\.filter\(/);
});

test("useData importa el resumidor puro", () => {
  assert.match(useData, /from "@\/lib\/productosResumen"/);
  assert.match(useData, /RESUMEN_PRODUCTOS_VACIO/);
  assert.match(useData, /resumirProductosCacheado/);
});

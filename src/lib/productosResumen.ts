/**
 * Resumen local del catálogo que expone `useProductos` (Tramo T4).
 *
 * Módulo puro (sin React, sin Dexie y sin alias de Next) para poder probarlo
 * con `node --test`. Mantiene la misma lógica que tenía el hook:
 *
 * - filtra productos inactivos y pausados por plan;
 * - ordena por nombre en español;
 * - a los no-admin les enmascara `precio_costo` a 0;
 * - cuenta stock bajo y valoriza el inventario (redondeo a 2 decimales).
 *
 * `crearResumidorProductosCacheado` evita repetir el ordenamiento y los
 * cálculos cuando la lectura de IndexedDB trae los mismos productos: compara
 * el contenido (más el rol y el umbral) y devuelve la MISMA referencia del
 * resumen anterior.
 */

import { redondear2 } from "./domain.ts";
import type { Producto } from "../types/models";

/** Mismo valor que `STOCK_BAJO_UMBRAL` (lib/constants); el llamador lo pasa. */
export const UMBRAL_STOCK_BAJO = 3;

export interface ResumenProductosLocal {
  productos: Producto[];
  lowStockCount: number;
  valorInventario: number;
  valorVentaInventario: number;
}

/** Mismo filtro que tenía `useProductos`: fuera inactivos y pausados por plan. */
export function esProductoDelListadoLocal(producto: Producto): boolean {
  return producto.activo !== false && producto.pausado_por_plan !== true;
}

/** Orden estable por nombre (es) sin mutar el arreglo recibido. */
export function ordenarProductosPorNombre(
  productos: readonly Producto[],
): Producto[] {
  return [...productos].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

function derivarResumen(
  activos: readonly Producto[],
  esAdmin: boolean,
  umbralStock: number,
): ResumenProductosLocal {
  const ordenados = ordenarProductosPorNombre(activos);

  // La UI de empleadas/revendedoras nunca recibe el costo real: se enmascara
  // en esta capa. El trigger F19 también impide que lo escriban.
  const productos = esAdmin
    ? ordenados
    : ordenados.map((producto) => ({ ...producto, precio_costo: 0 }));

  const lowStockCount = productos.filter(
    (producto) => producto.stock_actual <= umbralStock,
  ).length;
  const valorInventario = productos.reduce(
    (total, producto) => total + producto.precio_costo * producto.stock_actual,
    0,
  );
  const valorVentaInventario = productos.reduce(
    (total, producto) => total + producto.precio_venta * producto.stock_actual,
    0,
  );

  return {
    productos,
    lowStockCount,
    valorInventario: redondear2(valorInventario),
    valorVentaInventario: redondear2(valorVentaInventario),
  };
}

/** Deriva el resumen sin caché (función pura). */
export function resumirProductos(
  productos: readonly Producto[],
  esAdmin: boolean,
  umbralStock: number = UMBRAL_STOCK_BAJO,
): ResumenProductosLocal {
  return derivarResumen(
    productos.filter(esProductoDelListadoLocal),
    esAdmin,
    umbralStock,
  );
}

export interface ResumidorProductosCacheado {
  (
    productos: readonly Producto[],
    esAdmin: boolean,
    umbralStock?: number,
  ): ResumenProductosLocal;
  /** Descarta la entrada cacheada (útil en tests). */
  limpiar: () => void;
}

/**
 * Compara dos valores por contenido. Evita JSON.stringify: en modo local las
 * fotos pueden ser data URLs grandes y no queremos copiarlas en cada lectura.
 */
function mismoValor(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let indice = 0; indice < a.length; indice += 1) {
      if (!mismoValor(a[indice], b[indice])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const clavesA = Object.keys(objA);
  if (clavesA.length !== Object.keys(objB).length) return false;
  for (const clave of clavesA) {
    if (!Object.prototype.hasOwnProperty.call(objB, clave)) return false;
    if (!mismoValor(objA[clave], objB[clave])) return false;
  }
  return true;
}

/** ¿Los dos arreglos de productos tienen el mismo contenido en el mismo orden? */
export function sonProductosIguales(
  a: readonly Producto[],
  b: readonly Producto[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let indice = 0; indice < a.length; indice += 1) {
    if (!mismoValor(a[indice], b[indice])) return false;
  }
  return true;
}

/**
 * Crea un resumidor con caché de una sola entrada por contenido.
 *
 * Compara los productos ya filtrados (contenido, no identidad: Dexie devuelve
 * objetos nuevos en cada lectura) más el rol y el umbral. Si no cambiaron,
 * devuelve la MISMA referencia sin volver a ordenar ni sumar (y el
 * `useLiveQuery` no re-renderiza).
 */
export function crearResumidorProductosCacheado(): ResumidorProductosCacheado {
  let ultimosActivos: readonly Producto[] | null = null;
  let ultimoResumen: ResumenProductosLocal | null = null;
  let ultimoEsAdmin = false;
  let ultimoUmbral = UMBRAL_STOCK_BAJO;

  const resumir = ((
    productos: readonly Producto[],
    esAdmin: boolean,
    umbralStock: number = UMBRAL_STOCK_BAJO,
  ): ResumenProductosLocal => {
    const activos = productos.filter(esProductoDelListadoLocal);

    if (
      ultimoResumen !== null &&
      ultimosActivos !== null &&
      ultimoEsAdmin === esAdmin &&
      ultimoUmbral === umbralStock &&
      sonProductosIguales(ultimosActivos, activos)
    ) {
      return ultimoResumen;
    }

    const resumen = derivarResumen(activos, esAdmin, umbralStock);
    ultimosActivos = activos;
    ultimoResumen = resumen;
    ultimoEsAdmin = esAdmin;
    ultimoUmbral = umbralStock;
    return resumen;
  }) as ResumidorProductosCacheado;

  resumir.limpiar = () => {
    ultimosActivos = null;
    ultimoResumen = null;
  };

  return resumir;
}

/** Instancia compartida por los suscriptores de `useProductos`. */
export const resumirProductosCacheado = crearResumidorProductosCacheado();

/** Resumen vacío estable (evita crear un array nuevo en cada render). */
export const RESUMEN_PRODUCTOS_VACIO: ResumenProductosLocal = {
  productos: [],
  lowStockCount: 0,
  valorInventario: 0,
  valorVentaInventario: 0,
};

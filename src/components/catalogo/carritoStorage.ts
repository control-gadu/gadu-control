// Imports relativos con extensión `.ts`: se testea con node --test.
import type { ProductoCatalogo } from "../../lib/catalogo.ts";
import {
  MAX_CANTIDAD_ITEM,
  MAX_ITEMS_CARRITO,
  type ItemCarrito,
} from "./carrito.ts";

/**
 * Persistencia del carrito del catálogo (Fase 57 / P2).
 *
 * En `sessionStorage` se guardan **sólo `{ id, cantidad }`**, nunca precios: al
 * volver a la página se rehidrata contra el catálogo fresco, así no se muestran
 * valores viejos ni productos que ya no existen. El carrito es por pestaña y
 * por negocio.
 */

export interface RefCarrito {
  id: string;
  cantidad: number;
}

/** Subconjunto de `Storage` que usamos (inyectable en tests). */
export type AlmacenCarrito = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Clave por negocio (no se mezclan carritos de dos catálogos). */
export function claveCarrito(negocioId: string | null | undefined): string {
  return `pm:catalogo:carrito:${String(negocioId ?? "").trim()}`;
}

/** Normaliza el JSON guardado: ids válidos, cantidades 1..99, dedupe y tope. */
export function normalizarRefsCarrito(valor: unknown): RefCarrito[] {
  if (!Array.isArray(valor)) return [];

  const vistos = new Set<string>();
  const refs: RefCarrito[] = [];

  for (const item of valor) {
    if (!item || typeof item !== "object") continue;
    const fila = item as { id?: unknown; cantidad?: unknown };
    const id = String(fila.id ?? "").trim();
    if (!UUID.test(id) || vistos.has(id)) continue;

    const cantidad = Math.trunc(Number(fila.cantidad));
    if (!Number.isFinite(cantidad) || cantidad < 1) continue;

    vistos.add(id);
    refs.push({ id, cantidad: Math.min(MAX_CANTIDAD_ITEM, cantidad) });
    if (refs.length >= MAX_ITEMS_CARRITO) break;
  }

  return refs;
}

function almacenar(
  almacen?: AlmacenCarrito | null,
): AlmacenCarrito | null {
  if (almacen) return almacen;
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Lee los refs guardados (vacío si no hay, está roto o el storage falla). */
export function leerRefsCarrito(
  negocioId: string | null | undefined,
  almacen?: AlmacenCarrito | null,
): RefCarrito[] {
  const store = almacenar(almacen);
  if (!store) return [];
  try {
    return normalizarRefsCarrito(
      JSON.parse(store.getItem(claveCarrito(negocioId)) ?? "[]"),
    );
  } catch {
    return [];
  }
}

/**
 * Refs con los que se hidrata el carrito de la vidriera.
 *
 * Si el enlace trae un pedido explícito (`items=`), ese pedido manda sobre el
 * carrito que haya quedado en `sessionStorage` de una visita anterior. Sin
 * pedido explícito se conserva el comportamiento de siempre.
 */
export function refsInicialesCatalogo(
  negocioId: string | null | undefined,
  refsPedido?: readonly RefCarrito[] | null,
  almacen?: AlmacenCarrito | null,
): RefCarrito[] {
  if (refsPedido) return normalizarRefsCarrito(refsPedido);
  return leerRefsCarrito(negocioId, almacen);
}

/** Persiste los refs (silencioso si el navegador bloquea el storage). */
export function guardarRefsCarrito(
  negocioId: string | null | undefined,
  items: readonly ItemCarrito[],
  almacen?: AlmacenCarrito | null,
): void {
  const store = almacenar(almacen);
  if (!store) return;
  try {
    store.setItem(claveCarrito(negocioId), JSON.stringify(refsDeCarrito(items)));
  } catch {
    /* modo privado / storage lleno: el carrito sigue en memoria */
  }
}

/** Borra el carrito guardado de ese negocio. */
export function limpiarRefsCarrito(
  negocioId: string | null | undefined,
  almacen?: AlmacenCarrito | null,
): void {
  const store = almacenar(almacen);
  if (!store) return;
  try {
    store.removeItem(claveCarrito(negocioId));
  } catch {
    /* sin storage */
  }
}

/** Convierte el carrito a `{ id, cantidad }` para guardar. */
export function refsDeCarrito(items: readonly ItemCarrito[]): RefCarrito[] {
  return items
    .filter((item) => item.cantidad > 0)
    .map((item) => ({ id: item.producto.id, cantidad: item.cantidad }));
}

/**
 * Rehidrata los refs contra el catálogo **fresco**.
 *
 * Descarta productos que ya no existen o quedaron sin stock, y recorta la
 * cantidad al stock real (nunca muestra precios ni cantidades viejas).
 */
export function hidratarCarrito(
  refs: readonly RefCarrito[],
  productos: readonly ProductoCatalogo[],
): ItemCarrito[] {
  const porId = new Map(productos.map((producto) => [producto.id, producto]));
  const salida: ItemCarrito[] = [];

  for (const ref of refs) {
    const producto = porId.get(ref.id);
    if (!producto) continue;

    const stock = Math.trunc(Number(producto.stock_actual));
    if (!Number.isFinite(stock) || stock <= 0) continue;

    salida.push({
      producto,
      cantidad: Math.min(ref.cantidad, stock, MAX_CANTIDAD_ITEM),
    });
    if (salida.length >= MAX_ITEMS_CARRITO) break;
  }

  return salida;
}

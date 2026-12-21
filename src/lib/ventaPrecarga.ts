import { esUuid, precioParaVenta } from "./catalogo.ts";
import {
  estadoReserva,
  stockVisible,
  type MomentoReserva,
  type ReservaEncargo,
} from "./reservaEncargo.ts";

/**
 * Dependencias que necesita el deep link de `/ventas/nueva` antes de decidir el
 * paso inicial. Se separaron de la página para no bloquear la precarga de
 * productos esperando la lista de clientes (ni al revés).
 */
export interface DependenciasPrecargaVenta {
  clientes: boolean;
  productos: boolean;
  hay: boolean;
}

export function dependenciasPrecargaVenta({
  clienteIdUrl,
  productoIdUrl,
  cantidadItemsPrecargados,
}: {
  clienteIdUrl?: string | null;
  productoIdUrl?: string | null;
  cantidadItemsPrecargados?: number | null;
}): DependenciasPrecargaVenta {
  const clientes = Boolean(String(clienteIdUrl ?? "").trim());
  const productos =
    Boolean(String(productoIdUrl ?? "").trim()) ||
    Number(cantidadItemsPrecargados ?? 0) > 0;
  return { clientes, productos, hay: clientes || productos };
}

/* -------------------------------------------------------------------------- */
/* R1 — Parser de `?items=` y modelo puro de revisión previa                   */
/* -------------------------------------------------------------------------- */

export const MAX_ITEMS_PRECARGA = 20;
export const MAX_CANTIDAD_PRECARGA = 99;

export interface ItemPrecargaVenta {
  /** Sin variante de color: el deep link sólo transporta productoId + cantidad. */
  productoId: string;
  cantidad: number;
}

export interface ParseoItemsPrecarga {
  items: ItemPrecargaVenta[];
  /** Entradas con formato inválido (id no UUID, cantidad fuera de rango, etc.). */
  descartados: number;
  /** Entradas repetidas que se sumaron al producto existente. */
  duplicados: number;
  /** true si había más de `MAX_ITEMS_PRECARGA` productos distintos. */
  truncado: boolean;
}

const VACIO: ParseoItemsPrecarga = {
  items: [],
  descartados: 0,
  duplicados: 0,
  truncado: false,
};

function candidatoValido(item: ItemPrecargaVenta): boolean {
  return (
    esUuid(item?.productoId) &&
    Number.isInteger(item.cantidad) &&
    item.cantidad >= 1 &&
    item.cantidad <= MAX_CANTIDAD_PRECARGA
  );
}

/**
 * Sanea una lista ya separada de `{ productoId, cantidad }`:
 * - descarta inválidos;
 * - deduplica por producto sumando cantidades (tope 99);
 * - corta a 20 productos distintos.
 */
export function normalizarItemsPrecarga(
  items: readonly ItemPrecargaVenta[],
): ParseoItemsPrecarga {
  if (!Array.isArray(items) || items.length === 0) return { ...VACIO };

  const porId = new Map<string, number>();
  const orden: string[] = [];
  let descartados = 0;
  let duplicados = 0;
  let truncado = false;

  for (const item of items) {
    if (!item || !candidatoValido(item)) {
      descartados += 1;
      continue;
    }
    const id = item.productoId.trim().toLowerCase();
    const previa = porId.get(id);
    if (previa !== undefined) {
      duplicados += 1;
      porId.set(id, Math.min(MAX_CANTIDAD_PRECARGA, previa + item.cantidad));
      continue;
    }
    if (porId.size >= MAX_ITEMS_PRECARGA) {
      truncado = true;
      continue;
    }
    porId.set(id, item.cantidad);
    orden.push(id);
  }

  return {
    items: orden.map((id) => ({ productoId: id, cantidad: porId.get(id) ?? 0 })),
    descartados,
    duplicados,
    truncado,
  };
}

/**
 * Lee el parámetro `items=<uuid>:<qty>,…` de un deep link de venta.
 * No lanza: entradas rotas se cuentan en `descartados`.
 */
export function parsearItemsPrecarga(
  valor: string | null | undefined,
): ParseoItemsPrecarga {
  if (typeof valor !== "string" || !valor.trim()) return { ...VACIO };

  const candidatos: ItemPrecargaVenta[] = [];
  let descartados = 0;

  for (const parte of valor.split(",")) {
    const separador = parte.indexOf(":");
    if (separador <= 0) {
      descartados += 1;
      continue;
    }
    const id = parte.slice(0, separador).trim();
    const cantidadCruda = parte.slice(separador + 1).trim();
    if (!esUuid(id) || !/^\d+$/.test(cantidadCruda)) {
      descartados += 1;
      continue;
    }
    const cantidad = Number(cantidadCruda);
    if (cantidad < 1 || cantidad > MAX_CANTIDAD_PRECARGA) {
      descartados += 1;
      continue;
    }
    candidatos.push({ productoId: id, cantidad });
  }

  const resultado = normalizarItemsPrecarga(candidatos);
  return {
    ...resultado,
    descartados: resultado.descartados + descartados,
  };
}

export type EstadoLineaRevision =
  | "ok"
  | "ajustada"
  | "sin_stock"
  | "no_encontrado";

/** Datos mínimos de producto que necesita el cálculo de revisión. */
export interface ProductoRevision {
  id: string;
  nombre: string;
  stock_actual: number;
  precio_venta: number;
  precio_oferta?: number | null;
  precio_cuotas?: number | null;
  cantidad_cuotas?: number | null;
  ubicacion?: string | null;
}

export interface LineaRevisionPrecarga {
  productoId: string;
  /** Nombre del producto; `""` si no se encontró en el catálogo. */
  nombre: string;
  cantidadPedida: number;
  /** Unidades que se cargarían con "Cargar venta" según el stock visible. */
  cantidadAplicable: number;
  /** Precio de lista de contado (`precio_venta`). */
  precioVenta: number;
  /** Precio final resuelto (oferta propia o promo externa). */
  precioUnitario: number;
  /** true si `precioUnitario` es menor que el precio de venta. */
  esOferta: boolean;
  subtotal: number;
  stockVisible: number;
  reservado: number;
  /** R4-B1: ubicación/almacén interno del producto (null si no hay dato). */
  ubicacion: string | null;
  estado: EstadoLineaRevision;
}

export interface TotalesRevisionPrecarga {
  lineas: number;
  conAviso: number;
  unidadesPedidas: number;
  unidadesAplicables: number;
  subtotal: number;
}

export interface RevisionPrecargaVenta {
  lineas: LineaRevisionPrecarga[];
  totales: TotalesRevisionPrecarga;
  descartados: number;
  duplicados: number;
  truncado: boolean;
  /** true si hay al menos una línea con unidades aplicables o reservas. */
  hayParaCargar: boolean;
}

export interface EntradaRevisionPrecarga<
  T extends ProductoRevision = ProductoRevision,
> {
  /** El texto crudo de `?items=` o la lista ya parseada. */
  items: string | readonly ItemPrecargaVenta[];
  productos: readonly T[];
  reservas?: readonly ReservaEncargo[] | null;
  /**
   * Precio unitario vigente (por ejemplo oferta relámpago ya resuelta en la
   * página). Si falta o devuelve algo inválido, usa `precioParaVenta(producto)`.
   */
  precioUnitarioDe?: (producto: T) => number | null | undefined;
  ahora?: MomentoReserva;
}

function centavos(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

/**
 * Unidades que se van a cargar al pulsar "Cargar venta" teniendo en cuenta
 * stock visible + reservas vigentes del producto. Las reservas que cubren el
 * pedido se agregan a `reservasEnVenta` automáticamente (ver
 * `planificarCargaRevisionPrecarga`).
 */
export function cantidadCargableDeLinea(
  linea: Pick<
    LineaRevisionPrecarga,
    "cantidadPedida" | "stockVisible" | "reservado"
  >,
): number {
  const pedido = Math.max(0, Math.trunc(Number(linea.cantidadPedida) || 0));
  const visible = Math.max(0, Math.trunc(Number(linea.stockVisible) || 0));
  const reservado = Math.max(0, Math.trunc(Number(linea.reservado) || 0));
  return Math.min(pedido, visible + reservado, MAX_CANTIDAD_PRECARGA);
}

/**
 * Arma la vista previa de los productos de un enlace `?items=` SIN poblar el
 * carrito ni mutar productos/reservas:
 * - `cantidadAplicable = min(cantidadPedida, stockVisible, 99)`;
 * - estado `ok` / `ajustada` / `sin_stock` / `no_encontrado`;
 * - precio vigente (con `precioUnitarioDe` o `precio_oferta`) y subtotal;
 * - totales y avisos de parsing.
 */
export function armarRevisionPrecarga<T extends ProductoRevision>(
  entrada: EntradaRevisionPrecarga<T>,
): RevisionPrecargaVenta {
  const parseo =
    typeof entrada.items === "string" || entrada.items == null
      ? parsearItemsPrecarga(entrada.items as string | null | undefined)
      : normalizarItemsPrecarga(entrada.items);

  const productos = Array.isArray(entrada.productos) ? entrada.productos : [];
  const reservas = Array.isArray(entrada.reservas) ? entrada.reservas : [];
  const ahora = entrada.ahora ?? Date.now();

  const lineas: LineaRevisionPrecarga[] = parseo.items.map((item) => {
    const producto = productos.find((fila) => fila.id === item.productoId);
    if (!producto) {
      return {
        productoId: item.productoId,
        nombre: "",
        cantidadPedida: item.cantidad,
        cantidadAplicable: 0,
        precioVenta: 0,
        precioUnitario: 0,
        esOferta: false,
        subtotal: 0,
        stockVisible: 0,
        reservado: 0,
        ubicacion: null,
        estado: "no_encontrado",
      };
    }

    const visible = stockVisible(producto, reservas, ahora);
    let reservado = 0;
    for (const reserva of reservas) {
      if (!reserva || reserva.producto_id !== producto.id) continue;
      if (estadoReserva(reserva, ahora) !== "vigente") continue;
      const cantidad = Number(reserva.cantidad);
      if (Number.isFinite(cantidad) && cantidad > 0) {
        reservado += Math.trunc(cantidad);
      }
    }

    const precioVenta = Number.isFinite(Number(producto.precio_venta))
      ? Math.max(0, Number(producto.precio_venta))
      : 0;
    const precioBase = precioParaVenta(producto);
    const resuelto = entrada.precioUnitarioDe?.(producto);
    const precioUnitario =
      typeof resuelto === "number" && Number.isFinite(resuelto) && resuelto > 0
        ? resuelto
        : precioBase;

    const cantidadAplicable = Math.min(
      item.cantidad,
      Math.max(0, Math.trunc(visible)),
      MAX_CANTIDAD_PRECARGA,
    );
    const estado: EstadoLineaRevision =
      visible <= 0
        ? "sin_stock"
        : cantidadAplicable < item.cantidad
          ? "ajustada"
          : "ok";
    const ubicacion =
      typeof producto.ubicacion === "string" && producto.ubicacion.trim()
        ? producto.ubicacion.trim()
        : null;

    return {
      productoId: item.productoId,
      nombre: producto.nombre,
      cantidadPedida: item.cantidad,
      cantidadAplicable,
      precioVenta,
      precioUnitario,
      esOferta: precioUnitario > 0 && precioVenta > precioUnitario,
      subtotal: centavos(precioUnitario * cantidadAplicable),
      stockVisible: Math.max(0, Math.trunc(visible)),
      reservado,
      ubicacion,
      estado,
    };
  });

  const totales: TotalesRevisionPrecarga = {
    lineas: lineas.length,
    conAviso: lineas.filter((linea) => linea.estado !== "ok").length,
    unidadesPedidas: lineas.reduce(
      (total, linea) => total + linea.cantidadPedida,
      0,
    ),
    unidadesAplicables: lineas.reduce(
      (total, linea) => total + linea.cantidadAplicable,
      0,
    ),
    subtotal: centavos(
      lineas.reduce((total, linea) => total + linea.subtotal, 0),
    ),
  };

  return {
    lineas,
    totales,
    descartados: parseo.descartados,
    duplicados: parseo.duplicados,
    truncado: parseo.truncado,
    hayParaCargar: lineas.some(
      (linea) =>
        linea.estado !== "no_encontrado" &&
        cantidadCargableDeLinea(linea) > 0,
    ),
  };
}

export interface ItemCargaRevisionPrecarga {
  productoId: string;
  cantidad: number;
  /** Reservas vigentes que se usan para cubrir el faltante de esta fila. */
  reservasIds: string[];
}

export interface PlanCargaRevisionPrecarga {
  items: ItemCargaRevisionPrecarga[];
  /** IDs que deben agregarse a `reservasEnVenta` antes de confirmar la venta. */
  reservasEnVenta: string[];
}

/**
 * R3 — "Reservar → Cargar venta".
 *
 * Para cada fila toma el stock visible y, si no alcanza para la cantidad
 * pedida, suma reservas VIGENTES de ese producto (primero las que vencen
 * antes). Devuelve las cantidades a cargar y los IDs que el llamador debe
 * agregar a `reservasEnVenta`: al confirmar, esas reservas se convierten en
 * venta y dejan de restar stock visible (sin doble descuento).
 *
 * No muta las reservas ni las filas.
 */
export function planificarCargaRevisionPrecarga({
  lineas,
  reservas = [],
  ahora = Date.now(),
}: {
  lineas: readonly LineaRevisionPrecarga[];
  reservas?: readonly ReservaEncargo[] | null;
  ahora?: MomentoReserva;
}): PlanCargaRevisionPrecarga {
  const lista = Array.isArray(lineas) ? lineas : [];
  const vigentes = (Array.isArray(reservas) ? reservas : []).filter(
    (reserva) =>
      reserva !== null &&
      typeof reserva === "object" &&
      estadoReserva(reserva, ahora) === "vigente",
  );

  const usadas = new Set<string>();
  const items: ItemCargaRevisionPrecarga[] = [];

  for (const linea of lista) {
    if (!linea || linea.estado === "no_encontrado") continue;
    const pedido = Math.min(
      Math.max(0, Math.trunc(linea.cantidadPedida)),
      MAX_CANTIDAD_PRECARGA,
    );
    if (pedido <= 0) continue;

    let disponible = Math.max(0, Math.trunc(linea.stockVisible));
    const ids: string[] = [];

    if (disponible < pedido) {
      const candidatas = vigentes
        .filter((reserva) => reserva.producto_id === linea.productoId)
        .sort((a, b) => {
          const va = Date.parse(a.vence_en);
          const vb = Date.parse(b.vence_en);
          return (
            (Number.isFinite(va) ? va : Number.MAX_SAFE_INTEGER) -
            (Number.isFinite(vb) ? vb : Number.MAX_SAFE_INTEGER)
          );
        });

      for (const reserva of candidatas) {
        if (disponible >= pedido) break;
        if (usadas.has(reserva.id)) continue;
        const cantidad = Math.max(
          0,
          Math.trunc(Number(reserva.cantidad) || 0),
        );
        if (cantidad <= 0) continue;
        ids.push(reserva.id);
        usadas.add(reserva.id);
        disponible += cantidad;
      }
    }

    const cantidad = Math.min(pedido, disponible, MAX_CANTIDAD_PRECARGA);
    if (cantidad > 0) {
      items.push({ productoId: linea.productoId, cantidad, reservasIds: ids });
    }
  }

  return { items, reservasEnVenta: Array.from(usadas) };
}

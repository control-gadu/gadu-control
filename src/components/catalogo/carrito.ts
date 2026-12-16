// Imports relativos con extensión `.ts`: este módulo se testea con node --test
// (no resuelve el alias `@/`).
import {
  precioCatalogo,
  preciosProducto,
  textoCuotas,
  type NegocioCatalogo,
  type ProductoCatalogo,
} from "../../lib/catalogo.ts";
import type { Moneda } from "../../lib/monedas.ts";
import {
  bloqueDatosComprador,
  type DatosComprador,
} from "../../lib/comprador.ts";

/**
 * Carrito y consulta del catálogo público (Fase 51 / E3-E4).
 *
 * El catálogo NO vende ni cobra: arma una consulta con los productos elegidos y
 * la manda por WhatsApp a la vendedora (o al negocio). Todo vive en memoria:
 * no se guarda nada del carrito entre visitas para no mostrar precios viejos.
 */

export interface ItemCarrito {
  producto: ProductoCatalogo;
  cantidad: number;
}

/** Tope de productos distintos en el carrito (mantiene el mensaje corto). */
export const MAX_ITEMS_CARRITO = 20;
/** Tope por producto (además del stock real). */
export const MAX_CANTIDAD_ITEM = 99;
/** Texto de consulta obligatorio. */
export const MIN_CONSULTA = 10;
export const MAX_CONSULTA = 500;
/** Favoritos guardados en el dispositivo. */
export const MAX_FAVORITOS = 50;

const CLAVE_FAVORITOS = "pm:catalogo:favoritos";

/** Stock disponible de un producto (0 si el dato es inválido). */
function stockDe(producto: ProductoCatalogo): number {
  const stock = Number(producto.stock_actual);
  if (!Number.isFinite(stock)) return 0;
  return Math.max(0, Math.trunc(stock));
}

/** Tope real por ítem: stock y tope duro. */
function topeItem(producto: ProductoCatalogo): number {
  return Math.min(MAX_CANTIDAD_ITEM, stockDe(producto));
}

/** ¿El producto se puede agregar? (stock > 0) */
export function sePuedeAgregar(producto: ProductoCatalogo): boolean {
  return stockDe(producto) > 0;
}

/**
 * Agrega un producto (o suma cantidad). Nunca supera stock ni topes.
 * Devuelve la misma lista si no hubo cambios.
 */
export function agregarAlCarrito(
  items: readonly ItemCarrito[],
  producto: ProductoCatalogo,
  cantidad = 1,
): ItemCarrito[] {
  if (!sePuedeAgregar(producto)) return [...items];

  const suma = Math.max(1, Math.trunc(Number.isFinite(cantidad) ? cantidad : 1));
  const existente = items.find((item) => item.producto.id === producto.id);

  if (existente) {
    const nueva = Math.min(topeItem(producto), existente.cantidad + suma);
    if (nueva === existente.cantidad) return [...items];
    return items.map((item) =>
      item.producto.id === producto.id ? { ...item, cantidad: nueva } : item,
    );
  }

  if (items.length >= MAX_ITEMS_CARRITO) return [...items];

  return [...items, { producto, cantidad: Math.min(suma, topeItem(producto)) }];
}

/** Fija la cantidad de un ítem (1..stock); devuelve la lista sin cambios si no existe. */
export function ajustarCantidad(
  items: readonly ItemCarrito[],
  productoId: string,
  cantidad: number,
): ItemCarrito[] {
  return items.map((item) => {
    if (item.producto.id !== productoId) return item;
    const tope = topeItem(item.producto);
    const pedida = Math.trunc(Number.isFinite(cantidad) ? cantidad : 1);
    return { ...item, cantidad: Math.min(tope, Math.max(1, pedida)) };
  });
}

/** Quita un producto del carrito. */
export function quitarDelCarrito(
  items: readonly ItemCarrito[],
  productoId: string,
): ItemCarrito[] {
  return items.filter((item) => item.producto.id !== productoId);
}

/**
 * Resta una unidad desde la tarjeta. Si era la última, quita el producto:
 * así un toque accidental se deshace sin abrir "Tu consulta".
 */
export function restarUnaUnidad(
  items: readonly ItemCarrito[],
  productoId: string,
): ItemCarrito[] {
  const actual = items.find((item) => item.producto.id === productoId);
  if (!actual) return [...items];
  if (actual.cantidad <= 1) return quitarDelCarrito(items, productoId);
  return ajustarCantidad(items, productoId, actual.cantidad - 1);
}

export interface ResumenCarrito {
  /** Productos distintos. */
  items: number;
  /** Suma de cantidades. */
  unidades: number;
  /** Total a precio de contado vigente (con oferta si corresponde). */
  totalContado: number;
  /** Total del plan en cuotas (los productos sin plan usan su contado). */
  totalCuotas: number;
  /** Total según la modalidad elegida. */
  total: number;
  /** ¿Hay al menos un producto con plan en cuotas? */
  conPlan: boolean;
}

/**
 * Calcula los parámetros de plan para el link de venta.
 * Devuelve null si la modalidad es "contado" o no hay plan válido.
 *
 * IMPORTANTE: Si hay múltiples productos con planes diferentes, usamos el plan
 * del PRIMER producto con plan (consistente con el flujo actual de "usar el plan
 * del primer producto que tenga uno" en la UI de carrito).
 *
 * @param items - Lista de items del carrito
 * @param modalidad - "contado" o "cuotas"
 * @returns Objeto con cuotas y monto, o null si no aplica
 */
export function parametrosPlanParaVenta(
  items: readonly ItemCarrito[],
  modalidad: ModalidadCarrito = "contado",
): { cuotas: number; monto: number } | null {
  if (modalidad !== "cuotas") return null;
  const resumen = resumenCarrito(items, modalidad);
  if (!resumen.conPlan || resumen.totalCuotas <= 0) return null;

  // Buscar el primer producto con plan válido para derivar cuotas y monto
  for (const item of items) {
    const cantidad = item.cantidad;
    if ( cantidad <= 0) continue;
    const precio = preciosProducto(item.producto);
    if (precio.cantidadCuotas && precio.cuotas && precio.valorCuota > 0) {
      // Usamos el plan del primer producto con plan válido
      const cuotas = Math.max(1, Math.min(48, precio.cantidadCuotas));
      const monto = Math.round((precio.cuotas * cantidad) / cuotas * 100) / 100;
      return { cuotas, monto };
    }
  }

  return null;
}

/** Modalidad de la consulta (Fase 57 / P3). */
export type ModalidadCarrito = "contado" | "cuotas";

/** ¿Algún producto del carrito tiene plan en cuotas? */
export function hayPlanEnCarrito(items: readonly ItemCarrito[]): boolean {
  return items.some(
    (item) =>
      item.cantidad > 0 &&
      typeof preciosProducto(item.producto).cuotas === "number" &&
      (preciosProducto(item.producto).cuotas ?? 0) > 0,
  );
}

/** Totales del carrito (contado vigente y plan en cuotas). */
export function resumenCarrito(
  items: readonly ItemCarrito[],
  modalidad: ModalidadCarrito = "contado",
): ResumenCarrito {
  let unidades = 0;
  let totalContado = 0;
  let totalCuotas = 0;

  for (const item of items) {
    const cantidad = Math.max(0, Math.trunc(Number(item.cantidad) || 0));
    if (cantidad === 0) continue;
    const precio = preciosProducto(item.producto);
    unidades += cantidad;
    totalContado += precio.contadoVigente * cantidad;
    totalCuotas += (precio.cuotas ?? precio.contadoVigente) * cantidad;
  }

  const redondear = (valor: number) => Math.round(valor * 100) / 100;
  const contado = redondear(totalContado);
  const cuotas = redondear(totalCuotas);

  return {
    items: items.filter((item) => item.cantidad > 0).length,
    unidades,
    totalContado: contado,
    totalCuotas: cuotas,
    total: modalidad === "cuotas" && hayPlanEnCarrito(items) ? cuotas : contado,
    conPlan: hayPlanEnCarrito(items),
  };
}

/* -------------------------------------------------------------------------- */
/* Consulta obligatoria                                                       */
/* -------------------------------------------------------------------------- */

export type ValidacionConsulta =
  | { ok: true; texto: string }
  | { ok: false; error: string };

/**
 * Valida el texto de la consulta.
 *
 * Texto opcional (sin mínimo), máx. 500, sin caracteres de control (se permite salto
 * de línea) y sin espacios repetidos al principio/final.
 */
export function validarConsulta(texto: string | null | undefined): ValidacionConsulta {
  const crudo = String(texto ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  if (crudo.length > MAX_CONSULTA) {
    return { ok: false, error: `La consulta no puede superar los ${MAX_CONSULTA} caracteres.` };
  }
  return { ok: true, texto: crudo };
}

/**
 * Mensaje estructurado para WhatsApp: saludo, lista con cantidades y subtotal,
 * total, la consulta y el link del catálogo.
 */
export function mensajeConsultaCatalogo(opciones: {
  items: readonly ItemCarrito[];
  consulta: string;
  negocio: Pick<NegocioCatalogo, "nombre_negocio" | "slug">;
  vendedor?: { nombre?: string | null } | null;
  /** Fase 54: nombre de la empleada que compartió el link (referencia interna). */
  referenciaInterna?: string | null;
  /** Fase 57: modalidad consultada (contado o plan en cuotas). */
  modalidad?: ModalidadCarrito;
  /** Link del catálogo (opcional para no saturar el mensaje). */
  url?: string | null;
  /** B3: link directo para que la dueña/revendedora cargue la venta. */
  urlVenta?: string | null;
  /** Fase 85: moneda del negocio para los importes del mensaje. */
  moneda?: Moneda | null;
  /** Datos opcionales del comprador que el vendedor podrá extraer/pegar. */
  comprador?: Partial<DatosComprador> | null;
}): string {
  const { items, negocio, vendedor, url } = opciones;
  const moneda = opciones.moneda ?? "ARS";
  const validacion = validarConsulta(opciones.consulta);
  const consulta = validacion.ok ? validacion.texto : "";
  const modalidad = opciones.modalidad === "cuotas" ? "cuotas" : "contado";
  const resumen = resumenCarrito(items, modalidad);

  const nombre = (vendedor?.nombre ?? "").trim() || (negocio.nombre_negocio ?? "").trim();
  const saludo = nombre ? `¡Hola ${nombre}!` : "¡Hola!";

  const lineas = items
    .filter((item) => item.cantidad > 0)
    .map((item) => {
      const nombreProducto = String(item.producto.nombre ?? "").trim().slice(0, 80);
      const precio = preciosProducto(item.producto);
      const unitario =
        modalidad === "cuotas" && precio.cuotas ? precio.cuotas : precio.contadoVigente;
      const subtotal = unitario * item.cantidad;
      const resumenItem =
        precio.cuotas && precio.cantidadCuotas
          ? textoCuotas(precio.cuotas, precio.cantidadCuotas, moneda)
          : precio.resumenCuotas;
      const detalleCuotas =
        modalidad === "cuotas" && resumenItem ? ` (${resumenItem})` : "";
      return `• ${item.cantidad} × ${nombreProducto} — ${precioCatalogo(subtotal, moneda)}${detalleCuotas}`;
    });

  const partes = [
    `${saludo} Quiero hacer una consulta sobre estos productos del catálogo:`,
    "",
    ...lineas,
    "",
    modalidad === "cuotas"
      ? `Modalidad: En cuotas${resumen.conPlan ? "" : " (sin plan cargado: se consulta contado)"}`
      : "Modalidad: Contado",
    modalidad === "cuotas" && resumen.conPlan
      ? `Total en cuotas: ${precioCatalogo(resumen.totalCuotas, moneda)}`
      : `Total (contado): ${precioCatalogo(resumen.totalContado, moneda)}`,
  ];

  if (consulta) {
    partes.push("", `Mi consulta: «${consulta}»`);
  }

  const bloqueComprador = bloqueDatosComprador(opciones.comprador);
  if (bloqueComprador) partes.push("", bloqueComprador);

  const interna = String(opciones.referenciaInterna ?? "").trim();
  if (interna) {
    partes.push("", `Link de: ${interna}`);
  }

  const venta = String(opciones.urlVenta ?? "").trim();
  if (venta) {
    partes.push("", `Para cargar la venta: ${venta}`);
  }

  return partes.join("\n");
}

/* -------------------------------------------------------------------------- */
/* Escasez real, relacionados y favoritos                                     */
/* -------------------------------------------------------------------------- */

/**
 * Aviso de escasez con stock real (nunca inventado).
 *
 * `null` cuando hay 4 o más unidades (no se muestra nada).
 */
export function textoEscasez(stock: number): string | null {
  const unidades = Number.isFinite(stock) ? Math.max(0, Math.trunc(stock)) : 0;
  if (unidades === 0) return null;
  if (unidades === 1) return "¡Última unidad!";
  if (unidades <= 3) return `¡Quedan ${unidades}!`;
  return null;
}

/** Clave de categoría para comparar sin acentos ni mayúsculas. */
function claveCategoria(valor: string | null | undefined): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Productos relacionados: misma categoría, con stock, sin el actual.
 *
 * Ordena por precio de contado ascendente (opciones más accesibles primero) y
 * corta en `limite`. Sin categoría o sin coincidencias, devuelve `[]`.
 */
export function relacionadosDe(
  productos: readonly ProductoCatalogo[],
  actual: ProductoCatalogo,
  limite = 4,
): ProductoCatalogo[] {
  const categoria = claveCategoria(actual.categoria);
  if (!categoria) return [];

  const tope = Number.isFinite(limite) && limite > 0 ? Math.trunc(limite) : 4;

  return productos
    .filter(
      (producto) =>
        producto.id !== actual.id &&
        stockDe(producto) > 0 &&
        claveCategoria(producto.categoria) === categoria,
    )
    .sort(
      (a, b) =>
        preciosProducto(a).contadoVigente - preciosProducto(b).contadoVigente ||
        String(a.nombre).localeCompare(String(b.nombre), "es"),
    )
    .slice(0, tope);
}

/** Normaliza la lista de favoritos (dedupe, ids válidos, tope). */
export function normalizarFavoritos(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  const vistos = new Set<string>();
  const ids: string[] = [];

  for (const item of valor) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (!id || id.length > 100) continue;
    if (vistos.has(id)) continue;
    vistos.add(id);
    ids.push(id);
    if (ids.length >= MAX_FAVORITOS) break;
  }

  return ids;
}

/** Agrega o quita un id de favoritos. */
export function alternarFavorito(
  favoritos: readonly string[],
  productoId: string,
): string[] {
  const id = String(productoId ?? "").trim();
  if (!id) return [...favoritos];
  return favoritos.includes(id)
    ? favoritos.filter((favorito) => favorito !== id)
    : normalizarFavoritos([id, ...favoritos]);
}

/** Lee los favoritos del dispositivo (nunca rompe si `localStorage` falla). */
export function leerFavoritos(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return normalizarFavoritos(
      JSON.parse(window.localStorage.getItem(CLAVE_FAVORITOS) ?? "[]"),
    );
  } catch {
    return [];
  }
}

/** Persiste los favoritos (silencioso si el navegador los bloquea). */
export function guardarFavoritos(favoritos: readonly string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      CLAVE_FAVORITOS,
      JSON.stringify(normalizarFavoritos(favoritos)),
    );
  } catch {
    /* modo privado / storage lleno: los favoritos quedan en memoria */
  }
}

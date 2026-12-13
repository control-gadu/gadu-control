// Imports relativos con extensión `.ts`: este módulo se testea con node --test
// (no resuelve el alias `@/`).
import {
  filtrarPorPromocion,
  type FiltroPromocion,
  type ProductoCatalogo,
} from "../../lib/catalogo.ts";

/**
 * Filtros rápidos del catálogo público (Fase 50).
 *
 * Los chips filtran por etiquetas comerciales. La mayoría de los catálogos
 * importados no las tiene, así que sin conteos los botones parecían rotos:
 * se tocaba "Novedades" y la grilla quedaba vacía sin explicación.
 *
 * Acá se calculan los conteos (sobre lo visible), y el texto del estado vacío
 * para que la clienta entienda que ese filtro depende de una etiqueta.
 */

export interface FiltroRapido {
  valor: FiltroPromocion | null;
  etiqueta: string;
}

/** Orden de los chips en la vidriera. */
export const FILTROS_RAPIDOS: readonly FiltroRapido[] = [
  { valor: null, etiqueta: "Todas" },
  { valor: "ofertas", etiqueta: "Ofertas" },
  { valor: "novedades", etiqueta: "Novedades" },
  { valor: "vendidos", etiqueta: "Más vendidos" },
  { valor: "temporada", etiqueta: "Nueva temporada" },
];

/** Etiqueta comercial que exige cada filtro (para el estado vacío). */
export const ETIQUETA_DEL_FILTRO: Record<FiltroPromocion, string> = {
  ofertas: "Oferta",
  novedades: "Nuevo",
  vendidos: "Más vendido",
  temporada: "Nueva temporada",
};

export interface ConteoFiltro extends FiltroRapido {
  cantidad: number;
}

/**
 * Chips que vale la pena mostrar: sin "Todas" (se usa el botón de limpiar),
 * sin etiquetas con 0 productos y conservando el filtro activo aunque haya
 * quedado en 0 para poder desactivarlo.
 */
export function filtrosVisibles(
  conteos: readonly ConteoFiltro[],
  activo: FiltroPromocion | null,
): ConteoFiltro[] {
  return conteos.filter(
    (filtro) =>
      filtro.valor !== null &&
      (filtro.cantidad > 0 || filtro.valor === activo),
  );
}

/** Productos que la grilla puede mostrar (stock > 0), sin ordenar. */
function baseVisible(
  productos: readonly ProductoCatalogo[],
): ProductoCatalogo[] {
  return productos.filter(
    (producto) =>
      Number.isFinite(producto.stock_actual) && producto.stock_actual > 0,
  );
}

/**
 * Cuántos productos vería cada chip.
 *
 * Se calcula sobre los productos visibles (stock > 0): los agotados nunca
 * aparecen en la grilla, así que no deben inflar el conteo.
 */
export function conteosPorFiltro(
  productos: readonly ProductoCatalogo[],
): ConteoFiltro[] {
  const base = baseVisible(productos);

  return FILTROS_RAPIDOS.map((filtro) => ({
    ...filtro,
    cantidad: filtrarPorPromocion(base, filtro.valor).length,
  }));
}

export interface TextoVacioFiltro {
  titulo: string;
  detalle: string;
}

/**
 * Mensaje cuando un chip deja la grilla vacía.
 *
 * `null` para "Todas" (ese caso lo resuelve la búsqueda/categoría). El detalle
 * siempre nombra la etiqueta comercial, que es la pista que falta hoy.
 */
export function textoVacioFiltro(
  filtro: FiltroPromocion | null | undefined,
): TextoVacioFiltro | null {
  if (!filtro) return null;

  const etiqueta = ETIQUETA_DEL_FILTRO[filtro];

  if (filtro === "ofertas") {
    return {
      titulo: "No hay productos en oferta",
      detalle:
        "Acá aparecen los productos con la etiqueta «Oferta» o con un precio de oferta cargado.",
    };
  }
  if (filtro === "novedades") {
    return {
      titulo: "Todavía no hay novedades",
      detalle: `Acá aparecen los productos marcados con «${etiqueta}» o «Nueva temporada» desde el panel de productos.`,
    };
  }
  if (filtro === "vendidos") {
    return {
      titulo: "Todavía no hay más vendidos",
      detalle: `Acá aparecen los productos marcados con la etiqueta «${etiqueta}» desde el panel de productos.`,
    };
  }
  return {
    titulo: "No hay productos de nueva temporada",
    detalle: `Acá aparecen los productos marcados con la etiqueta «${etiqueta}» desde el panel de productos.`,
  };
}

/**
 * Clasificación pura del catálogo para la papelera.
 *
 * La papelera NO es lo mismo que "oculto" ni que "pausado por plan":
 * - visible/oculto: el producto sigue activo (oculto afecta solo al catálogo público);
 * - pausado por plan: activo=false + pausado_por_plan=true;
 * - papelera: activo=false + pausado_por_plan !== true.
 *
 * No toca React, Dexie ni Supabase para poder testearlo con node --test.
 */

export interface ProductoClasificable {
  activo?: boolean | null;
  pausado_por_plan?: boolean | null;
  /** No cambia la clasificación de papelera; se documenta para no confundirlos. */
  oculto?: boolean | null;
}

export type EstadoProductoCatalogo = "activo" | "papelera" | "pausado_plan";

/** Clasifica el producto sin confundir papelera con pausados u ocultos. */
export function estadoProductoCatalogo(
  producto: ProductoClasificable | null | undefined,
): EstadoProductoCatalogo {
  if (producto?.pausado_por_plan === true) return "pausado_plan";
  if (producto?.activo === false) return "papelera";
  return "activo";
}

/** ¿Es un producto dado de baja que está en la papelera? */
export function esProductoEnPapelera(
  producto: ProductoClasificable | null | undefined,
): boolean {
  return estadoProductoCatalogo(producto) === "papelera";
}

/** Filtra solo los productos de la papelera, preservando el tipo original. */
export function filtrarProductosPapelera<T extends ProductoClasificable>(
  productos: readonly T[],
): T[] {
  return productos.filter((producto) => esProductoEnPapelera(producto));
}

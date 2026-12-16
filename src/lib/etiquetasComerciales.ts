import {
  ETIQUETAS_PRODUCTO,
  normalizarEtiquetas,
} from "./catalogo.ts";

/**
 * Helpers puros para las etiquetas comerciales compartidas entre negocios.
 *
 * La fuente de los sellos sigue siendo `productos.etiquetas`: acá sólo se
 * limpian y ordenan las sugerencias que llegan del catálogo global y de los
 * productos ya cargados en el dispositivo.
 */

const BASE = new Set<string>(ETIQUETAS_PRODUCTO);

function esSugerible(etiqueta: string): boolean {
  return !BASE.has(etiqueta) && !etiqueta.startsWith("ocasion:");
}

/** Normaliza, descarta base/internas, deduplica y ordena etiquetas sugeridas. */
export function normalizarSugerenciasEtiquetas(valores: unknown): string[] {
  if (!Array.isArray(valores)) return [];
  return [...new Set(normalizarEtiquetas(valores))]
    .filter(esSugerible)
    .sort((a, b) => a.localeCompare(b, "es"));
}

/**
 * Sugerencias visibles para el editor:
 * - no repite etiquetas ya elegidas;
 * - filtra por el texto que se está escribiendo;
 * - deja primero las etiquetas del negocio y después las compartidas.
 */
export function combinarSugerenciasEtiquetas(
  sugeridas: readonly unknown[],
  seleccionadas: readonly string[],
  filtro = "",
): string[] {
  const elegidas = new Set(normalizarEtiquetas(seleccionadas));
  const buscado = String(filtro ?? "").trim().toLowerCase();
  return normalizarSugerenciasEtiquetas(sugeridas).filter((etiqueta) => {
    if (elegidas.has(etiqueta)) return false;
    return !buscado || etiqueta.includes(buscado);
  });
}

/**
 * Etiquetas libres ya usadas por los productos visibles en el dispositivo.
 * Sirven como respaldo cuando no hay red o la migración aún no está aplicada.
 */
export function etiquetasSugeridasDeProductos(
  productos: readonly { etiquetas?: readonly string[] | null }[],
): string[] {
  const usadas: string[] = [];
  for (const producto of productos) {
    if (Array.isArray(producto.etiquetas)) usadas.push(...producto.etiquetas);
  }
  return normalizarSugerenciasEtiquetas(usadas);
}

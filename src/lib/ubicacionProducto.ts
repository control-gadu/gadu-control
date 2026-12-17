/** R4-B2: tope del texto libre de ubicación/almacén de un producto. */
export const UBICACION_PRODUCTO_MAX_LONGITUD = 80;

/**
 * Normaliza el texto de ubicación antes de guardarlo:
 * - recorta espacios de los extremos;
 * - vacío, `null` o `undefined` se guardan como `null` (sin ubicación);
 * - corta a `UBICACION_PRODUCTO_MAX_LONGITUD` caracteres.
 *
 * Es una función pura para poder probarla con `node --test`.
 */
export function normalizarUbicacionProducto(
  ubicacion: string | null | undefined,
): string | null {
  if (typeof ubicacion !== "string") return null;
  const limpio = ubicacion.trim();
  if (!limpio) return null;
  const recortado = limpio
    .slice(0, UBICACION_PRODUCTO_MAX_LONGITUD)
    .trim();
  return recortado || null;
}

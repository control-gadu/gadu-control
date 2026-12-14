import { formatDateShort, formatDateTime } from "./format.ts";

/**
 * Indicadores livianos de la tarjeta de producto.
 *
 * `costoFaltante` es la única puerta para la alerta amarilla: si el usuario no
 * es dueña/admin siempre devuelve false, aunque el valor local sea 0.
 */

export interface ProductoCosto {
  precio_costo?: number | string | null;
}

/** ¿Falta el costo cargado? Solo puede ser true para dueña/admin. */
export function costoFaltante(
  producto: ProductoCosto | null | undefined,
  esAdmin: boolean,
): boolean {
  if (!esAdmin) return false;
  const valor = producto?.precio_costo;
  if (valor === null || valor === undefined) return true;
  if (typeof valor === "string" && valor.trim() === "") return true;
  const numero = Number(valor);
  return !Number.isFinite(numero) || numero <= 0;
}

export interface ProductoConFecha {
  updated_at?: string | null;
  created_at?: string | null;
}

/** Fecha ISO efectiva: `updated_at`, con fallback a `created_at`. */
export function fechaActualizacion(
  producto: ProductoConFecha | null | undefined,
): string | null {
  const candidatos = [producto?.updated_at, producto?.created_at];
  for (const candidato of candidatos) {
    const valor = String(candidato ?? "").trim();
    if (!valor) continue;
    const fecha = new Date(valor);
    if (!Number.isNaN(fecha.getTime())) return fecha.toISOString();
  }
  return null;
}

/** Texto relativo liviano para la tarjeta; no hace consultas. */
export function textoActualizacion(
  producto: ProductoConFecha | null | undefined,
  ahora: number = Date.now(),
): string {
  const iso = fechaActualizacion(producto);
  if (!iso) return "Sin fecha de actualización";

  const ms = new Date(iso).getTime();
  const diferencia = Math.max(0, ahora - ms);
  if (diferencia < 60_000) return "Actualizado recién";
  if (diferencia < 3_600_000) {
    const minutos = Math.floor(diferencia / 60_000);
    return `Actualizado hace ${minutos} min`;
  }
  if (diferencia < 86_400_000) {
    const horas = Math.floor(diferencia / 3_600_000);
    return `Actualizado hace ${horas} h`;
  }
  if (diferencia < 30 * 86_400_000) {
    const dias = Math.floor(diferencia / 86_400_000);
    return `Actualizado hace ${dias} día${dias === 1 ? "" : "s"}`;
  }
  return `Actualizado ${formatDateShort(iso)}`;
}

/** Fecha/hora completa para el atributo `title` de la tarjeta. */
export function tituloActualizacion(
  producto: ProductoConFecha | null | undefined,
): string {
  const iso = fechaActualizacion(producto);
  return iso ? formatDateTime(iso) : "Sin fecha de actualización";
}

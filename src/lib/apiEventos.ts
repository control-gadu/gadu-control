import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Utilidades compartidas por las rutas de eventos promocionales.
 *
 * La API usa el service role, así que estas validaciones son la última barrera
 * para no mezclar negocios ni permitir mass assignment.
 */

export const CABECERAS_PRIVADAS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

/** Campos que el panel puede editar. El resto se ignora explícitamente. */
export const CAMPOS_EVENTO_EDITABLES = [
  "nombre",
  "tipo",
  "fecha_inicio",
  "fecha_fin",
  "porcentaje_descuento",
  "mensaje",
] as const;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ProductoEventoInput {
  producto_id: string;
  precio_promocional: number | null;
}

/**
 * Normaliza el array `productos` del body.
 * Devuelve `null` si la forma es inválida; `[]` si no se envió.
 */
export function productosDeBody(valor: unknown): ProductoEventoInput[] | null {
  if (valor === undefined || valor === null) return [];
  if (!Array.isArray(valor)) return null;

  const vistos = new Set<string>();
  const salida: ProductoEventoInput[] = [];

  for (const item of valor) {
    if (!item || typeof item !== "object") return null;
    const fila = item as Record<string, unknown>;
    const id = typeof fila.producto_id === "string" ? fila.producto_id.trim() : "";
    if (!UUID.test(id) || vistos.has(id.toLowerCase())) return null;

    const precio = fila.precio_promocional;
    if (
      precio !== undefined &&
      precio !== null &&
      (typeof precio !== "number" || !Number.isFinite(precio) || precio < 0)
    ) {
      return null;
    }

    vistos.add(id.toLowerCase());
    salida.push({
      producto_id: id,
      precio_promocional:
        typeof precio === "number" && Number.isFinite(precio) ? precio : null,
    });
  }

  return salida;
}

/** Confirma que todos los productos pertenecen al negocio del evento. */
export async function productosPertenecenAlNegocio(
  cliente: SupabaseClient<any, any, any>,
  negocioId: string,
  productos: ProductoEventoInput[],
): Promise<boolean> {
  if (productos.length === 0) return true;

  const ids = productos.map((producto) => producto.producto_id);
  // Esta función corre en la API con service_role (sin auth.uid). La vista
  // productos_equipo está filtrada por membresía del usuario y devolvería 0
  // filas para service_role. Para validar pertenencia usamos la tabla base y
  // seleccionamos únicamente columnas no sensibles.
  const { data, error } = await cliente
    .from("productos")
    .select("id")
    .eq("negocio_id", negocioId)
    .in("id", ids);

  if (error) return false;
  return (data ?? []).length === ids.length;
}

/**
 * Defensa en profundidad para el GET: aunque la API ya valida al escribir,
 * nunca devuelve productos de otro negocio dentro de un evento.
 */
export function filtrarProductosDelEvento(
  evento: Record<string, unknown>,
  negocioId: string,
): Record<string, unknown> {
  const items = Array.isArray(evento.evento_productos)
    ? evento.evento_productos
    : [];
  const filtrados = items.filter((item) => {
    if (!item || typeof item !== "object") return false;
    const fila = item as { productos?: unknown };
    const producto = fila.productos;
    if (!producto || typeof producto !== "object" || Array.isArray(producto)) {
      return false;
    }
    return (producto as { negocio_id?: unknown }).negocio_id === negocioId;
  });

  return { ...evento, evento_productos: filtrados };
}

/** Copia solo campos editables y descarta IDs, tenant, autoría y timestamps. */
export function camposEditablesEvento(
  body: Record<string, unknown>,
): Record<string, unknown> {
  const salida: Record<string, unknown> = {};
  for (const campo of CAMPOS_EVENTO_EDITABLES) {
    if (Object.prototype.hasOwnProperty.call(body, campo)) {
      salida[campo] = body[campo];
    }
  }
  return salida;
}

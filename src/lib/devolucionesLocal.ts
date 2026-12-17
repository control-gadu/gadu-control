"use client";

import { db } from "@/db/dexie";
import type { Venta } from "@/types/models";
import type { ResultadoDevolucion } from "./devolucionesNube";

/**
 * Refleja en IndexedDB una devolución que ya guardó la RPC (Fase 90).
 *
 * La RPC es la fuente de verdad: acá sólo se actualizan la venta y el stock
 * locales para que la UI reaccione sin esperar al próximo pull. No se encola
 * nada (el servidor ya lo escribió) y el pull siguiente pisa con lo mismo.
 *
 * D6: NO se pisa `updated_at` con la hora del cliente. La RPC ya estampó su
 * `updated_at` en el servidor y el pull lo trae; si acá pusiéramos una fecha
 * posterior, `mezclarTabla` creería que lo local es más nuevo y re-encolaría
 * la fila (o podría pisar cambios remotos más recientes).
 */
export async function aplicarDevolucionLocal(
  venta: Pick<Venta, "id">,
  resultado: ResultadoDevolucion,
): Promise<void> {
  if (!resultado.ok) return;

  const actual = await db.ventas.get(venta.id);
  if (actual) {
    const estado =
      resultado.estado === "devuelta" ||
      resultado.estado === "activa" ||
      resultado.estado === "completada" ||
      resultado.estado === "cancelada"
        ? resultado.estado
        : actual.estado;

    await db.ventas.put({
      ...actual,
      estado,
      devuelto_total:
        resultado.devueltoTotal != null
          ? resultado.devueltoTotal
          : actual.devuelto_total ?? 0,
      devolucion_total:
        resultado.devolucionTotal != null
          ? resultado.devolucionTotal
          : actual.devolucion_total ?? false,
      devolucion_items: resultado.items ?? actual.devolucion_items ?? [],
      devuelta_en:
        resultado.devueltaEn !== undefined
          ? resultado.devueltaEn
          : actual.devuelta_en ?? null,
      devuelta_por:
        resultado.devueltaPor !== undefined
          ? resultado.devueltaPor
          : actual.devuelta_por ?? null,
    });
  }

  for (const producto of resultado.productos ?? []) {
    // D6: se actualiza el stock sin tocar `updated_at` (ver comentario de arriba).
    await db.productos.update(producto.id, {
      stock_actual: producto.stock_actual,
    });
  }
}

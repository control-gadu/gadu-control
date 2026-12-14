"use client";

import { getSupabaseClient } from "@/lib/supabase/client";
import { normalizarPlanesPublicos } from "./planesPublicos";
import type { PlanPublico } from "./planesComerciales";

/**
 * Misma lectura pública que la landing, pero desde el navegador.
 *
 * La usa la pantalla de contratación para mostrar el precio vigente sin
 * depender de un tarifario estático. Si falla, devuelve `[]`; el consumidor
 * indica que el tarifario no está disponible y no inventa importes.
 */
export async function leerPlanesPublicosCliente(): Promise<PlanPublico[]> {
  const cliente = getSupabaseClient();
  if (!cliente) return [];

  try {
    const { data, error } = await cliente.rpc("planes_publicos");
    if (error) return [];
    return normalizarPlanesPublicos(data);
  } catch {
    return [];
  }
}

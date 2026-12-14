import { getSupabasePublico } from "@/lib/supabase/publico";
import { normalizarPlanesPublicos } from "./planesPublicos";
import type { PlanPublico } from "./planesComerciales";

/**
 * Lectura pública de los planes vigentes (sin ids ni datos internos).
 *
 * Usa la anon key y la RPC `planes_publicos()` (SECURITY DEFINER). Si la RPC
 * todavía no está aplicada, no hay red o Supabase no está configurado, devuelve
 * `[]` para que la landing muestre “tarifario no disponible”; nunca inventa
 * precios en código. Si hay una lectura previa válida, se conserva como caché
 * de respaldo.
 *
 * Cache ligero con TTL para reducir llamadas repetidas sin polling.
 */

const CACHE_TTL_MS = 60_000; // 1 minuto - suficiente para evitar picos de traffic

let cachePlanes: {
  timestamp: number;
  planes: PlanPublico[];
} | null = null;

export async function leerPlanesPublicos(): Promise<PlanPublico[]> {
  // Caché liviano con TTL
  if (cachePlanes && Date.now() - cachePlanes.timestamp < CACHE_TTL_MS) {
    return cachePlanes.planes;
  }

  const cliente = getSupabasePublico();
  if (!cliente) return cachePlanes?.planes ?? [];

  let resultado = await hacerConsulta(cliente);

  // Reintento único con backoff suave
  if (resultado.length === 0) {
    await new Promise(resolve => setTimeout(resolve, 500));
    resultado = await hacerConsulta(cliente);
  }

  // Una lectura válida reemplaza la caché. Si falló o vino vacía, se conserva
  // la última lectura válida (nunca un tarifario hardcodeado).
  if (resultado.length > 0) {
    cachePlanes = { timestamp: Date.now(), planes: resultado };
  }
  return cachePlanes?.planes ?? [];
}

async function hacerConsulta(cliente: NonNullable<ReturnType<typeof getSupabasePublico>>): Promise<PlanPublico[]> {
  try {
    const { data, error } = await cliente.rpc("planes_publicos");
    if (error) return [];
    return normalizarPlanesPublicos(data);
  } catch {
    return [];
  }
}

/** Limpia el cache (útil para tests o actualizaciones manuales). */
export function limpiarCachePlanesPublicos(): void {
  cachePlanes = null;
}
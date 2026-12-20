import { unstable_cache } from "next/cache";

import { conTimeoutPublico } from "./cacheRpcPublica.ts";
import { PRUEBA_PRO_LANDING_REVALIDATE_SECONDS } from "./landingCacheConfig.ts";
import { getSupabasePublico } from "@/lib/supabase/publico";

/**
 * Lectura pública del flag global de la prueba Pro para la landing (Fase 164)
 * y de la compuerta de cupo 60 (Fase 169).
 *
 * Usa la anon key y `prueba_pro_global_estado()` (sólo devuelve booleanos y
 * conteos agregados, sin PII). Fail-closed: si Supabase no está configurado,
 * la RPC no existe, no hay permiso anon, falla la red o la respuesta no es
 * exactamente `{ ok: true, habilitada: true, compuerta_abierta: true }`,
 * devuelve `false` para no ofrecer la prueba.
 *
 * Cache server-side de 1 minuto: un cambio del switch en SuperAdmin llega a la
 * landing con atraso acotado y sin golpear Supabase en cada visita.
 */
export async function leerPruebaProHabilitada(): Promise<boolean> {
  try {
    const cliente = getSupabasePublico();
    if (!cliente) return false;

    const { data, error } = await conTimeoutPublico(
      cliente.rpc("prueba_pro_global_estado"),
    );
    if (error) return false;

    const fila = Array.isArray(data) ? data[0] : data;
    if (!fila || typeof fila !== "object") return false;
    const cuerpo = fila as Record<string, unknown>;

    return cuerpo.ok === true && cuerpo.habilitada === true && cuerpo.compuerta_abierta === true;
  } catch {
    return false;
  }
}

export const cargarPruebaProHabilitada = unstable_cache(
  leerPruebaProHabilitada,
  ["landing-prueba-pro-habilitada"],
  {
    revalidate: PRUEBA_PRO_LANDING_REVALIDATE_SECONDS,
    tags: ["landing-prueba-pro-habilitada"],
  },
);

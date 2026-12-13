"use client";

import { getSupabaseClient } from "@/lib/supabase/client";
import { getAccesoActual } from "@/lib/accesoActual";
import {
  parseEntitlementTurnos,
  type EntitlementTurnos,
} from "./entitlementTurnos";

/**
 * Wrapper del entitlement read-only de GADU Turnos.
 *
 * Llama a `public.mi_entitlement_turnos()` (Fase 117) y delega el parseo al
 * contrato puro de `entitlementTurnos.ts`. No cachea ni expone datos de pago.
 *
 * La autorización real es la RPC: `security definer`, solo `authenticated`.
 */
export type ResultadoEntitlementTurnos = EntitlementTurnos;

function esFuncionInexistente(error: {
  code?: string | null;
  message?: string | null;
} | null | undefined): boolean {
  if (!error) return false;
  const codigo = (error.code ?? "").toUpperCase();
  const mensaje = (error.message ?? "").toLowerCase();
  return (
    codigo === "PGRST202" ||
    codigo === "42883" ||
    codigo === "42P01" ||
    mensaje.includes("could not find the function") ||
    mensaje.includes("does not exist")
  );
}

export async function consultarEntitlementTurnos(): Promise<EntitlementTurnos> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return {
      ok: false,
      motivo: "sin_sql",
      error: "Supabase no configurado.",
    };
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("mi_entitlement_turnos", {
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("mi_entitlement_turnos");

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    return parseEntitlementTurnos(data);
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error:
        fallo instanceof Error
          ? fallo.message
          : "No pudimos leer el entitlement de Turnos.",
    };
  }
}

import { getSupabaseClient } from "@/lib/supabase/client";
import { getAccesoActual } from "@/lib/accesoActual";
import {
  parsearElegibilidad,
  type EstadoElegibilidadTransferencia,
} from "@/lib/transferenciaElegibilidad";

/**
 * G1: lectura de elegibilidad de traspaso.
 *
 * No transfiere nada. Usa exclusivamente el negocio activo explícito y no cae
 * al negocio más antiguo. La autorización real queda en la RPC SQL.
 */

export type {
  EstadoElegibilidadTransferencia,
  MotivoElegibilidadTransferencia,
} from "@/lib/transferenciaElegibilidad";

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
    mensaje.includes("could not find the function") ||
    mensaje.includes("does not exist")
  );
}

export async function consultarElegibilidadTransferencia(): Promise<EstadoElegibilidadTransferencia> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return parsearElegibilidad({
      ok: false,
      motivo: "sin_sql",
      error: "Supabase no configurado.",
    });
  }

  const negocioId = getAccesoActual()?.negocioId ?? null;
  if (!negocioId) {
    return parsearElegibilidad({ ok: false, motivo: "sin_negocio" });
  }

  try {
    const { data, error } = await cliente.rpc("puede_transferir_negocio", {
      p_negocio_id: negocioId,
    });

    if (error) {
      return parsearElegibilidad({
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        negocio_id: negocioId,
        error: error.message,
      });
    }

    const estado = parsearElegibilidad(data);
    return estado.negocioId ? estado : { ...estado, negocioId };
  } catch (fallo) {
    return parsearElegibilidad({
      ok: false,
      motivo: "error",
      negocio_id: negocioId,
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    });
  }
}

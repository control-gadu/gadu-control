import { getSupabaseClient } from "@/lib/supabase/client";
import { getAccesoActual } from "@/lib/accesoActual";
import {
  parsearOfertasComprador,
  parsearOferta,
  parsearResultadoOferta,
  type OfertaTransferencia,
  type OpcionesTransferencia,
  type ResultadoOferta,
} from "@/lib/transferenciaOferta";

/**
 * G2: oferta/cancelación de transferencia. No acepta ni cambia dueno_id.
 */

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

function respuestaError(motivo: string, error?: string): ResultadoOferta {
  return {
    ok: false,
    motivo,
    transferenciaId: null,
    estado: null,
    expiraEn: null,
    oferta: null,
    error,
  };
}

export async function consultarOfertaTransferencia(): Promise<ResultadoOferta> {
  const cliente = getSupabaseClient();
  if (!cliente) return respuestaError("sin_sql", "Supabase no configurado.");

  const negocioId = getAccesoActual()?.negocioId ?? null;
  if (!negocioId) return respuestaError("sin_negocio");

  try {
    const { data, error } = await cliente.rpc("transferencia_negocio_actual", {
      p_negocio_id: negocioId,
    });
    if (error) {
      return respuestaError(
        esFuncionInexistente(error) ? "sin_sql" : "error",
        error.message,
      );
    }
    return parsearResultadoOferta(data);
  } catch (fallo) {
    return respuestaError(
      "error",
      fallo instanceof Error ? fallo.message : "Error inesperado.",
    );
  }
}

export async function crearOfertaTransferencia(
  email: string,
  opciones: OpcionesTransferencia,
): Promise<ResultadoOferta> {
  const cliente = getSupabaseClient();
  if (!cliente) return respuestaError("sin_sql", "Supabase no configurado.");

  const negocioId = getAccesoActual()?.negocioId ?? null;
  if (!negocioId) return respuestaError("sin_negocio");

  try {
    const { data, error } = await cliente.rpc("iniciar_transferencia_negocio", {
      p_negocio_id: negocioId,
      p_email_comprador: email.trim().toLowerCase(),
      p_opciones: {
        catalogo: opciones.catalogo,
        clientes: opciones.clientes,
        landing: opciones.landing,
        consentimiento_clientes: opciones.consentimientoClientes,
      },
    });
    if (error) {
      return respuestaError(
        esFuncionInexistente(error) ? "sin_sql" : "error",
        error.message,
      );
    }
    return parsearResultadoOferta(data);
  } catch (fallo) {
    return respuestaError(
      "error",
      fallo instanceof Error ? fallo.message : "Error inesperado.",
    );
  }
}

export async function cancelarOfertaTransferencia(
  transferenciaId: string,
  motivo?: string,
): Promise<ResultadoOferta> {
  const cliente = getSupabaseClient();
  if (!cliente) return respuestaError("sin_sql", "Supabase no configurado.");

  try {
    const { data, error } = await cliente.rpc("cancelar_transferencia_negocio", {
      p_transferencia_id: transferenciaId,
      p_motivo: motivo?.trim() || null,
    });
    if (error) {
      return respuestaError(
        esFuncionInexistente(error) ? "sin_sql" : "error",
        error.message,
      );
    }
    return parsearResultadoOferta(data);
  } catch (fallo) {
    return respuestaError(
      "error",
      fallo instanceof Error ? fallo.message : "Error inesperado.",
    );
  }
}

/**
 * G3: acepta la oferta por ID. La RPC revalida comprador, expiración y plan;
 * no usa el negocio más antiguo ni recibe dueno_id desde el cliente.
 */
export async function aceptarOfertaTransferencia(
  transferenciaId: string,
): Promise<ResultadoOferta> {
  const cliente = getSupabaseClient();
  if (!cliente) return respuestaError("sin_sql", "Supabase no configurado.");

  try {
    const { data, error } = await cliente.rpc("aceptar_transferencia_negocio", {
      p_transferencia_id: transferenciaId,
    });
    if (error) {
      return respuestaError(
        esFuncionInexistente(error) ? "sin_sql" : "error",
        error.message,
      );
    }
    return parsearResultadoOferta(data);
  } catch (fallo) {
    return respuestaError(
      "error",
      fallo instanceof Error ? fallo.message : "Error inesperado.",
    );
  }
}

/** G6: ofertas pendientes del comprador autenticado por email. */
export async function consultarOfertasComprador(): Promise<
  OfertaTransferencia[]
> {
  const cliente = getSupabaseClient();
  if (!cliente) return [];

  try {
    const { data, error } = await cliente.rpc(
      "transferencia_pendiente_comprador",
    );
    if (error) return [];
    return parsearOfertasComprador(data);
  } catch {
    return [];
  }
}

/**
 * G6: historial de ofertas del negocio activo para el vendedor. La RLS de la
 * tabla ya limita las filas al vendedor/comprador correspondiente.
 */
export async function consultarHistorialTransferencias(): Promise<
  OfertaTransferencia[]
> {
  const cliente = getSupabaseClient();
  if (!cliente) return [];

  const negocioId = getAccesoActual()?.negocioId ?? null;
  if (!negocioId) return [];

  try {
    const { data, error } = await cliente
      .from("negocio_transferencias")
      .select(
        "id,negocio_id,comprador_email,estado,plan_codigo,plan_nombre,plan_vence_en,opciones,corte_en,corte_detalle,expira_en,creado_en,aceptado_en,cancelado_en,motivo_cancelacion",
      )
      .eq("negocio_id", negocioId)
      .order("creado_en", { ascending: false })
      .limit(20);

    if (error || !Array.isArray(data)) return [];
    return data
      .map((fila) => parsearOferta(fila))
      .filter((oferta): oferta is OfertaTransferencia => oferta !== null);
  } catch {
    return [];
  }
}

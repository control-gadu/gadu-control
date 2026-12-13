import { getSupabaseClient } from "@/lib/supabase/client";

export interface RegistrarReferidoResultado {
  ok: boolean;
  motivo?: string;
  error?: string;
  id?: string;
  estado?: string;
  referenteNegocioId?: string;
}

export interface ResumenReferido {
  codigo: string;
  link: string;
  total: number;
  pendientes: number;
  enGarantia: number;
  consolidados: number;
  convertidos: number;
  beneficios: number;
  proCreditoHasta: string | null;
  faltanParaProximoBloque: number;
}

export interface ResumenReferidoResultado {
  ok: boolean;
  resumen?: ResumenReferido;
  motivo?: string;
  error?: string;
}

const texto = (valor: unknown): string | null =>
  typeof valor === "string" && valor.trim() ? valor.trim() : null;

const numero = (valor: unknown): number =>
  typeof valor === "number" && Number.isFinite(valor)
    ? Math.max(0, Math.trunc(valor))
    : 0;

/** Best-effort: si la Fase 145 no está aplicada, el alta sigue funcionando. */
export async function registrarReferidoNegocio(
  negocioId: string,
  codigo: string,
): Promise<RegistrarReferidoResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("registrar_referido_negocio", {
      p_negocio_id: negocioId,
      p_codigo: codigo,
    });
    if (error) {
      return {
        ok: false,
        motivo: error.message.includes("registrar_referido_negocio")
          ? "sin_sql"
          : "error",
        error: error.message,
      };
    }

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    return {
      ok: cuerpo.ok === true,
      motivo: texto(cuerpo.motivo) ?? undefined,
      error: texto(cuerpo.detalle) ?? undefined,
      id: texto(cuerpo.id) ?? undefined,
      estado: texto(cuerpo.estado) ?? undefined,
      referenteNegocioId: texto(cuerpo.referente_negocio_id) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function consultarReferidoResumen(): Promise<ResumenReferidoResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("mi_referido_resumen");
    if (error) {
      return {
        ok: false,
        motivo: error.message.includes("mi_referido_resumen")
          ? "sin_sql"
          : "error",
        error: error.message,
      };
    }

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    if (cuerpo.ok !== true) {
      return {
        ok: false,
        motivo: texto(cuerpo.motivo) ?? "error",
      };
    }

    const codigo = texto(cuerpo.codigo);
    const link = texto(cuerpo.link);
    if (!codigo || !link) {
      return { ok: false, motivo: "error" };
    }

    return {
      ok: true,
      resumen: {
        codigo,
        link,
        total: numero(cuerpo.total),
        pendientes: numero(cuerpo.pendientes),
        enGarantia: numero(cuerpo.en_garantia),
        consolidados: numero(cuerpo.consolidados),
        convertidos: numero(cuerpo.convertidos),
        beneficios: numero(cuerpo.beneficios),
        proCreditoHasta: texto(cuerpo.pro_credito_hasta),
        faltanParaProximoBloque: numero(cuerpo.faltan_para_proximo_bloque),
      },
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

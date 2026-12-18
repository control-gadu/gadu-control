import { getSupabaseClient } from "@/lib/supabase/client";

/**
 * Dashboard de referidos para SuperAdmin (Fase 148).
 * Sólo lectura + reversión; no toca pagos, cupos ni MRR.
 */

export interface AdminReferidosResumen {
  total: number;
  pendientes: number;
  enGarantia: number;
  consolidados: number;
  revertidos: number;
  beneficiosAcreditados: number;
  beneficiosNoAplicables: number;
  creditosActivos: number;
}

export type EstadoReferidoAdmin =
  | "pendiente"
  | "pro_pago"
  | "consolidado"
  | "beneficio_otorgado"
  | "rechazado"
  | "revertido";

export interface AdminReferido {
  id: string;
  referenteNegocioId: string;
  referenteNombre: string;
  referenteCodigo: string;
  referidoNegocioId: string;
  referidoNombre: string;
  estado: EstadoReferidoAdmin;
  creadoEn: string | null;
  proPagoEn: string | null;
  garantiaHasta: string | null;
  consolidadoEn: string | null;
  revertidoEn: string | null;
  motivo: string | null;
  proCreditoHasta: string | null;
}

export interface AdminBeneficio {
  id: string;
  referenteNegocioId: string;
  referenteNombre: string;
  bloque: number;
  tipo: string;
  estado: "acreditado" | "no_aplicable" | "revertido";
  desde: string | null;
  hasta: string | null;
  creadoEn: string | null;
}

export interface AdminReferidosDashboard {
  ok: boolean;
  resumen?: AdminReferidosResumen;
  referidos: AdminReferido[];
  beneficios: AdminBeneficio[];
  motivo?: string;
  error?: string;
}

export interface AdminReferidoAccion {
  ok: boolean;
  motivo?: string;
  error?: string;
}

export interface ConsolidarReferidosResultado {
  ok: boolean;
  revisados: number;
  consolidados: number;
  error?: string;
}

const texto = (valor: unknown): string | null =>
  typeof valor === "string" && valor.trim() ? valor.trim() : null;

const numero = (valor: unknown): number =>
  typeof valor === "number" && Number.isFinite(valor)
    ? Math.max(0, Math.trunc(valor))
    : 0;

const estadoValido = (valor: unknown): EstadoReferidoAdmin => {
  switch (valor) {
    case "pro_pago":
    case "consolidado":
    case "beneficio_otorgado":
    case "rechazado":
    case "revertido":
      return valor;
    default:
      return "pendiente";
  }
};

function parseResumen(valor: unknown): AdminReferidosResumen | null {
  if (!valor || typeof valor !== "object") return null;
  const r = valor as Record<string, unknown>;
  return {
    total: numero(r.total),
    pendientes: numero(r.pendientes),
    enGarantia: numero(r.en_garantia),
    consolidados: numero(r.consolidados),
    revertidos: numero(r.revertidos),
    beneficiosAcreditados: numero(r.beneficios_acreditados),
    beneficiosNoAplicables: numero(r.beneficios_no_aplicables),
    creditosActivos: numero(r.creditos_activos),
  };
}

function parseReferido(valor: unknown): AdminReferido | null {
  if (!valor || typeof valor !== "object") return null;
  const f = valor as Record<string, unknown>;
  const id = texto(f.id);
  const referenteId = texto(f.referente_negocio_id);
  const referidoId = texto(f.referido_negocio_id);
  if (!id || !referenteId || !referidoId) return null;
  return {
    id,
    referenteNegocioId: referenteId,
    referenteNombre: texto(f.referente_nombre) ?? "Negocio",
    referenteCodigo: texto(f.referente_codigo) ?? "",
    referidoNegocioId: referidoId,
    referidoNombre: texto(f.referido_nombre) ?? "Negocio",
    estado: estadoValido(f.estado),
    creadoEn: texto(f.creado_en),
    proPagoEn: texto(f.pro_pago_en),
    garantiaHasta: texto(f.garantia_hasta),
    consolidadoEn: texto(f.consolidado_en),
    revertidoEn: texto(f.revertido_en),
    motivo: texto(f.motivo),
    proCreditoHasta: texto(f.pro_credito_hasta),
  };
}

function parseBeneficio(valor: unknown): AdminBeneficio | null {
  if (!valor || typeof valor !== "object") return null;
  const f = valor as Record<string, unknown>;
  const id = texto(f.id);
  const referenteId = texto(f.referente_negocio_id);
  if (!id || !referenteId) return null;
  const estado =
    f.estado === "no_aplicable" || f.estado === "revertido"
      ? f.estado
      : "acreditado";
  return {
    id,
    referenteNegocioId: referenteId,
    referenteNombre: texto(f.referente_nombre) ?? "Negocio",
    bloque: numero(f.bloque),
    tipo: texto(f.tipo) ?? "pro_3_meses",
    estado,
    desde: texto(f.desde),
    hasta: texto(f.hasta),
    creadoEn: texto(f.creado_en),
  };
}

export async function consultarReferidosAdmin(): Promise<AdminReferidosDashboard> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, referidos: [], beneficios: [], motivo: "sin_sql" };
  }

  try {
    const { data, error } = await cliente.rpc("admin_referidos_dashboard", {
      p_limit: 300,
    });
    if (error) {
      return {
        ok: false,
        referidos: [],
        beneficios: [],
        motivo: "error",
        error: error.message,
      };
    }

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    if (cuerpo.ok !== true) {
      return {
        ok: false,
        referidos: [],
        beneficios: [],
        motivo: texto(cuerpo.motivo) ?? "error",
      };
    }

    const referidos = Array.isArray(cuerpo.referidos)
      ? cuerpo.referidos
          .map((fila) => parseReferido(fila))
          .filter((fila): fila is AdminReferido => fila !== null)
      : [];
    const beneficios = Array.isArray(cuerpo.beneficios)
      ? cuerpo.beneficios
          .map((fila) => parseBeneficio(fila))
          .filter((fila): fila is AdminBeneficio => fila !== null)
      : [];

    return {
      ok: true,
      resumen: parseResumen(cuerpo.resumen) ?? undefined,
      referidos,
      beneficios,
    };
  } catch (fallo) {
    return {
      ok: false,
      referidos: [],
      beneficios: [],
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function revertirReferidoAdmin(
  id: string,
  motivo?: string,
): Promise<AdminReferidoAccion> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("admin_revertir_referido", {
      p_id: id,
      p_motivo: motivo ?? null,
    });
    if (error) return { ok: false, motivo: "error", error: error.message };

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    return {
      ok: cuerpo.ok === true,
      motivo: texto(cuerpo.motivo) ?? undefined,
      error: texto(cuerpo.detalle) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function consolidarReferidosAdmin(
  p_limit = 200,
): Promise<ConsolidarReferidosResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, revisados: 0, consolidados: 0, error: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("consolidar_referidos", {
      p_limit,
    });
    if (error) return { ok: false, revisados: 0, consolidados: 0, error: error.message };

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    if (cuerpo.ok !== true) {
      return {
        ok: false,
        revisados: 0,
        consolidados: 0,
        error: texto(cuerpo.motivo) ?? "error",
      };
    }

    return {
      ok: true,
      revisados: typeof cuerpo.revisados === "number" ? cuerpo.revisados : 0,
      consolidados:
        typeof cuerpo.consolidados === "number" ? cuerpo.consolidados : 0,
    };
  } catch (fallo) {
    return {
      ok: false,
      revisados: 0,
      consolidados: 0,
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export function mensajeErrorReferidosAdmin(
  motivo: string | null | undefined,
): string {
  switch (motivo) {
    case "no_superadmin":
      return "Solo el superadmin con MFA puede ver los referidos.";
    case "sin_sql":
      return "Falta aplicar la Fase 148 en Supabase.";
    case "no_existe":
      return "No encontramos ese referido.";
    case "ya_cerrado":
      return "Ese referido ya está cerrado.";
    default:
      return "No pudimos cargar los referidos.";
  }
}

/**
 * G1: contrato puro de elegibilidad de traspaso.
 *
 * Sin Supabase, Dexie ni alias de Next. Se puede testear con Node directamente.
 */

export type MotivoElegibilidadTransferencia =
  | "ok"
  | "sin_sesion"
  | "sin_negocio"
  | "no_dueno"
  | "sin_suscripcion"
  | "plan_no_elegible"
  | "prueba_pro"
  | "founder"
  | "plan_vencido"
  | "sin_sql"
  | "error";

export interface EstadoElegibilidadTransferencia {
  ok: boolean;
  puedeTransferir: boolean;
  motivo: MotivoElegibilidadTransferencia;
  negocioId: string | null;
  planCodigo: string | null;
  planNombre: string | null;
  venceEn: string | null;
  esLifetime: boolean;
  esPruebaPro: boolean;
  error?: string;
}

function objeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return objeto(valor[0]);
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function normalizarMotivo(valor: unknown): MotivoElegibilidadTransferencia {
  const m = texto(valor);
  switch (m) {
    case "ok":
    case "sin_sesion":
    case "sin_negocio":
    case "no_dueno":
    case "sin_suscripcion":
    case "plan_no_elegible":
    case "prueba_pro":
    case "founder":
    case "plan_vencido":
    case "sin_sql":
    case "error":
      return m;
    default:
      return "error";
  }
}

/** Parser puro para testear sin navegador ni Supabase. */
export function parsearElegibilidad(
  valor: unknown,
): EstadoElegibilidadTransferencia {
  const fila = objeto(valor);
  if (!fila) {
    return {
      ok: false,
      puedeTransferir: false,
      motivo: "error",
      negocioId: null,
      planCodigo: null,
      planNombre: null,
      venceEn: null,
      esLifetime: false,
      esPruebaPro: false,
      error: "Respuesta inesperada.",
    };
  }

  const ok = fila.ok !== false;
  return {
    ok,
    puedeTransferir: ok && fila.puede_transferir === true,
    motivo: normalizarMotivo(fila.motivo),
    negocioId: texto(fila.negocio_id),
    planCodigo: texto(fila.plan_codigo),
    planNombre: texto(fila.plan_nombre),
    venceEn: texto(fila.vence_en),
    esLifetime: fila.es_lifetime === true,
    esPruebaPro: fila.es_prueba_pro === true,
  };
}

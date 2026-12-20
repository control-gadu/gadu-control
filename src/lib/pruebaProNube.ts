import { getSupabaseClient } from "@/lib/supabase/client";
import { getAccesoActual } from "@/lib/accesoActual";
import { parseEstadoPruebaPro } from "./pruebaProEstado.ts";

/**
 * Prueba Pro de 15 días (Fase 114).
 *
 * Nunca toca `pro_cupos` ni `precio_pactado_ars`: las RPC solo marcan
 * `pro_trial_hasta` sobre la suscripción Freemium. Si la migración no está
 * aplicada, devuelve `sin_sql` y la UI oculta la acción.
 */

export type MotivoPruebaPro =
  | "sin_sql"
  | "sin_sesion"
  | "sin_negocio"
  | "no_admin"
  | "es_founder"
  | "ya_usado"
  | "ya_tiene_plan"
  | "prueba_deshabilitada"
  | "cupo_60_pendiente"
  | "sin_suscripcion"
  | "sin_prueba"
  | "error";

export interface ResultadoPruebaPro {
  ok: boolean;
  motivo?: MotivoPruebaPro;
  error?: string;
  proTrialHasta?: string | null;
  dias?: number | null;
}

export interface ResultadoPruebaProGlobal {
  ok: boolean;
  habilitada: boolean;
  error?: string;
}

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return comoObjeto(valor[0]);
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function numero(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : null;
}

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

function motivoDe(valor: unknown): MotivoPruebaPro {
  const motivo = texto(valor);
  switch (motivo) {
    case "sin_sesion":
    case "sin_negocio":
    case "no_admin":
    case "es_founder":
    case "ya_usado":
    case "ya_tiene_plan":
    case "prueba_deshabilitada":
    case "cupo_60_pendiente":
    case "sin_suscripcion":
    case "sin_prueba":
      return motivo;
    default:
      return "error";
  }
}

async function llamar(
  rpc: "iniciar_prueba_pro" | "terminar_prueba_pro",
): Promise<ResultadoPruebaPro> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." } as ResultadoPruebaPro;
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc(rpc, { p_negocio_id: negocioId })
      : await cliente.rpc(rpc);
    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "Respuesta inesperada." };
    }
    if (cuerpo.ok === false) {
      return {
        ok: false,
        motivo: motivoDe(cuerpo.motivo),
        error: texto(cuerpo.detalle) ?? undefined,
      };
    }

    return {
      ok: true,
      proTrialHasta: texto(cuerpo.pro_trial_hasta),
      dias: numero(cuerpo.dias),
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

export function iniciarPruebaPro(): Promise<ResultadoPruebaPro> {
  return llamar("iniciar_prueba_pro");
}

export function terminarPruebaPro(): Promise<ResultadoPruebaPro> {
  return llamar("terminar_prueba_pro");
}

/**
 * Lee el flag global de la prueba Pro (Fase 162) y la compuerta de cupo 60
 * (Fases 169 y 171).
 *
 * La oferta sólo se muestra si el parser devuelve `disponible` (flag
 * encendido Y compuerta abierta: >= 60 negocios Pro pago activos con pago
 * confirmado). Fail-closed: si Supabase no está configurado, la RPC todavía no
 * existe o la respuesta es inválida (incluida una respuesta previa a la
 * Fase 169 sin `compuerta_abierta`), devuelve `habilitada: false` para no
 * ofrecer la prueba. `habilitada` conserva el nombre del contrato que consume
 * la página de suscripción.
 */
export async function consultarPruebaProGlobal(): Promise<ResultadoPruebaProGlobal> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, habilitada: false };

  try {
    const { data, error } = await cliente.rpc("prueba_pro_global_estado");
    if (error) {
      return {
        ok: false,
        habilitada: false,
        error: esFuncionInexistente(error)
          ? "Falta aplicar la Fase 162 (flag global de la prueba Pro) en Supabase."
          : error.message,
      };
    }

    const estado = parseEstadoPruebaPro(data);
    if (!estado.ok) {
      return { ok: false, habilitada: false };
    }

    return { ok: true, habilitada: estado.disponible };
  } catch (fallo) {
    return {
      ok: false,
      habilitada: false,
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

export function mensajeErrorPrueba(
  motivo: MotivoPruebaPro | string | null | undefined,
): string {
  switch (motivo) {
    case "sin_sql":
      return "Falta aplicar la Fase 115 (prueba Pro) en Supabase.";
    case "sin_sesion":
      return "Volvé a iniciar sesión para probar Pro.";
    case "sin_negocio":
      return "No encontramos el negocio de tu cuenta.";
    case "no_admin":
      return "Solo la dueña o un admin puede iniciar la prueba.";
    case "es_founder":
      return "Tu cuenta ya tiene una licencia Founder: no necesita prueba.";
    case "ya_usado":
      return "La prueba Pro de 15 días ya fue usada en este negocio.";
    case "ya_tiene_plan":
      return "Este negocio ya tuvo un plan Pro o un pago: la prueba no aplica.";
    case "prueba_deshabilitada":
      return "La prueba Pro de 15 días no está disponible por ahora.";
    case "cupo_60_pendiente":
      return "La prueba Pro se libera al completar los 60 cupos Pro pagos. Todavía no está disponible.";
    case "sin_suscripcion":
      return "El negocio no tiene una suscripción para probar.";
    case "sin_prueba":
      return "No hay una prueba activa para terminar.";
    default:
      return "No pudimos iniciar la prueba. Probá de nuevo.";
  }
}

import { getSupabaseClient } from "@/lib/supabase/client";
import { normalizarContador, type ContadorPro } from "@/lib/contadorPro";

/**
 * Capa SuperAdmin de la prueba Pro (Fases 162 y 163).
 *
 * - Lectura: `prueba_pro_global_estado()` + `contador_pro_publico()` para el
 *   contexto de cupos/tramo. El contador es sólo referencia: el encendido es
 *   manual y no se dispara automáticamente al llegar a 60.
 * - Escritura: `admin_guardar_prueba_pro_global(p_habilitada, p_motivo)`, que
 *   exige SuperAdmin AAL2 y audita `prueba_pro_global_cambiada`.
 * - Por negocio: `admin_iniciar_prueba_pro` y `admin_terminar_prueba_pro`
 *   (SuperAdmin AAL2, motivo obligatorio y auditoría).
 *
 * La autorización real vive en la RPC; acá se traducen errores y se parsean
 * respuestas. Nunca se lanza.
 */

export interface ResultadoPruebaProGlobalAdmin {
  ok: boolean;
  habilitada?: boolean;
  /** Datos de `contador_pro_publico()`: cuposAsignados = último número. */
  contextoCupos?: ContadorPro | null;
  /** Error no fatal al leer sólo el contexto de cupos. */
  contextoError?: string;
  /** Fase 169: compuerta de cupo 60 expuesta por `prueba_pro_global_estado()`. */
  compuerta?: {
    abierta: boolean;
    cuposPagos: number;
    cuposRequeridos: number;
  } | null;
  motivo?: "sin_sql" | "error";
  error?: string;
}

export interface GuardarPruebaProGlobalInput {
  habilitada: boolean;
  motivo?: string | null;
}

export interface ResultadoGuardarPruebaProGlobal {
  ok: boolean;
  habilitada?: boolean;
  sinCambios?: boolean;
  motivo?: string;
  error?: string;
}

export type ModoAccionPruebaProAdmin = "iniciar" | "terminar";

export interface AccionPruebaProAdminInput {
  negocioId: string;
  motivo: string;
}

export interface ResultadoAccionPruebaProAdmin {
  ok: boolean;
  motivo?: string;
  error?: string;
  proTrialHasta?: string | null;
  dias?: number | null;
}

/** Tope del motivo que se guarda en la auditoría del cambio global. */
export const MOTIVO_MAX = 200;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function numero(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : null;
}

function mensajeErrorAccionPruebaPro(motivo: string): string {
  switch (motivo) {
    case "no_superadmin":
      return "Solo una cuenta SuperAdmin con AAL2 puede operar la prueba Pro manual.";
    case "sin_negocio":
      return "Ese negocio no existe. Recargá la lista.";
    case "sin_suscripcion":
      return "El negocio no tiene una suscripción para operar.";
    case "es_founder":
      return "Es un negocio Founder vigente: no puede consumir ni superponer la prueba de 15 días.";
    case "ya_usado":
      return "La prueba Pro de 15 días ya fue usada en este negocio.";
    case "ya_tiene_plan":
      return "Este negocio ya tuvo plan Pro, cupo o pagos: la prueba no aplica.";
    case "sin_prueba":
      return "No hay una prueba Pro activa para terminar.";
    case "motivo_invalido":
      return "El motivo no es válido para la auditoría.";
    default:
      return "No pudimos completar la acción de prueba Pro.";
  }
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

/** Lee el flag global y el contexto de cupos para SuperAdmin. */
export async function consultarPruebaProGlobalAdmin(): Promise<ResultadoPruebaProGlobalAdmin> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  try {
    const [estadoRes, contadorRes] = await Promise.all([
      cliente.rpc("prueba_pro_global_estado"),
      cliente.rpc("contador_pro_publico"),
    ]);

    if (estadoRes.error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(estadoRes.error) ? "sin_sql" : "error",
        error: estadoRes.error.message,
      };
    }

    const estado = comoObjeto(estadoRes.data);
    if (!estado || estado.ok === false) {
      return {
        ok: false,
        motivo: "error",
        error: "No pudimos leer el estado global de la prueba Pro.",
      };
    }

    // El contexto de cupos es informativo: si falla, el switch sigue usable.
    let contextoCupos: ContadorPro | null = null;
    let contextoError: string | undefined;

    if (contadorRes.error) {
      contextoError = esFuncionInexistente(contadorRes.error)
        ? "Falta aplicar la Fase 113 (contador de cupos Pro)."
        : contadorRes.error.message;
    } else {
      contextoCupos = normalizarContador(contadorRes.data);
      if (!contextoCupos) {
        contextoError = "El contador de cupos no devolvió los datos esperados.";
      }
    }

    const cuposPagos = numero(estado.cupos_pro_pagos);
    const cuposRequeridos = numero(estado.cupos_pro_requeridos);
    const compuerta =
      cuposPagos !== null && cuposRequeridos !== null
        ? {
            abierta: estado.compuerta_abierta === true,
            cuposPagos: Math.max(0, Math.trunc(cuposPagos)),
            cuposRequeridos: Math.max(0, Math.trunc(cuposRequeridos)),
          }
        : null;

    return {
      ok: true,
      habilitada: estado.habilitada === true,
      contextoCupos,
      compuerta,
      ...(contextoError ? { contextoError } : {}),
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/** Prende o apaga el flag global. Sólo SuperAdmin AAL2 pasa el guard de la RPC. */
export async function guardarPruebaProGlobalAdmin(
  input: GuardarPruebaProGlobalInput,
): Promise<ResultadoGuardarPruebaProGlobal> {
  const motivo = texto(input.motivo);
  if (motivo !== null && motivo.length > MOTIVO_MAX) {
    return {
      ok: false,
      motivo: "motivo_muy_largo",
      error: `El motivo no puede superar los ${MOTIVO_MAX} caracteres.`,
    };
  }

  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  try {
    const { data, error } = await cliente.rpc(
      "admin_guardar_prueba_pro_global",
      {
        p_habilitada: input.habilitada === true,
        p_motivo: motivo,
      },
    );

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: esFuncionInexistente(error)
          ? "Falta aplicar la Fase 162 (flag global de la prueba Pro) en Supabase."
          : error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "Respuesta inesperada." };
    }

    if (cuerpo.ok === false) {
      const motivo = texto(cuerpo.motivo) ?? "error";
      return {
        ok: false,
        motivo,
        error:
          motivo === "no_superadmin"
            ? "Solo una cuenta SuperAdmin con AAL2 puede cambiar el flag global."
            : motivo === "parametro_invalido"
              ? "El estado recibido no es válido."
              : (texto(cuerpo.detalle) ?? "No pudimos guardar el estado global."),
      };
    }

    return {
      ok: true,
      habilitada: cuerpo.habilitada === true,
      sinCambios: cuerpo.sin_cambios === true,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

async function llamarAccionPruebaProAdmin(
  rpc: "admin_iniciar_prueba_pro" | "admin_terminar_prueba_pro",
  input: AccionPruebaProAdminInput,
): Promise<ResultadoAccionPruebaProAdmin> {
  const motivo = texto(input.motivo);
  if (motivo === null || motivo.length < 3) {
    return {
      ok: false,
      motivo: "motivo_invalido",
      error: "Escribí un motivo de al menos 3 caracteres para la auditoría.",
    };
  }
  if (motivo.length > MOTIVO_MAX) {
    return {
      ok: false,
      motivo: "motivo_muy_largo",
      error: `El motivo no puede superar los ${MOTIVO_MAX} caracteres.`,
    };
  }

  const negocioId = String(input.negocioId ?? "").trim();
  if (!UUID.test(negocioId)) {
    return { ok: false, motivo: "sin_negocio", error: "Negocio inválido." };
  }

  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  try {
    const { data, error } = await cliente.rpc(rpc, {
      p_negocio_id: negocioId,
      p_motivo: motivo,
    });

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: esFuncionInexistente(error)
          ? "Falta aplicar la Fase 163 (prueba Pro manual por negocio) en Supabase."
          : error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "Respuesta inesperada." };
    }

    if (cuerpo.ok === false) {
      const codigo = texto(cuerpo.motivo) ?? "error";
      return {
        ok: false,
        motivo: codigo,
        error: mensajeErrorAccionPruebaPro(codigo),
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

/** Inicia la prueba Pro de 15 días de un negocio puntual (SuperAdmin AAL2). */
export function iniciarPruebaProAdmin(
  input: AccionPruebaProAdminInput,
): Promise<ResultadoAccionPruebaProAdmin> {
  return llamarAccionPruebaProAdmin("admin_iniciar_prueba_pro", input);
}

/** Termina antes de tiempo la prueba Pro de un negocio puntual (SuperAdmin AAL2). */
export function terminarPruebaProAdmin(
  input: AccionPruebaProAdminInput,
): Promise<ResultadoAccionPruebaProAdmin> {
  return llamarAccionPruebaProAdmin("admin_terminar_prueba_pro", input);
}

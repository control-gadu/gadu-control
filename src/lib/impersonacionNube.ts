"use client";

import { getSupabaseClient } from "@/lib/supabase/client";
import { mensajeErrorInvocacionSoporte } from "@/lib/soporteErrores";

/**
 * Impersonación de soporte (lado cliente).
 *
 * Flujo:
 * 1. Se guarda sólo la metadata del soporte (sin tokens) en `sessionStorage`.
 * 2. La Edge Function `impersonar` valida el rol, registra la operación y
 *    devuelve un link de un solo uso (magic link) con 15 minutos de vida.
 * 3. Al volver, `/auth/impersonar` canjea el link y la app queda como esa
 *    cuenta (con su propia IndexedDB).
 * 4. "Salir del modo soporte" cierra la sesión impersonada. El superadmin debe
 *    volver a autenticarse; nunca se restaura desde el navegador del target.
 *
 * Nada de esto toca contraseñas: el link lo genera Supabase con la service role
 * y esta capa solo lo usa.
 */

export const SOPORTE_KEY = "pm.soporte.sesion";

export type TipoAccesoSoporte = "lectura" | "escritura";

export interface SesionSoporte {
  impersonacionId: string;
  actorEmail: string | null;
  targetEmail: string;
  /** Identidad del usuario impersonado, para no reutilizar el handoff. */
  targetUserId?: string | null;
  expiraEn: string;
  tipoAcceso: TipoAccesoSoporte;
}

export interface ResultadoInicio {
  ok: boolean;
  actionLink?: string;
  redirectTo?: string;
  tipoAcceso?: TipoAccesoSoporte;
  error?: string;
  expiraEn?: string;
  targetEmail?: string;
}

function leerCrudo(): SesionSoporte | null {
  if (typeof window === "undefined") return null;

  // Limpieza de versiones anteriores: un token persistente en localStorage
  // podía sobrevivir al logout y ser restaurado por otra persona.
  try {
    window.localStorage.removeItem(SOPORTE_KEY);
  } catch {
    /* almacenamiento bloqueado */
  }

  try {
    const crudo = window.sessionStorage.getItem(SOPORTE_KEY);
    if (!crudo) return null;

    const datos = JSON.parse(crudo) as Partial<SesionSoporte> & {
      accessToken?: unknown;
      refreshToken?: unknown;
    };
    if (!datos.impersonacionId || !datos.targetEmail) {
      limpiarSesionSoporte();
      return null;
    }

    const saneada: SesionSoporte = {
      impersonacionId: String(datos.impersonacionId),
      actorEmail: datos.actorEmail ?? null,
      targetEmail: String(datos.targetEmail),
      targetUserId: datos.targetUserId ? String(datos.targetUserId) : null,
      expiraEn: String(datos.expiraEn ?? ""),
      tipoAcceso: datos.tipoAcceso === "escritura" ? "escritura" : "lectura",
    };

    // Si una versión anterior guardó tokens en el handoff, se eliminan en el
    // acto: esta capa ya no restaura sesiones de superadmin desde el navegador.
    if ("accessToken" in datos || "refreshToken" in datos) {
      window.sessionStorage.setItem(SOPORTE_KEY, JSON.stringify(saneada));
    }

    return saneada;
  } catch {
    return null;
  }
}

/** ¿La sesión actual es la cuenta impersonada del handoff? */
export function sesionSoporteCoincide(
  sesion: SesionSoporte | null,
  usuario: { id?: string | null; email?: string | null } | null | undefined,
): boolean {
  if (!sesion || !usuario) return false;
  if (sesion.targetUserId && usuario.id) {
    return sesion.targetUserId.toLowerCase() === usuario.id.toLowerCase();
  }
  const emailActual = String(usuario.email ?? "").trim().toLowerCase();
  const emailObjetivo = String(sesion.targetEmail ?? "").trim().toLowerCase();
  return Boolean(emailActual) && emailActual === emailObjetivo;
}

/** Sesión de soporte guardada (aunque haya vencido). */
export function leerSesionSoporte(): SesionSoporte | null {
  return leerCrudo();
}

/** ¿La ventana de soporte sigue vigente? */
export function soporteVigente(sesion: SesionSoporte | null): boolean {
  if (!sesion?.expiraEn) return false;
  return new Date(sesion.expiraEn).getTime() > Date.now();
}

export interface ResultadoFinalizacion {
  ok: boolean;
  error?: string;
  yaFinalizada?: boolean;
  finalizadaPor?: "superadmin" | "target" | string;
}

/**
 * Cierra la fila de la impersonación y registra `impersonacion_fin` antes de
 * que el banner cierre la sesión. Se llama con el JWT del target, que la Edge
 * acepta para finalizar su propia sesión asistida; no se guardan ni restauran
 * tokens del superadmin.
 */
export async function finalizarSesionSoporte(): Promise<ResultadoFinalizacion> {
  const sesion = leerSesionSoporte();
  if (!sesion?.impersonacionId) {
    return { ok: false, error: "No hay una impersonación de soporte para cerrar." };
  }

  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no está configurado." };

  try {
    const { data: sesionActual, error: sesionError } =
      await cliente.auth.getSession();
    if (sesionError || !sesionActual.session) {
      return { ok: false, error: "La sesión de soporte ya no está activa." };
    }

    const { data, error } = await cliente.functions.invoke("impersonar", {
      body: {
        accion: "finalizar",
        impersonacion_id: sesion.impersonacionId,
      },
    });

    if (error) {
      let detalle: string | undefined;
      try {
        const contexto = (error as { context?: { json?: () => Promise<unknown> } })
          .context;
        if (contexto?.json) {
          const cuerpo = (await contexto.json()) as RespuestaFuncion;
          detalle = cuerpo?.error;
        }
      } catch {
        /* sin detalle */
      }
      const estadoHttp = (error as { context?: { status?: number } }).context
        ?.status;
      return {
        ok: false,
        error: mensajeErrorInvocacionSoporte(error.message, estadoHttp, detalle),
      };
    }

    const respuesta = (data ?? {}) as RespuestaFuncion & {
      ya_finalizada?: boolean;
      finalizada_por?: string;
    };
    if (!respuesta.ok) {
      return {
        ok: false,
        error: respuesta.error ?? "No pudimos registrar el cierre de soporte.",
      };
    }

    return {
      ok: true,
      yaFinalizada: Boolean(respuesta.ya_finalizada),
      finalizadaPor: respuesta.finalizada_por,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No pudimos registrar el cierre de soporte.",
    };
  }
}

export interface ResultadoVinculacion {
  ok: boolean;
  error?: string;
}

/**
 * Vincula la sesión target recién creada por el magic link con su fila de
 * impersonación. Es lo que permite que el middleware/RPC reconozcan una
 * sesión asistida y la expiren a los 15 minutos.
 */
export async function vincularSesionSoporte(): Promise<ResultadoVinculacion> {
  const sesion = leerSesionSoporte();
  if (!sesion?.impersonacionId) {
    return { ok: false, error: "No hay una impersonación de soporte para vincular." };
  }

  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no está configurado." };

  try {
    const { data: sesionActual, error: sesionError } =
      await cliente.auth.getSession();
    if (sesionError || !sesionActual.session) {
      return { ok: false, error: "La sesión de soporte no está activa." };
    }

    const { data, error } = await cliente.functions.invoke("impersonar", {
      body: {
        accion: "vincular_sesion",
        impersonacion_id: sesion.impersonacionId,
      },
    });

    if (error) {
      let detalle: string | undefined;
      try {
        const contexto = (error as { context?: { json?: () => Promise<unknown> } })
          .context;
        if (contexto?.json) {
          const cuerpo = (await contexto.json()) as RespuestaFuncion;
          detalle = cuerpo?.error;
        }
      } catch {
        /* sin detalle */
      }
      const estadoHttp = (error as { context?: { status?: number } }).context
        ?.status;
      return {
        ok: false,
        error: mensajeErrorInvocacionSoporte(error.message, estadoHttp, detalle),
      };
    }

    const respuesta = (data ?? {}) as RespuestaFuncion;
    if (!respuesta.ok) {
      return {
        ok: false,
        error: respuesta.error ?? "No pudimos vincular la sesión de soporte.",
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No pudimos vincular la sesión de soporte.",
    };
  }
}

export function limpiarSesionSoporte(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SOPORTE_KEY);
  } catch {
    /* almacenamiento bloqueado */
  }
  try {
    window.localStorage.removeItem(SOPORTE_KEY);
  } catch {
    /* almacenamiento bloqueado */
  }
}

function guardarSesionSoporte(sesion: SesionSoporte): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.sessionStorage.setItem(SOPORTE_KEY, JSON.stringify(sesion));
    return true;
  } catch {
    return false;
  }
}

interface RespuestaFuncion {
  ok?: boolean;
  error?: string;
  hashed_token?: string;
  tipo_acceso?: string;
  solicitud_id?: string;
  email?: string;
  action_link?: string;
  expira_en?: string;
  target_email?: string;
  target_user_id?: string;
  impersonacion_id?: string;
  ya_finalizada?: boolean;
  finalizada_por?: string;
}

/**
 * Pide a la Edge Function el link de impersonación y guarda la sesión actual
 * para poder volver. Devuelve el link para redirigir.
 */
export async function iniciarImpersonacion(
  targetUserId: string,
  motivo: string,
  targetEmail?: string,
): Promise<ResultadoInicio> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no está configurado." };

  const { data: sesionActual } = await cliente.auth.getSession();
  if (!sesionActual?.session) {
    return { ok: false, error: "No hay sesión activa para iniciar soporte." };
  }

  try {
    const { data, error } = await cliente.functions.invoke("impersonar", {
      body: {
        accion: "iniciar",
        target_user_id: targetUserId,
        email: targetEmail,
        motivo,
      },
    });

    if (error) {
      // La función devuelve JSON con `error`; el SDK a veces lo deja en el body.
      let detalle: string | undefined;
      try {
        const contexto = (error as { context?: { json?: () => Promise<unknown> } })
          .context;
        if (contexto?.json) {
          const cuerpo = (await contexto.json()) as RespuestaFuncion;
          detalle = cuerpo?.error;
        }
      } catch {
        /* sin detalle */
      }
      const estadoHttp = (error as { context?: { status?: number } }).context
        ?.status;
      return {
        ok: false,
        error: mensajeErrorInvocacionSoporte(error.message, estadoHttp, detalle),
      };
    }

    const respuesta = (data ?? {}) as RespuestaFuncion;

    if (!respuesta.ok || (!respuesta.hashed_token && !respuesta.action_link)) {
      return {
        ok: false,
        error:
          respuesta.error ??
          "La función no devolvió el link de acceso. ¿Está desplegada?",
      };
    }

    const tipoAcceso: TipoAccesoSoporte =
      respuesta.tipo_acceso === "escritura" ? "escritura" : "lectura";

    const guardada: SesionSoporte = {
      impersonacionId: String(respuesta.impersonacion_id ?? ""),
      actorEmail: sesionActual.session?.user?.email ?? null,
      targetEmail: String(respuesta.target_email ?? ""),
      targetUserId: targetUserId.trim().toLowerCase(),
      expiraEn: String(respuesta.expira_en ?? ""),
      tipoAcceso,
    };

    if (!guardarSesionSoporte(guardada)) {
      return {
        ok: false,
        error: "No pudimos guardar el handoff de soporte en este navegador.",
      };
    }

    // Flujo preferido: canjear el hashed_token sin depender de redirect URLs.
    if (respuesta.hashed_token) {
      const { error: verifyError } = await cliente.auth.verifyOtp({
        token_hash: respuesta.hashed_token,
        type: "magiclink",
      });

      if (verifyError) {
        return {
          ok: false,
          error: `No pudimos abrir la sesión de soporte: ${verifyError.message}`,
        };
      }

      const vinculacion = await vincularSesionSoporte();
      if (!vinculacion.ok) {
        await finalizarSesionSoporte().catch(() => undefined);
        await cliente.auth.signOut().catch(() => undefined);
        limpiarSesionSoporte();
        return {
          ok: false,
          error: `No pudimos registrar la sesión de soporte: ${vinculacion.error ?? "try de nuevo."}`,
        };
      }

      return {
        ok: true,
        redirectTo: "/",
        expiraEn: guardada.expiraEn,
        targetEmail: guardada.targetEmail,
      };
    }

    // Compatibilidad con el flujo anterior de magic link.
    return {
      ok: true,
      actionLink: respuesta.action_link,
      expiraEn: guardada.expiraEn,
      targetEmail: guardada.targetEmail,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No pudimos iniciar la impersonación.",
    };
  }
}

/**
 * Inicia una impersonación consentida con la solicitud y el código de 6 dígitos.
 * No se puede llamar sin que la dueña haya aprobado la solicitud.
 */
export async function iniciarImpersonacionConCodigo(
  solicitudId: string,
  codigo: string,
): Promise<ResultadoInicio> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no está configurado." };

  const { data: sesionActual } = await cliente.auth.getSession();
  if (!sesionActual?.session) {
    return { ok: false, error: "No hay sesión activa para iniciar soporte." };
  }

  try {
    const { data, error } = await cliente.functions.invoke("impersonar", {
      body: {
        accion: "iniciar",
        solicitud_id: solicitudId,
        codigo: codigo.trim(),
      },
    });

    if (error) {
      let detalle: string | undefined;
      try {
        const contexto = (error as { context?: { json?: () => Promise<unknown> } })
          .context;
        if (contexto?.json) {
          const cuerpo = (await contexto.json()) as RespuestaFuncion;
          detalle = cuerpo?.error;
        }
      } catch {
        /* sin detalle */
      }
      const estadoHttp = (error as { context?: { status?: number } }).context
        ?.status;
      return {
        ok: false,
        error: mensajeErrorInvocacionSoporte(error.message, estadoHttp, detalle),
      };
    }

    const respuesta = (data ?? {}) as RespuestaFuncion;
    if (!respuesta.ok || (!respuesta.hashed_token && !respuesta.action_link)) {
      return {
        ok: false,
        error: respuesta.error ?? "La función no devolvió un token de acceso.",
      };
    }

    const tipoAcceso: TipoAccesoSoporte =
      respuesta.tipo_acceso === "lectura" ? "lectura" : "escritura";

    const guardada: SesionSoporte = {
      impersonacionId: String(respuesta.impersonacion_id ?? ""),
      actorEmail: sesionActual.session?.user?.email ?? null,
      targetEmail: String(respuesta.target_email ?? ""),
      targetUserId: respuesta.target_user_id
        ? String(respuesta.target_user_id).toLowerCase()
        : null,
      expiraEn: String(respuesta.expira_en ?? ""),
      tipoAcceso,
    };
    if (!guardarSesionSoporte(guardada)) {
      return {
        ok: false,
        error: "No pudimos guardar el handoff de soporte en este navegador.",
      };
    }

    if (respuesta.hashed_token) {
      const { error: verifyError } = await cliente.auth.verifyOtp({
        token_hash: respuesta.hashed_token,
        type: "magiclink",
      });
      if (verifyError) {
        return {
          ok: false,
          error: `No pudimos abrir la sesión de soporte: ${verifyError.message}`,
        };
      }

      const vinculacion = await vincularSesionSoporte();
      if (!vinculacion.ok) {
        await finalizarSesionSoporte().catch(() => undefined);
        await cliente.auth.signOut().catch(() => undefined);
        limpiarSesionSoporte();
        return {
          ok: false,
          error: `No pudimos registrar la sesión de soporte: ${vinculacion.error ?? "probá de nuevo."}`,
        };
      }

      return {
        ok: true,
        redirectTo: "/",
        tipoAcceso,
        expiraEn: guardada.expiraEn,
        targetEmail: guardada.targetEmail,
      };
    }

    return {
      ok: true,
      actionLink: respuesta.action_link,
      tipoAcceso,
      expiraEn: guardada.expiraEn,
      targetEmail: guardada.targetEmail,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No pudimos iniciar la impersonación consentida.",
    };
  }
}

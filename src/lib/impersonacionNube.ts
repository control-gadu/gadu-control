"use client";

import { getSupabaseClient } from "@/lib/supabase/client";
import { mensajeErrorInvocacionSoporte } from "@/lib/soporteErrores";

/**
 * Impersonación de soporte (lado cliente).
 *
 * Flujo:
 * 1. Se guarda la sesión del superadmin (tokens) en `sessionStorage`, nunca en
 *    `localStorage`, para poder volver sin pedir login de nuevo.
 * 2. La Edge Function `impersonar` valida el rol, registra la operación y
 *    devuelve un link de un solo uso (magic link) con 15 minutos de vida.
 * 3. Al volver, `/auth/impersonar` canjea el link y la app queda como esa
 *    cuenta (con su propia IndexedDB).
 * 4. "Salir" valida que la sesión actual sea la cuenta impersonada y restaura
 *    la sesión guardada; después limpia el handoff.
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
  accessToken: string;
  refreshToken: string;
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

    const datos = JSON.parse(crudo) as Partial<SesionSoporte>;
    if (!datos.impersonacionId || !datos.accessToken || !datos.refreshToken) {
      return null;
    }

    return {
      impersonacionId: String(datos.impersonacionId),
      actorEmail: datos.actorEmail ?? null,
      targetEmail: String(datos.targetEmail ?? ""),
      targetUserId: datos.targetUserId ? String(datos.targetUserId) : null,
      expiraEn: String(datos.expiraEn ?? ""),
      accessToken: String(datos.accessToken),
      refreshToken: String(datos.refreshToken),
      tipoAcceso: datos.tipoAcceso === "escritura" ? "escritura" : "lectura",
    };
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
  const tokens = sesionActual?.session;

  if (!tokens?.access_token || !tokens.refresh_token) {
    return { ok: false, error: "No hay sesión activa para guardar." };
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
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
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
 * Vuelve a la cuenta del superadmin y cierra la impersonación.
 * Restaura los tokens guardados antes de avisarle a la Edge Function.
 */
export async function salirDeSoporte(): Promise<{
  ok: boolean;
  error?: string;
}> {
  const cliente = getSupabaseClient();
  const sesion = leerCrudo();

  if (!cliente) return { ok: false, error: "Supabase no está configurado." };
  if (!sesion) return { ok: false, error: "No hay una sesión de soporte guardada." };
  if (!soporteVigente(sesion)) {
    limpiarSesionSoporte();
    return { ok: false, error: "La ventana de soporte venció. Volvé a entrar con Google." };
  }

  try {
    // No restaurar el handoff desde otra cuenta ni desde una pestaña que ya
    // cambió de usuario: sólo la cuenta impersonada puede cerrar el soporte.
    const { data: usuarioActual, error: usuarioError } =
      await cliente.auth.getUser();
    if (usuarioError || !usuarioActual.user) {
      limpiarSesionSoporte();
      return { ok: false, error: "La sesión actual ya no está disponible." };
    }
    if (!sesionSoporteCoincide(sesion, usuarioActual.user)) {
      limpiarSesionSoporte();
      return {
        ok: false,
        error:
          "La cuenta activa no coincide con la cuenta impersonada. Cerrá sesión e ingresá de nuevo.",
      };
    }

    const { error: sesionError } = await cliente.auth.setSession({
      access_token: sesion.accessToken,
      refresh_token: sesion.refreshToken,
    });

    if (sesionError) {
      // Si el refresh token ya no sirve, al menos limpiamos y pedimos login.
      limpiarSesionSoporte();
      return {
        ok: false,
        error: "Tu sesión de superadmin venció. Volvé a entrar con Google.",
      };
    }

    try {
      await cliente.functions.invoke("impersonar", {
        body: { accion: "finalizar", impersonacion_id: sesion.impersonacionId },
      });
    } catch {
      // La sesión ya está restaurada; el cierre se puede reintentar después.
    }

    limpiarSesionSoporte();
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "No pudimos volver a tu cuenta.",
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
  const tokens = sesionActual?.session;
  if (!tokens?.access_token || !tokens.refresh_token) {
    return { ok: false, error: "No hay sesión activa para guardar." };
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
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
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

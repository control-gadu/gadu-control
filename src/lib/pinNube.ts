import { getSupabaseClient } from "@/lib/supabase/client";

export interface EstadoPin {
  ok: boolean;
  hasPin: boolean;
  motivo?: string;
  error?: string;
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return typeof valor === "object" && valor !== null
    ? (valor as Record<string, unknown>)
    : null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

export interface ResultadoVerificarPin {
  ok: boolean;
  valido: boolean;
  motivo?: string;
  error?: string;
  /** El PIN quedó bloqueado temporalmente por demasiados intentos. */
  bloqueado?: boolean;
  /** Intentos restantes antes del bloqueo, cuando aplica. */
  restantes?: number;
  /** Segundos que faltan para poder reintentar, cuando está bloqueado. */
  reintentarEnSegundos?: number;
}

function numero(valor: unknown): number | null {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function negocioParaRpc(negocioId?: string | null): string | null {
  const id = typeof negocioId === "string" ? negocioId.trim() : "";
  return id || null;
}

export async function estadoPinSeguridad(
  negocioId?: string | null,
): Promise<EstadoPin> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, hasPin: false, error: "Supabase no configurado." };
  try {
    const { data, error } = await cliente.rpc("estado_pin_seguridad", {
      p_negocio_id: negocioParaRpc(negocioId),
    });
    if (error) {
      return {
        ok: false,
        hasPin: false,
        error:
          error.code === "42883"
            ? "Aplicá la Fase 26 para habilitar la Bóveda."
            : error.message,
      };
    }
    const fila = objeto(data);
    return { ok: fila?.ok !== false, hasPin: fila?.has_pin === true };
  } catch (error) {
    return {
      ok: false,
      hasPin: false,
      error: error instanceof Error ? error.message : "Error al leer el PIN.",
    };
  }
}

export async function verificarPinSeguridad(
  pin: string,
  negocioId?: string | null,
): Promise<ResultadoVerificarPin> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, valido: false, error: "Supabase no configurado." };
  try {
    const { data, error } = await cliente.rpc("verificar_pin_seguridad", {
      p_pin: pin,
      p_negocio_id: negocioParaRpc(negocioId),
    });
    if (error) return { ok: false, valido: false, error: error.message };
    const fila = objeto(data);
    if (!fila) {
      return {
        ok: false,
        valido: false,
        error: "Respuesta inesperada al verificar el PIN.",
      };
    }

    const motivo = texto(fila.motivo) ?? undefined;
    const bloqueado =
      fila.bloqueado === true || motivo === "pin_bloqueado";
    const restantes = numero(fila.restantes);
    const reintentar = numero(fila.reintentar_en_segundos);

    return {
      ok: fila.ok !== false,
      valido: fila.valido === true,
      motivo,
      bloqueado,
      restantes: restantes ?? undefined,
      reintentarEnSegundos: reintentar ?? undefined,
    };
  } catch (error) {
    return {
      ok: false,
      valido: false,
      error: error instanceof Error ? error.message : "Error al verificar.",
    };
  }
}

export async function actualizarPinSeguridad(
  pin: string,
  negocioId?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const { data, error } = await cliente.rpc("actualizar_pin_seguridad", {
      p_nuevo_pin: pin,
      p_negocio_id: negocioParaRpc(negocioId),
    });
    if (error) return { ok: false, error: error.message };
    const fila = objeto(data);
    if (fila?.ok === false) {
      return {
        ok: false,
        error:
          texto(fila.motivo) === "pin_invalido"
            ? "El PIN debe tener entre 4 y 6 dígitos."
            : "No se pudo guardar el PIN.",
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Error al guardar el PIN.",
    };
  }
}

/** Envía el email de recuperación de Supabase Auth a la cuenta actual. */
export async function enviarEmailRecuperacionPin(): Promise<{
  ok: boolean;
  email?: string;
  error?: string;
}> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const { data, error } = await cliente.rpc("email_recuperacion_pin");
    if (error) return { ok: false, error: error.message };
    const fila = objeto(data);
    const email = texto(fila?.email);
    if (!email) return { ok: false, error: "No encontramos el email de tu cuenta." };

    const origen =
      typeof window !== "undefined" ? window.location.origin : undefined;
    const { error: envioError } = await cliente.auth.resetPasswordForEmail(email, {
      redirectTo: origen
        ? `${origen}/auth/callback?next=${encodeURIComponent("/admin?resetPin=1")}`
        : undefined,
    });
    if (envioError) return { ok: false, email, error: envioError.message };
    return { ok: true, email };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Error al enviar el email.",
    };
  }
}

import { getSupabaseClient } from "@/lib/supabase/client";
import {
  combinarDatosCobro,
  datosDeCobro,
  normalizarWhatsappCobro,
  type DatosCobro,
} from "@/lib/pagosInfo";

/**
 * Configuración de cobro editable desde Superadmin.
 *
 * Fuente principal: RPC `datos_cobro_plataforma()`.
 * Fallback: `datosDeCobro()` (variables NEXT_PUBLIC_*) para instalaciones que
 * todavía no aplicaron la migración. La caché y la promesa compartida evitan
 * repetir la RPC en cada modal o navegación.
 */
export interface ConfiguracionCobro extends DatosCobro {
  mensaje: string | null;
  fuente: "nube" | "entorno";
}

const TTL_MS = 60_000;
let cache: { valor: ConfiguracionCobro; vence: number } | null = null;
let enCurso: Promise<ConfiguracionCobro> | null = null;

function texto(valor: unknown, max = 500): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim().slice(0, max);
  return limpio || null;
}

function desdeEntorno(): ConfiguracionCobro {
  const base = datosDeCobro();
  return { ...base, mensaje: null, fuente: "entorno" };
}

function desdeFila(valor: unknown): ConfiguracionCobro | null {
  if (!valor || typeof valor !== "object") return null;
  const fila = valor as Record<string, unknown>;
  if (fila.ok === false) return null;

  const alias = texto(fila.alias, 120);
  const cbu = texto(fila.cbu, 40);
  const whatsapp = normalizarWhatsappCobro(texto(fila.whatsapp, 40));
  return {
    alias,
    cbu,
    whatsapp,
    mensaje: texto(fila.mensaje, 500),
    configurado: Boolean(alias || cbu || whatsapp),
    fuente: "nube",
  };
}

export async function consultarConfiguracionCobro(): Promise<ConfiguracionCobro> {
  if (cache && Date.now() < cache.vence) return cache.valor;
  if (enCurso) return enCurso;

  const promesa = (async () => {
    const fallback = desdeEntorno();
    const cliente = getSupabaseClient();
    if (!cliente) return fallback;

    try {
      const { data, error } = await cliente.rpc("datos_cobro_plataforma");
      if (error) return fallback;
      const fila = desdeFila(data);
      if (!fila) return fallback;
      return {
        ...combinarDatosCobro(fila, fallback),
        mensaje: fila.mensaje ?? fallback.mensaje,
        fuente: "nube" as const,
      };
    } catch {
      return fallback;
    }
  })()
    .then((valor) => {
      cache = { valor, vence: Date.now() + TTL_MS };
      return valor;
    })
    .finally(() => {
      enCurso = null;
    });

  enCurso = promesa;
  return promesa;
}

export async function guardarConfiguracionCobro(input: {
  alias: string;
  cbu: string;
  whatsapp: string;
  mensaje: string;
}): Promise<{ ok: boolean; error?: string }> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };

  try {
    const { data, error } = await cliente.rpc(
      "admin_guardar_configuracion_cobro",
      {
        p_alias: input.alias.trim(),
        p_cbu: input.cbu.trim(),
        p_whatsapp: input.whatsapp.trim(),
        p_mensaje: input.mensaje.trim() || null,
      },
    );
    if (error) {
      return {
        ok: false,
        error: /PGRST202|does not exist|could not find the function/i.test(
          error.message,
        )
          ? "Falta aplicar la migración de configuración de cobro."
          : error.message,
      };
    }
    const fila = data as Record<string, unknown> | null;
    if (!fila || fila.ok === false) {
      return { ok: false, error: "No pudimos guardar la configuración." };
    }
    cache = null;
    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      error:
        fallo instanceof Error ? fallo.message : "No pudimos guardar la configuración.",
    };
  }
}

export function olvidarConfiguracionCobro(): void {
  cache = null;
  enCurso = null;
}

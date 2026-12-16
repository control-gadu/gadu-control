import { getSupabaseClient } from "@/lib/supabase/client";
import {
  configuracionSupabasePublica,
  getSupabasePublico,
} from "@/lib/supabase/publico";
import {
  esFaltaSql,
  mensajeRpcNoOk,
  parseTraficoAdmin,
  parseTraficoGlobal,
  parseTraficoNegocio,
  parseTraficoSuperadmin,
  type DiasTrafico,
  type EventoTrafico,
  type TraficoAdmin,
  type TraficoGlobal,
  type TraficoNegocio,
  type TraficoSuperadmin,
} from "./trafico";
import {
  almacenSesion,
  claveVisita,
  claveVista,
  marcarRegistrado,
  permiteRegistrar,
} from "./traficoLocal";

/**
 * Tráfico del catálogo (Fase 83).
 *
 * - `registrarEventoCatalogo`: escritura anónima y silenciosa; dedupe local de
 *   visita/vista (6 h) para no inflar Disk IO. Nunca lanza ni bloquea la UI.
 * - `consultarTraficoAdmin` / `consultarTraficoSuperadmin`: una sola RPC por
 *   apertura de panel, con los contadores ya agregados.
 *
 * Si la Fase 83 no está aplicada, las lecturas devuelven `sinSql` y la UI
 * oculta el bloque.
 */

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ResultadoTrafico<T> =
  | { ok: true; trafico: T }
  | { ok: false; error: string; sinSql?: boolean };

function detalleError(error: {
  message: string;
  code?: string | null;
}): string {
  const mensaje = String(error.message ?? "").trim() || "Error de la base.";
  return error.code ? `[${error.code}] ${mensaje}` : mensaje;
}

function diasValidos(dias: DiasTrafico | number): number {
  const n = Number(dias);
  if (!Number.isFinite(n)) return 30;
  return Math.min(365, Math.max(1, Math.trunc(n)));
}

/**
 * Registra visita, vista o clic del catálogo. Sin datos personales.
 *
 * Devuelve `true` si se envió el evento; `false` si se deduplicó localmente o
 * si no hay Supabase. Los errores de red se ignoran a propósito.
 */
export async function registrarEventoCatalogo(
  slug: string | null | undefined,
  evento: EventoTrafico,
  productoId?: string | null,
  segundos?: number | null,
): Promise<boolean> {
  if (typeof window === "undefined") return false;

  const negocioSlug = String(slug ?? "").trim();
  if (!negocioSlug) return false;

  const producto = String(productoId ?? "").trim();
  if (evento === "vista" && !UUID.test(producto)) return false;

  const almacen = almacenSesion();
  const clave =
    evento === "visita"
      ? claveVisita(negocioSlug)
      : evento === "vista"
        ? claveVista(producto)
        : null;

  if (clave && !permiteRegistrar(almacen, clave)) return false;

  const cliente = getSupabasePublico();
  if (!cliente) return false;

  try {
    const { error } = await cliente.rpc("registrar_evento_catalogo", {
      p_slug: negocioSlug,
      p_evento: evento,
      p_producto_id:
        evento === "vista" || evento === "click_whatsapp" || evento === "click_compartir"
          ? UUID.test(producto)
            ? producto
            : null
          : null,
      p_segundos: segundos == null ? null : Math.round(segundos),
    });
    if (error) return false;
    if (clave) marcarRegistrado(almacen, clave);
    return true;
  } catch {
    return false;
  }
}

/**
 * Envía el tiempo visible de una sesión. Usa `fetch` con `keepalive` para
 * sobrevivir al cierre/ocultamiento de la pestaña; si el navegador no lo
 * soporta, el error se ignora. No identifica al visitante.
 */
export async function registrarTiempoCatalogo(
  slug: string | null | undefined,
  segundos: number,
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const negocioSlug = String(slug ?? "").trim();
  const total = Math.min(1800, Math.max(1, Math.round(Number(segundos))));
  if (!negocioSlug || !Number.isFinite(total)) return false;

  const config = configuracionSupabasePublica();
  if (!config) return false;

  try {
    const respuesta = await fetch(
      `${config.url}/rest/v1/rpc/registrar_evento_catalogo`,
      {
        method: "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          apikey: config.anonKey,
          Authorization: `Bearer ${config.anonKey}`,
        },
        body: JSON.stringify({
          p_slug: negocioSlug,
          p_evento: "tiempo",
          p_producto_id: null,
          p_segundos: total,
        }),
      },
    );
    return respuesta.ok;
  } catch {
    return false;
  }
}

export async function consultarTraficoAdmin(
  dias: DiasTrafico | number = 30,
): Promise<ResultadoTrafico<TraficoAdmin>> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };

  try {
    const { data, error } = await cliente.rpc("trafico_catalogo_admin", {
      p_dias: diasValidos(dias),
    });
    if (error) {
      const sinSql = esFaltaSql(error.message, error.code);
      return {
        ok: false,
        sinSql,
        error: sinSql
          ? "Falta aplicar el SQL de la Fase 83 para ver el tráfico."
          : `No pudimos leer el tráfico del catálogo: ${detalleError(error)}`,
      };
    }
    const trafico = parseTraficoAdmin(data);
    if (!trafico) {
      return {
        ok: false,
        error:
          mensajeRpcNoOk(data) ?? "No pudimos leer el tráfico del catálogo.",
      };
    }
    return { ok: true, trafico };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

export async function consultarTraficoSuperadmin(
  dias: DiasTrafico | number = 30,
): Promise<ResultadoTrafico<TraficoSuperadmin>> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };

  try {
    const { data, error } = await cliente.rpc("admin_trafico_saas", {
      p_dias: diasValidos(dias),
    });
    if (error) {
      const sinSql = esFaltaSql(error.message, error.code);
      return {
        ok: false,
        sinSql,
        error: sinSql
          ? "Falta aplicar el SQL de la Fase 83 para ver el tráfico."
          : `No pudimos leer el tráfico global: ${detalleError(error)}`,
      };
    }
    const trafico = parseTraficoSuperadmin(data);
    if (!trafico) {
      return {
        ok: false,
        error:
          mensajeRpcNoOk(data) ?? "No pudimos leer el tráfico global.",
      };
    }
    return { ok: true, trafico };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

export async function consultarTraficoGlobal(
  dias: DiasTrafico | number = 30,
): Promise<ResultadoTrafico<TraficoGlobal>> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };

  try {
    const { data, error } = await cliente.rpc(
      "admin_trafico_catalogo_global",
      { p_dias: diasValidos(dias) },
    );
    if (error) {
      const sinSql = esFaltaSql(error.message, error.code);
      return {
        ok: false,
        sinSql,
        error: sinSql
          ? "Falta aplicar la Fase 108 para ver la analítica del catálogo."
          : `No pudimos leer la analítica global: ${detalleError(error)}`,
      };
    }
    const trafico = parseTraficoGlobal(data);
    if (!trafico) {
      return {
        ok: false,
        error:
          mensajeRpcNoOk(data) ?? "No pudimos leer la analítica global.",
      };
    }
    return { ok: true, trafico };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

export async function consultarTraficoNegocio(
  negocioId: string,
  dias: DiasTrafico | number = 30,
): Promise<ResultadoTrafico<TraficoNegocio>> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  const id = String(negocioId ?? "").trim();
  if (!UUID.test(id)) return { ok: false, error: "Negocio inválido." };

  try {
    const { data, error } = await cliente.rpc("admin_trafico_negocio", {
      p_negocio_id: id,
      p_dias: diasValidos(dias),
    });
    if (error) {
      const sinSql = esFaltaSql(error.message, error.code);
      return {
        ok: false,
        sinSql,
        error: sinSql
          ? "Falta aplicar la Fase 108 para ver la analítica del negocio."
          : `No pudimos leer la analítica del negocio: ${detalleError(error)}`,
      };
    }
    const trafico = parseTraficoNegocio(data);
    if (!trafico) {
      return {
        ok: false,
        error:
          mensajeRpcNoOk(data) ?? "No pudimos leer la analítica del negocio.",
      };
    }
    return { ok: true, trafico };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

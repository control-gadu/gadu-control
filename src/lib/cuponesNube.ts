import { getSupabaseClient } from "@/lib/supabase/client";
import { getAccesoActual } from "@/lib/accesoActual";

export interface CuponCreado {
  codigo: string;
  diasDuracion: number;
  montoSaldo: number;
  usosTotales: number;
  usosRestantes: number;
  planNombre?: string | null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function numero(valor: unknown): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

export async function generarCupon(
  dias: number,
  monto: number,
  usos: number,
  planId?: string | null,
): Promise<{ ok: boolean; cupon?: CuponCreado; error?: string; sinSql?: boolean }> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  const conPlan = Boolean(planId);
  try {
    const { data, error } = await cliente.rpc(
      conPlan ? "admin_generar_cupon_plan" : "admin_generar_cupon",
      conPlan
        ? { p_dias: dias, p_monto: monto, p_usos: usos, p_plan_id: planId }
        : { p_dias: dias, p_monto: monto, p_usos: usos },
    );
    if (error) {
      return {
        ok: false,
        sinSql: /PGRST202|does not exist|could not find the function/i.test(
          error.message,
        ),
        error: error.message,
      };
    }
    if (typeof data !== "object" || data === null) {
      return { ok: false, error: "Respuesta inesperada." };
    }
    const fila = data as Record<string, unknown>;
    if (fila.ok === false) {
      return { ok: false, error: texto(fila.motivo) ?? "No se pudo generar." };
    }
    const codigo = texto(fila.codigo);
    if (!codigo) return { ok: false, error: "No se generó un código." };
    return {
      ok: true,
      cupon: {
        codigo,
        diasDuracion: Math.trunc(numero(fila.dias_duracion)),
        montoSaldo: numero(fila.monto_saldo),
        usosTotales: Math.trunc(numero(fila.usos_totales)),
        usosRestantes: Math.trunc(numero(fila.usos_restantes)),
        planNombre: texto(fila.plan_nombre),
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Error al generar cupón.",
    };
  }
}

export interface CodigoGadu {
  codigo: string;
  planNombre: string | null;
  planId: string | null;
  planCodigo?: string | null;
  reutilizado: boolean;
  fechaVisibleHasta: string | null;
  fechaCorteReal: string | null;
}

function codigoGaduDe(data: unknown): CodigoGadu | null {
  if (!data || typeof data !== "object") return null;
  const fila = data as Record<string, unknown>;
  if (fila.ok === false) return null;
  const codigo = texto(fila.codigo);
  if (!codigo) return null;
  return {
    codigo,
    planNombre: texto(fila.plan_nombre),
    planId: texto(fila.plan_id),
    planCodigo: texto(fila.plan_codigo),
    reutilizado: fila.reutilizado === true,
    fechaVisibleHasta: texto(fila.fecha_visible_hasta),
    fechaCorteReal: texto(fila.fecha_corte_real),
  };
}

export async function generarCodigoGadu(
  negocioId: string,
  planCodigo: "pro" | "premium",
): Promise<{ ok: boolean; codigo?: CodigoGadu; error?: string; sinSql?: boolean }> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const { data, error } = await cliente.rpc("admin_generar_codigo_gadu", {
      p_negocio_id: negocioId,
      p_plan_codigo: planCodigo,
    });
    if (error) {
      return {
        ok: false,
        sinSql: /PGRST202|does not exist|could not find the function/i.test(
          error.message,
        ),
        error: error.message,
      };
    }
    const codigo = codigoGaduDe(data);
    return codigo
      ? { ok: true, codigo }
      : { ok: false, error: "No se pudo generar el código GADU." };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error al generar el código.",
    };
  }
}

export async function rehabilitarCodigoGadu(
  negocioId: string,
  planCodigo: "pro" | "premium",
): Promise<{ ok: boolean; codigo?: CodigoGadu; error?: string; sinSql?: boolean }> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const { data, error } = await cliente.rpc("admin_rehabilitar_gadu", {
      p_negocio_id: negocioId,
      p_plan_codigo: planCodigo,
    });
    if (error) {
      return {
        ok: false,
        sinSql: /PGRST202|does not exist|could not find the function/i.test(
          error.message,
        ),
        error: error.message,
      };
    }
    const codigo = codigoGaduDe(data);
    return codigo
      ? { ok: true, codigo }
      : { ok: false, error: "No se pudo rehabilitar el ciclo." };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error al rehabilitar.",
    };
  }
}

/**
 * Lee el código GADU existente del negocio sin generarlo ni modificarlo.
 * `noExiste` distingue "todavía no hay código" de un error real.
 */
export async function consultarCodigoGadu(
  negocioId: string,
): Promise<{
  ok: boolean;
  codigo?: CodigoGadu;
  noExiste?: boolean;
  error?: string;
  sinSql?: boolean;
}> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const { data, error } = await cliente.rpc("admin_codigo_gadu", {
      p_negocio_id: negocioId,
    });
    if (error) {
      return {
        ok: false,
        sinSql: /PGRST202|does not exist|could not find the function/i.test(
          error.message,
        ),
        error: error.message,
      };
    }
    if (typeof data !== "object" || data === null) {
      return { ok: false, error: "Respuesta inesperada." };
    }
    const fila = data as Record<string, unknown>;
    if (fila.ok === false) {
      return {
        ok: false,
        noExiste: texto(fila.motivo) === "no_existe",
        error: texto(fila.motivo) ?? "No se pudo leer el código.",
      };
    }
    const codigo = codigoGaduDe(data);
    return codigo
      ? { ok: true, codigo }
      : { ok: false, error: "Respuesta inesperada." };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error al leer el código.",
    };
  }
}

export async function canjearCupon(
  codigo: string,
): Promise<{
  ok: boolean;
  motivo?: string;
  diasAgregados?: number;
  montoAgregado?: number;
  saldoDisponible?: number;
  planNombre?: string | null;
  fechaVisibleHasta?: string | null;
  fechaCorteReal?: string | null;
  esLifetime?: boolean;
  error?: string;
}> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("canjear_cupon_prepago", {
          p_codigo: codigo.trim(),
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("canjear_cupon_prepago", {
          p_codigo: codigo.trim(),
        });
    if (error) return { ok: false, error: error.message };
    if (typeof data !== "object" || data === null) {
      return { ok: false, error: "Respuesta inesperada." };
    }
    const fila = data as Record<string, unknown>;
    return {
      ok: fila.ok !== false,
      motivo: texto(fila.motivo) ?? undefined,
      diasAgregados: Math.trunc(numero(fila.dias_agregados)),
      montoAgregado: numero(fila.monto_agregado),
      saldoDisponible: numero(fila.saldo_disponible),
      planNombre: texto(fila.plan_nombre),
      fechaVisibleHasta: texto(fila.fecha_visible_hasta),
      fechaCorteReal:
        texto(fila.fecha_corte_real) ?? texto(fila.fecha_vencimiento),
      esLifetime: fila.es_lifetime === true || fila.motivo === "es_founder",
      error:
        fila.ok === false
          ? texto(fila.motivo) ?? "Código inválido."
          : undefined,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Error al canjear.",
    };
  }
}

/**
 * Mensaje humano para el canje.
 *
 * El RPC devuelve `codigo_invalido` tanto para inexistente, agotado o inactivo:
 * no se enumeran estados. Los errores de red/SQL también caen en un texto
 * genérico para no exponer detalles internos.
 */
export function mensajeCanjeCupon(
  motivo?: string | null,
  error?: string | null,
): string {
  switch ((motivo ?? "").trim()) {
    case "codigo_invalido":
      return "El código no es válido, ya se usó o está agotado.";
    case "sin_negocio":
      return "Tu cuenta todavía no tiene un negocio activo. Terminá el alta y volvé a intentar.";
    case "sin_sesion":
      return "Se venció la sesión: volvé a iniciar sesión y probá de nuevo.";
    default:
      break;
  }

  const detalle = (error ?? "").toLowerCase();
  if (detalle.includes("supabase no configurado")) {
    return "El servicio de suscripciones no está configurado.";
  }
  return "No pudimos canjear el código ahora. Revisá la conexión e intentá de nuevo.";
}

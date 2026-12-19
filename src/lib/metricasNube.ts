import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Métricas SaaS de la plataforma (Fase 12).
 *
 * El superadmin las lee de la RPC `admin_metricas_saas()` (jsonb). Igual que el
 * resto de la app, este módulo **nunca lanza**: devuelve un resultado tipado y
 * distingue "falta el SQL" (`sin_sql`) de un error real, para que la UI degrade
 * sin romper el panel.
 *
 * El parser es puro y se exporta para los tests de `node --test`. El cliente de
 * Supabase se carga de forma perezosa dentro de `obtenerMetricasSaas` para que
 * importar este módulo en Node no arrastre `@supabase/ssr`.
 */

/** Fila de plan dentro de las métricas (mrr = negocios × precio). */
export interface PlanMetricaSaas {
  nombre: string;
  precioUsd: number;
  negocios: number;
  mrrUsd: number;
}

/** Números saneados del Command Center. */
export interface MetricasSaas {
  /** MRR = planes activos pagos; el trial y los Founders no suman. */
  mrrUsd: number;
  negociosTotal: number;
  /** Negocios activos no trial: pagos + Freemium (excluye Founders). */
  negociosActivos: number;
  /** Negocios en trial que facturarían (excluye Founders). */
  negociosTrial: number;
  negociosVencidos: number;
  /** Fase A: negocios con licencia Founder/Lifetime vigente. */
  foundersTotal?: number;
  /** Fase A: Founders con al menos un miembro activo (negocio en uso). */
  foundersActivos?: number;
  ventasTotal: number;
  clientesTotal: number;
  productosTotal: number;
  planes: PlanMetricaSaas[];
}

export interface ResultadoMetricasSaas {
  ok: boolean;
  metricas?: MetricasSaas;
  motivo?: "sin_sql" | "sin_sesion" | "no_superadmin" | "error";
  error?: string;
}

/* -------------------------------------------------------------------------- */
/* Parser puro (testeable en Node)                                            */
/* -------------------------------------------------------------------------- */

/** Convierte jsonb/objeto/array/string JSON en objeto. Array = primera fila. */
function comoObjeto(valor: unknown): Record<string, unknown> | null {
  if (typeof valor === "string") {
    try {
      return comoObjeto(JSON.parse(valor));
    } catch {
      return null;
    }
  }
  if (Array.isArray(valor)) {
    return valor.length > 0 ? comoObjeto(valor[0]) : null;
  }
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

/** Número saneado: acepta number o string numérico; negativos/raros → 0. */
function numero(valor: unknown): number {
  const n =
    typeof valor === "number"
      ? valor
      : typeof valor === "string"
        ? Number(valor)
        : NaN;
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

function entero(valor: unknown): number {
  return Math.trunc(numero(valor));
}

/** Acepta snake_case (contrato) y camelCase (respuestas viejas/tolerancia). */
function campo(
  fila: Record<string, unknown>,
  snake: string,
  camel?: string,
): unknown {
  const valor = fila[snake];
  if (valor !== undefined && valor !== null) return valor;
  return camel ? fila[camel] : undefined;
}

function planDesdeFila(valor: unknown): PlanMetricaSaas | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;

  return {
    nombre: texto(fila.nombre) ?? "Plan",
    precioUsd: numero(campo(fila, "precio_usd", "precioUsd")),
    negocios: entero(campo(fila, "negocios")),
    mrrUsd: numero(campo(fila, "mrr_usd", "mrrUsd")),
  };
}

/**
 * Parsea la respuesta de `admin_metricas_saas`.
 *
 * Tolera jsonb/objeto/array, `{ ok, metricas: {...} }` y faltantes (que quedan
 * en 0). Devuelve `null` si no hay ningún objeto usable.
 */
export function parsearMetricasSaas(valor: unknown): MetricasSaas | null {
  const crudo = comoObjeto(valor);
  if (!crudo) return null;

  // Algunas respuestas envuelven las métricas en `metricas`; el contrato las
  // devuelve directo. Si vienen anidadas, las preferimos.
  const fila = comoObjeto(crudo.metricas) ?? crudo;

  const planesCrudos = Array.isArray(fila.planes) ? fila.planes : [];
  const planes = planesCrudos
    .map((plan) => planDesdeFila(plan))
    .filter((plan): plan is PlanMetricaSaas => plan !== null);

  return {
    mrrUsd: numero(campo(fila, "mrr_usd", "mrrUsd")),
    negociosTotal: entero(campo(fila, "negocios_total", "negociosTotal")),
    negociosActivos: entero(campo(fila, "negocios_activos", "negociosActivos")),
    negociosTrial: entero(campo(fila, "negocios_trial", "negociosTrial")),
    negociosVencidos: entero(
      campo(fila, "negocios_vencidos", "negociosVencidos"),
    ),
    foundersTotal: entero(campo(fila, "founders_total", "foundersTotal")),
    foundersActivos: entero(campo(fila, "founders_activos", "foundersActivos")),
    ventasTotal: entero(campo(fila, "ventas_total", "ventasTotal")),
    clientesTotal: entero(campo(fila, "clientes_total", "clientesTotal")),
    productosTotal: entero(campo(fila, "productos_total", "productosTotal")),
    planes,
  };
}

/* -------------------------------------------------------------------------- */
/* Llamada a la nube                                                          */
/* -------------------------------------------------------------------------- */

/** Error de PostgREST cuando la función todavía no existe. */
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
    (mensaje.includes("admin_metricas_saas") &&
      (mensaje.includes("does not exist") || mensaje.includes("schema cache")))
  );
}

function motivoConocido(valor: unknown): ResultadoMetricasSaas["motivo"] {
  if (valor === "sin_sql" || valor === "sin_sesion" || valor === "no_superadmin") {
    return valor;
  }
  return "error";
}

/**
 * Lee las métricas SaaS desde Supabase.
 *
 * No lanza: sin Supabase configurado o sin la RPC devuelve `ok: false` con un
 * motivo que la UI traduce ("métricas no disponibles").
 */
export async function obtenerMetricasSaas(): Promise<ResultadoMetricasSaas> {
  let cliente: SupabaseClient | null = null;

  try {
    // Import perezoso: mantiene este módulo libre de dependencias de browser
    // para que el parser se pueda testear con `node --test`.
    const modulo = await import("@/lib/supabase/client");
    cliente = modulo.getSupabaseClient();
  } catch {
    cliente = null;
  }

  if (!cliente) {
    return {
      ok: false,
      motivo: "sin_sql",
      error: "Supabase no está configurado en esta instalación.",
    };
  }

  try {
    const { data, error } = await cliente.rpc("admin_metricas_saas");

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (cuerpo && cuerpo.ok === false) {
      return {
        ok: false,
        motivo: motivoConocido(texto(cuerpo.motivo)),
        error: texto(cuerpo.detalle) ?? undefined,
      };
    }

    const metricas = parsearMetricasSaas(data);
    if (!metricas) {
      return {
        ok: false,
        motivo: "error",
        error: "La base no devolvió métricas.",
      };
    }

    return { ok: true, metricas };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

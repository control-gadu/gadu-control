import { db } from "@/db/dexie";
import { getAccesoActual } from "@/lib/accesoActual";
import { normalizarModulos, type ModulosNegocio } from "@/lib/modulosNube";
import {
  diasRestantesHasta,
  estaVencida,
  evaluarSuscripcion,
  LIMITE_ILIMITADO,
  MENSAJE_FOUNDER_NO_RECARGA,
  mensajeErrorFounder,
  type EstadoSuscripcion,
  type MotivoBloqueo,
  type PlanSuscripcion,
  type Suscripcion,
  type UsoSuscripcion,
} from "@/lib/suscripcion";
import {
  deserializarSuscripcion,
  serializarSuscripcion,
  SUSCRIPCION_SETTINGS_KEY,
} from "@/lib/suscripcionActual";
import {
  getSupabaseClient,
  getSupabaseSessionConTiempo,
} from "@/lib/supabase/client";

/**
 * Lectura y operaciones de suscripciones contra Supabase (Fase 4).
 *
 * - Cliente: `mi_suscripcion()` (RPC SECURITY DEFINER), que devuelve plan,
 *   estado, saldo, límites y uso del negocio de la persona logueada.
 * - Superadmin: `admin_negocios()`, `cargar_saldo_negocio(...)` y el CRUD de
 *   `planes` (con RLS de superadmin).
 *
 * Igual que el resto de la app, **nunca lanza**: devuelve un resultado tipado.
 * Si la Fase 4 no está aplicada en la base, el motivo es `"sin_sql"` para que
 * la UI lo explique.
 */

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function numero(valor: unknown): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function booleano(valor: unknown): boolean {
  return valor === true || valor === "true";
}

function estadoDe(valor: unknown): EstadoSuscripcion {
  return valor === "trial" ||
    valor === "activo" ||
    valor === "vencido" ||
    valor === "cancelado"
    ? valor
    : "trial";
}

function motivoDe(valor: unknown): MotivoBloqueo {
  return valor === "vencida" || valor === "sin_saldo" || valor === "sin_suscripcion"
    ? valor
    : "ok";
}

function planDe(valor: unknown): PlanSuscripcion | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const id = texto(fila.id);
  if (!id) return null;

  const codigo = texto(fila.codigo ?? fila.plan_codigo) ?? undefined;
  const precioUsd = numero(fila.precio_usd ?? fila.precioUsd);
  const limiteProductosCrudo = Number(
    fila.limite_productos ?? fila.limiteProductos,
  );
  const limiteProductos =
    Number.isFinite(limiteProductosCrudo) && limiteProductosCrudo >= 0
      ? Math.trunc(limiteProductosCrudo)
      : codigo === "premium"
        ? 1_000
        : codigo === "pro"
          ? 100
          : 30;

  return {
    id,
    codigo,
    nombre: texto(fila.nombre) ?? "Plan",
    precioUsd,
    precioBaseUsd: (() => {
      const crudo = Number(fila.precio_base_usd ?? fila.precioBaseUsd);
      return Number.isFinite(crudo) && crudo > 0
        ? Math.round(crudo * 100) / 100
        : null;
    })(),
    limiteEmpleados: Math.max(
      0,
      Math.trunc(numero(fila.limite_empleados ?? fila.limiteEmpleados)),
    ),
    limiteRevendedores: Math.max(
      0,
      Math.trunc(numero(fila.limite_revendedores ?? fila.limiteRevendedores)),
    ),
    limiteProductos,
    liberaLanding:
      fila.libera_landing === true ||
      fila.libera_landing === "true" ||
      fila.liberaLanding === true,
    temasLanding: Array.isArray(fila.temas_landing)
      ? (fila.temas_landing as string[])
      : Array.isArray(fila.temasLanding)
        ? (fila.temasLanding as string[])
        : [],
    disenosLanding: Array.isArray(fila.disenos_landing)
      ? (fila.disenos_landing as string[])
      : Array.isArray(fila.disenosLanding)
        ? (fila.disenosLanding as string[])
        : [],
    diasDuracion: Math.max(
      1,
      Math.trunc(numero(fila.dias_duracion ?? fila.diasDuracion)),
    ),
    activo: fila.activo === undefined ? undefined : booleano(fila.activo),
    esGratis:
      fila.es_gratis === true ||
      fila.es_gratis === "true" ||
      fila.esGratis === true ||
      precioUsd === 0,
  };
}

function usoDe(valor: unknown): UsoSuscripcion {
  const fila = comoObjeto(valor);
  return {
    administradores: Math.max(
      0,
      Math.trunc(numero(fila?.administradores)),
    ),
    empleados: Math.max(0, Math.trunc(numero(fila?.empleados))),
    revendedores: Math.max(0, Math.trunc(numero(fila?.revendedores))),
  };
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
    mensaje.includes("function public.")
  );
}

/* -------------------------------------------------------------------------- */
/* Cache local de la suscripción (ligero, TTL corto)                          */
/* -------------------------------------------------------------------------- */

// TTL corto para permitir reinicios rápidos pero evitar picos de traffic
const CACHE_TTL_MS = 2_000;

// Estado de caché del último resultado (solo lectura, no thread-safe pero sirve)
let cacheMiSuscripcion: {
  timestamp: number;
  resultado: ResultadoMiSuscripcion;
} | null = null;

export async function leerSuscripcionCache(): Promise<Suscripcion | null> {
  try {
    const fila = await db.settings.get(SUSCRIPCION_SETTINGS_KEY);
    return deserializarSuscripcion(fila?.value);
  } catch {
    return null;
  }
}

export async function guardarSuscripcionCache(
  suscripcion: Suscripcion,
): Promise<void> {
  try {
    await db.settings.put({
      key: SUSCRIPCION_SETTINGS_KEY,
      value: serializarSuscripcion(suscripcion),
      updated_at: new Date().toISOString(),
    });
  } catch {
    /* sin IndexedDB la app sigue funcionando: se consulta al abrir */
  }
}

async function usuarioActual(): Promise<string | null> {
  try {
    const sesion = await getSupabaseSessionConTiempo(6000);
    return sesion?.user?.id ?? null;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Cliente: mi suscripción                                                    */
/* -------------------------------------------------------------------------- */

export interface ResultadoMiSuscripcion {
  ok: boolean;
  suscripcion?: Suscripcion;
  motivo?: "sin_negocio" | "sin_sesion" | "sin_sql" | "error";
  error?: string;
}

function parseSuscripcion(valor: unknown): Suscripcion | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;

  const plan = planDe(fila.plan);
  const negocioId = texto(fila.negocio_id ?? fila.negocioId);
  const nombreNegocio = texto(fila.nombre_negocio ?? fila.nombreNegocio) ?? "";
  const sus = comoObjeto(fila.suscripcion);
  if (!plan || !negocioId || !sus) return null;

  const estado = estadoDe(sus.estado);
  const esLifetime = booleano(sus.es_lifetime);
  const esPruebaPro =
    booleano(fila.es_prueba_pro) || booleano(sus.es_prueba_pro);
  const proTrialHasta =
    texto(fila.pro_trial_hasta) ?? texto(sus.pro_trial_hasta);
  const proTrialUsado =
    booleano(fila.pro_trial_usado) || booleano(sus.pro_trial_usado);
  const esGratis =
    !esPruebaPro &&
    (booleano(fila.es_gratis) ||
      plan.esGratis === true ||
      plan.codigo === "freemium" ||
      plan.nombre.trim().toLowerCase() === "freemium");
  const lifetimeOtorgadoEn = texto(sus.lifetime_otorgado_en);
  const lifetimeMotivo = texto(sus.lifetime_motivo);
  // El SQL manda el flag; si la base todavía no tiene la Fase A, un Founder
  // igual es ilimitado (la Fase 24 ya lo trataba así).
  const limitesIlimitados = booleano(sus.limites_ilimitados) || esLifetime;
  const fechaVencimiento = texto(sus.fecha_vencimiento);
  const fechaVisibleHasta =
    texto(sus.fecha_visible_hasta) ?? texto(fila.fecha_visible_hasta) ?? fechaVencimiento;
  const diasVisiblesRestantes =
    fila.dias_visibles_restantes === undefined
      ? diasRestantesHasta(fechaVisibleHasta)
      : Math.max(0, Math.trunc(numero(fila.dias_visibles_restantes)));
  const saldoDisponible = Math.max(0, numero(sus.saldo_disponible));
  const evaluado = evaluarSuscripcion({
    estado,
    fechaVencimiento,
    saldoDisponible,
    esLifetime,
    esGratis,
    esPruebaPro,
    proTrialHasta,
    planCodigo: plan.codigo ?? null,
  });

  const uso = usoDe(fila.uso);
  const limites = comoObjeto(fila.limites);

  return {
    negocioId,
    nombreNegocio,
    plan,
    esLifetime,
    lifetimeOtorgadoEn,
    lifetimeMotivo,
    limitesIlimitados,
    estado,
    esGratis,
    esPruebaPro,
    proTrialHasta,
    proTrialUsado,
    estadoEfectivo: estadoDe(fila.estado_efectivo) ?? evaluado.estadoEfectivo,
    fechaInicio: texto(sus.fecha_inicio),
    fechaVencimiento: fechaVencimiento ?? new Date(0).toISOString(),
    fechaVisibleHasta,
    diasVisiblesRestantes,
    enGracia:
      booleano(fila.en_gracia) ||
      (fechaVisibleHasta !== null &&
        estaVencida(fechaVisibleHasta) &&
        !evaluado.vencida),
    saldoDisponible,
    diasRestantes:
      esGratis || esLifetime
        ? evaluado.diasRestantes
        : fila.dias_restantes === undefined
          ? evaluado.diasRestantes
          : Math.max(0, Math.trunc(numero(fila.dias_restantes))),
    vencida: fila.vencida === undefined ? evaluado.vencida : booleano(fila.vencida),
    bloqueada:
      fila.bloqueada === undefined ? evaluado.bloqueada : booleano(fila.bloqueada),
    motivo:
      fila.motivo === undefined
        ? evaluado.motivo
        : motivoDe(fila.motivo),
    uso,
    limites: {
      empleados: limitesIlimitados
        ? LIMITE_ILIMITADO
        : limites?.empleados === undefined
          ? plan.limiteEmpleados
          : Math.max(0, Math.trunc(numero(limites.empleados))),
      revendedores: limitesIlimitados
        ? LIMITE_ILIMITADO
        : limites?.revendedores === undefined
          ? plan.limiteRevendedores
          : Math.max(0, Math.trunc(numero(limites.revendedores))),
      productos: limitesIlimitados
        ? LIMITE_ILIMITADO
        : limites?.productos === undefined
          ? (plan.limiteProductos ?? 30)
          : Math.max(0, Math.trunc(numero(limites.productos))),
    },
    consultadoEn: new Date().toISOString(),
  };
}

/** Lee la suscripción del negocio de la persona logueada. */
export async function consultarMiSuscripcion(): Promise<ResultadoMiSuscripcion> {
  // Caché liviano con TTL corto para evitar llamadas repetidas
  if (cacheMiSuscripcion && Date.now() - cacheMiSuscripcion.timestamp < CACHE_TTL_MS) {
    return cacheMiSuscripcion.resultado;
  }

  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  const usuarioId = await usuarioActual();
  if (!usuarioId) return { ok: false, motivo: "sin_sesion" };

  // Intento principal
  let resultado = await hacerConsultaMiSuscripcion(cliente);

  // Reintento único con backoff suave si falla por red/transitorio
  if (!resultado.ok && !resultado.motivo) {
    await new Promise(resolve => setTimeout(resolve, 500));
    resultado = await hacerConsultaMiSuscripcion(cliente);
  }

  // Actualizar caché
  cacheMiSuscripcion = { timestamp: Date.now(), resultado };
  return resultado;
}

async function hacerConsultaMiSuscripcion(cliente: NonNullable<ReturnType<typeof getSupabaseClient>>): Promise<ResultadoMiSuscripcion> {
  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("mi_suscripcion", { p_negocio_id: negocioId })
      : await cliente.rpc("mi_suscripcion");

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "La base no devolvió datos." };
    }
    if (cuerpo.ok === false) {
      return {
        ok: false,
        motivo: texto(cuerpo.motivo) === "sin_negocio" ? "sin_negocio" : "error",
        error: texto(cuerpo.detalle) ?? undefined,
      };
    }

    const suscripcion = parseSuscripcion(cuerpo);
    if (!suscripcion) {
      return { ok: false, motivo: "error", error: "Respuesta inesperada." };
    }

    return { ok: true, suscripcion };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/** Limpia el cache (útil para tests o logout). */
export function limpiarCacheMiSuscripcion(): void {
  cacheMiSuscripcion = null;
}

/* -------------------------------------------------------------------------- */
/* Superadmin: negocios, saldo y planes                                       */
/* -------------------------------------------------------------------------- */

export interface NegocioAdmin {
  id: string;
  nombreNegocio: string;
  slug: string | null;
  creadoEn: string | null;
  modulos: ModulosNegocio;
  dueno: {
    userId: string | null;
    email: string | null;
    nombre: string | null;
    telefono: string | null;
  };
  plan: PlanSuscripcion | null;
  /** Código del plan vigente: freemium | pro | premium. */
  planCodigo: string | null;
  /** Plan Pro (freemium): landing pública, catálogo sin tope y revendedoras. */
  planPro: boolean;
  /** La landing está publicada (sólo puede ser true con Plan Pro). */
  landingPublicada: boolean;
  suscripcion: {
    esLifetime: boolean;
    esGratis: boolean;
    lifetimeOtorgadoEn: string | null;
    lifetimeMotivo: string | null;
    limitesIlimitados: boolean;
    estado: EstadoSuscripcion;
    estadoEfectivo: EstadoSuscripcion;
    fechaInicio: string | null;
    fechaVencimiento: string | null;
    saldoDisponible: number;
    diasRestantes: number;
    bloqueada: boolean;
    motivo: MotivoBloqueo;
  };
  uso: UsoSuscripcion;
}

function parseNegocioAdmin(valor: unknown): NegocioAdmin | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const id = texto(fila.id);
  if (!id) return null;

  const dueno = comoObjeto(fila.dueno);
  const plan = planDe(fila.plan);
  const sus = comoObjeto(fila.suscripcion);
  const esLifetime = booleano(sus?.es_lifetime);
  const esGratis =
    booleano(fila.es_gratis) ||
    plan?.esGratis === true ||
    plan?.codigo === "freemium" ||
    plan?.nombre.trim().toLowerCase() === "freemium";
  const evaluado = evaluarSuscripcion({
    estado: estadoDe(sus?.estado),
    fechaVencimiento: texto(sus?.fecha_vencimiento),
    saldoDisponible: Math.max(0, numero(sus?.saldo_disponible)),
    esLifetime,
    esGratis,
    planCodigo: plan?.codigo ?? null,
  });

  return {
    id,
    nombreNegocio: texto(fila.nombre_negocio) ?? "Negocio",
    slug: texto(fila.slug),
    creadoEn: texto(fila.creado_en),
    modulos: normalizarModulos(fila.modulos),
    dueno: {
      userId: texto(dueno?.user_id),
      email: texto(dueno?.email),
      nombre: texto(dueno?.nombre),
      telefono: texto(dueno?.telefono),
    },
    plan,
    planCodigo: texto(fila.plan_codigo) ?? plan?.codigo ?? null,
    planPro: booleano(fila.plan_pro) || plan?.liberaLanding === true,
    landingPublicada: booleano(fila.landing_publicada),
    suscripcion: {
      esLifetime,
      esGratis,
      lifetimeOtorgadoEn: texto(sus?.lifetime_otorgado_en),
      lifetimeMotivo: texto(sus?.lifetime_motivo),
      limitesIlimitados: booleano(sus?.limites_ilimitados) || esLifetime,
      estado: estadoDe(sus?.estado),
      estadoEfectivo:
        texto(sus?.estado_efectivo) === null
          ? evaluado.estadoEfectivo
          : estadoDe(sus?.estado_efectivo),
      fechaInicio: texto(sus?.fecha_inicio),
      fechaVencimiento: texto(sus?.fecha_vencimiento),
      saldoDisponible: Math.max(0, numero(sus?.saldo_disponible)),
      diasRestantes:
        esGratis || esLifetime
          ? 0
          : sus?.dias_restantes === undefined
            ? evaluado.diasRestantes
            : Math.max(0, Math.trunc(numero(sus?.dias_restantes))),
      bloqueada:
        sus?.bloqueada === undefined ? evaluado.bloqueada : booleano(sus?.bloqueada),
      motivo:
        sus?.motivo === undefined ? evaluado.motivo : motivoDe(sus?.motivo),
    },
    uso: usoDe(fila.uso),
  };
}

export interface ResultadoNegociosAdmin {
  ok: boolean;
  negocios: NegocioAdmin[];
  motivo?: string;
  error?: string;
}

export async function listarNegociosAdmin(): Promise<ResultadoNegociosAdmin> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, negocios: [], motivo: "sin_sql", error: "Supabase no configurado." };
  }

  try {
    const { data, error } = await cliente.rpc("admin_negocios");
    if (error) {
      return {
        ok: false,
        negocios: [],
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, negocios: [], motivo: "error", error: "Respuesta inesperada." };
    }
    if (cuerpo.ok === false) {
      return {
        ok: false,
        negocios: [],
        motivo: texto(cuerpo.motivo) ?? "error",
        error: texto(cuerpo.detalle) ?? undefined,
      };
    }

    const filas = Array.isArray(cuerpo.negocios) ? cuerpo.negocios : [];
    return {
      ok: true,
      negocios: filas
        .map((fila) => parseNegocioAdmin(fila))
        .filter((fila): fila is NegocioAdmin => fila !== null),
    };
  } catch (fallo) {
    return {
      ok: false,
      negocios: [],
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

export interface ResultadoCargarSaldo {
  ok: boolean;
  saldoDisponible?: number;
  fechaVencimiento?: string | null;
  plan?: PlanSuscripcion | null;
  motivo?: string;
  /** Fase A: el negocio rechazado tiene licencia Founder (motivo `es_founder`). */
  esLifetime?: boolean;
  error?: string;
}

/** Carga saldo prepago y extiende el vencimiento (solo superadmin). */
export async function cargarSaldoNegocio(
  negocioId: string,
  monto: number,
  comprobanteUrl?: string | null,
): Promise<ResultadoCargarSaldo> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }
  if (!UUID.test(negocioId)) {
    return { ok: false, motivo: "no_existe", error: "Negocio inválido." };
  }
  if (!Number.isFinite(monto) || monto <= 0) {
    return { ok: false, motivo: "monto_invalido", error: "El monto debe ser mayor a 0." };
  }

  try {
    const { data, error } = await cliente.rpc("cargar_saldo_negocio", {
      p_negocio_id: negocioId,
      p_monto: monto,
      p_comprobante_url: comprobanteUrl?.trim() || null,
    });

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "La base no devolvió datos." };
    }
    if (cuerpo.ok === false) {
      const motivo = texto(cuerpo.motivo) ?? "error";
      return {
        ok: false,
        motivo,
        esLifetime: booleano(cuerpo.es_lifetime),
        error:
          motivo === "es_founder"
            ? MENSAJE_FOUNDER_NO_RECARGA
            : (texto(cuerpo.detalle) ?? undefined),
      };
    }

    return {
      ok: true,
      saldoDisponible: Math.max(0, numero(cuerpo.saldo_disponible)),
      fechaVencimiento: texto(cuerpo.fecha_vencimiento),
      plan: planDe(cuerpo.plan),
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Superadmin: planes (tabla con RLS)                                         */
/* -------------------------------------------------------------------------- */

export interface ResultadoPlanes {
  ok: boolean;
  planes: PlanSuscripcion[];
  error?: string;
}

function planDesdeFila(fila: Record<string, unknown>): PlanSuscripcion | null {
  const id = texto(fila.id);
  if (!id) return null;
  return {
    id,
    codigo: texto(fila.codigo) ?? undefined,
    nombre: texto(fila.nombre) ?? "Plan",
    precioUsd: numero(fila.precio_usd),
    precioBaseUsd: (() => {
      const crudo = Number(fila.precio_base_usd);
      return Number.isFinite(crudo) && crudo > 0
        ? Math.round(crudo * 100) / 100
        : null;
    })(),
    limiteEmpleados: Math.max(0, Math.trunc(numero(fila.limite_empleados))),
    limiteRevendedores: Math.max(0, Math.trunc(numero(fila.limite_revendedores))),
    limiteProductos: Math.max(0, Math.trunc(numero(fila.limite_productos))),
    liberaLanding:
      fila.libera_landing === true || fila.libera_landing === "true",
    temasLanding: Array.isArray(fila.temas_landing)
      ? (fila.temas_landing as string[])
      : [],
    disenosLanding: Array.isArray(fila.disenos_landing)
      ? (fila.disenos_landing as string[])
      : [],
    diasDuracion: Math.max(1, Math.trunc(numero(fila.dias_duracion))),
    activo: fila.activo === undefined ? undefined : booleano(fila.activo),
    esGratis: numero(fila.precio_usd) === 0,
  };
}

/** Lista los planes (cualquier cuenta logueada puede leerlos). */
export async function listarPlanes(): Promise<ResultadoPlanes> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, planes: [], error: "Supabase no configurado." };

  try {
    const { data, error } = await cliente
      .from("planes")
      .select(
        "id, codigo, nombre, precio_usd, precio_base_usd, limite_empleados, limite_revendedores, limite_productos, libera_landing, temas_landing, disenos_landing, dias_duracion, activo",
      )
      .order("precio_usd", { ascending: true });

    if (error) return { ok: false, planes: [], error: error.message };

    return {
      ok: true,
      planes: (data ?? [])
        .map((fila) => planDesdeFila(fila as Record<string, unknown>))
        .filter((fila): fila is PlanSuscripcion => fila !== null),
    };
  } catch (fallo) {
    return {
      ok: false,
      planes: [],
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

export interface PlanInput {
  nombre: string;
  /** Código estable (`freemium`, `pro`, `premium`, custom). */
  codigo?: string | null;
  precioUsd: number;
  /** Fase 91: USD comercial (opcional). */
  precioBaseUsd?: number | null;
  limiteEmpleados: number;
  limiteRevendedores: number;
  limiteProductos?: number;
  liberaLanding?: boolean;
  temasLanding?: string[];
  disenosLanding?: string[];
  diasDuracion: number;
}

function codigoPlan(valor: string): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Crea un plan (solo superadmin por RLS). */
export async function crearPlan(
  input: PlanInput,
): Promise<{ ok: boolean; plan?: PlanSuscripcion; error?: string }> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };

  const nombre = input.nombre.trim();
  if (!nombre) return { ok: false, error: "Poné un nombre de plan." };
  if (!Number.isFinite(input.precioUsd) || input.precioUsd < 0) {
    return { ok: false, error: "El precio no puede ser negativo." };
  }
  const codigo = codigoPlan(input.codigo?.trim() || nombre);
  if (!codigo) return { ok: false, error: "El código del plan no es válido." };
  if (codigo === "freemium" && input.precioUsd !== 0) {
    return { ok: false, error: "El plan Freemium tiene que tener precio 0." };
  }
  if (input.precioUsd === 0 && codigo !== "freemium") {
    return { ok: false, error: "Solo el plan Freemium puede tener precio 0." };
  }
  const precioBaseUsd =
    Number.isFinite(Number(input.precioBaseUsd)) &&
    Number(input.precioBaseUsd) > 0
      ? Math.round(Number(input.precioBaseUsd) * 100) / 100
      : null;

  try {
    const { data, error } = await cliente
      .from("planes")
      .insert({
        nombre,
        codigo,
        precio_usd: input.precioUsd,
        precio_base_usd: precioBaseUsd,
        limite_empleados: Math.max(0, Math.trunc(input.limiteEmpleados)),
        limite_revendedores: Math.max(0, Math.trunc(input.limiteRevendedores)),
        limite_productos: Math.max(0, Math.trunc(input.limiteProductos ?? 30)),
        libera_landing: input.liberaLanding === true,
        temas_landing: input.temasLanding ?? [],
        disenos_landing: input.disenosLanding ?? [],
        dias_duracion: Math.max(1, Math.trunc(input.diasDuracion)),
        activo: true,
      })
      .select(
        "id, codigo, nombre, precio_usd, precio_base_usd, limite_empleados, limite_revendedores, limite_productos, libera_landing, temas_landing, disenos_landing, dias_duracion",
      )
      .maybeSingle();

    if (error) return { ok: false, error: error.message };
    const plan = data ? planDesdeFila(data as Record<string, unknown>) : null;
    if (!plan) return { ok: false, error: "La base no devolvió el plan." };
    return { ok: true, plan };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/** Edita un plan (precio, límites, días o activo). Solo superadmin. */
export async function actualizarPlan(
  planId: string,
  cambios: Partial<PlanInput> & { activo?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  if (!UUID.test(planId)) return { ok: false, error: "Plan inválido." };

  const parche: Record<string, unknown> = { actualizado_en: new Date().toISOString() };
  if (cambios.nombre !== undefined) {
    const nombre = cambios.nombre.trim();
    if (!nombre) return { ok: false, error: "El nombre no puede quedar vacío." };
    parche.nombre = nombre;
  }
  if (cambios.codigo !== undefined) {
    const codigo = codigoPlan(cambios.codigo ?? "");
    if (!codigo) return { ok: false, error: "El código del plan no es válido." };
    parche.codigo = codigo;
  }
  if (cambios.precioUsd !== undefined) {
    if (!Number.isFinite(cambios.precioUsd) || cambios.precioUsd < 0) {
      return { ok: false, error: "El precio no puede ser negativo." };
    }
    parche.precio_usd = cambios.precioUsd;
  }
  if (cambios.precioBaseUsd !== undefined) {
    if (cambios.precioBaseUsd === null) {
      parche.precio_base_usd = null;
    } else if (
      !Number.isFinite(cambios.precioBaseUsd) ||
      cambios.precioBaseUsd <= 0 ||
      cambios.precioBaseUsd > 100000
    ) {
      return { ok: false, error: "El precio en USD no es válido." };
    } else {
      parche.precio_base_usd =
        Math.round(cambios.precioBaseUsd * 100) / 100;
    }
  }
  if (cambios.limiteEmpleados !== undefined) {
    parche.limite_empleados = Math.max(0, Math.trunc(cambios.limiteEmpleados));
  }
  if (cambios.limiteRevendedores !== undefined) {
    parche.limite_revendedores = Math.max(
      0,
      Math.trunc(cambios.limiteRevendedores),
    );
  }
  if (cambios.limiteProductos !== undefined) {
    parche.limite_productos = Math.max(
      0,
      Math.trunc(cambios.limiteProductos),
    );
  }
  if (cambios.liberaLanding !== undefined) {
    parche.libera_landing = cambios.liberaLanding;
  }
  if (cambios.temasLanding !== undefined) {
    parche.temas_landing = cambios.temasLanding;
  }
  if (cambios.disenosLanding !== undefined) {
    parche.disenos_landing = cambios.disenosLanding;
  }
  if (cambios.diasDuracion !== undefined) {
    parche.dias_duracion = Math.max(1, Math.trunc(cambios.diasDuracion));
  }
  if (cambios.activo !== undefined) parche.activo = cambios.activo;

  try {
    const { data, error } = await cliente
      .from("planes")
      .update(parche)
      .eq("id", planId)
      .select("id")
      .maybeSingle();

    if (error) return { ok: false, error: error.message };
    if (!data) {
      return {
        ok: false,
        error:
          "No se guardó el plan: la base no devolvió la fila. Revisá que tu cuenta sea superadmin.",
      };
    }
    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

export interface ResultadoEliminarPlan {
  ok: boolean;
  motivo?: "sin_sql" | "no_superadmin" | "no_existe" | "con_suscripciones" | "ultimo" | "error";
  error?: string;
}

/**
 * Elimina un plan de verdad (Fase 89).
 *
 * El servidor lo bloquea si hay suscripciones apuntando al plan; en ese caso
 * la UI ofrece desactivarlo. Nunca renombra ni archiva el plan.
 */
export async function eliminarPlan(planId: string): Promise<ResultadoEliminarPlan> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }
  if (!UUID.test(planId)) {
    return { ok: false, motivo: "no_existe", error: "Plan inválido." };
  }

  try {
    const { data, error } = await cliente.rpc("admin_eliminar_plan", {
      p_plan_id: planId,
    });

    if (error) {
      const sinSql =
        error.code === "42883" ||
        error.code === "PGRST202" ||
        /could not find the function|does not exist/i.test(error.message);
      return {
        ok: false,
        motivo: sinSql ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo =
      typeof data === "object" && data !== null
        ? (data as Record<string, unknown>)
        : {};
    if (cuerpo.ok === false) {
      const motivo = String(cuerpo.motivo ?? "error");
      const permitidos = [
        "no_superadmin",
        "no_existe",
        "con_suscripciones",
        "ultimo",
      ];
      return {
        ok: false,
        motivo: permitidos.includes(motivo)
          ? (motivo as ResultadoEliminarPlan["motivo"])
          : "error",
      };
    }

    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

export interface ResultadoMarcarFounder {
  ok: boolean;
  esLifetime?: boolean;
  /** `true` si el negocio ya estaba en ese estado: no hubo cambios ni auditoría. */
  sinCambios?: boolean;
  /** ISO del otorgamiento (null al revocar o si la base no tiene la Fase A). */
  otorgadoEn?: string | null;
  /** Motivo guardado (null si no se envió o al revocar). */
  motivo?: string | null;
  /** Texto legible para el toast (nunca SQL crudo). */
  error?: string;
  motivoError?: "sin_sql" | "no_superadmin" | "no_existe" | "error";
}

/** Marca o desmarca un negocio como Founder/Lifetime (solo superadmin). */
export async function marcarFounder(
  negocioId: string,
  esLifetime: boolean,
  motivo?: string | null,
): Promise<ResultadoMarcarFounder> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return {
      ok: false,
      motivoError: "error",
      error: "Supabase no configurado.",
    };
  }
  if (!UUID.test(negocioId)) {
    return {
      ok: false,
      motivoError: "no_existe",
      error: mensajeErrorFounder("no_existe"),
    };
  }

  // El 3er argumento (`p_motivo`) solo se manda si hay motivo: así la acción
  // sigue funcionando en una base que todavía no tiene la Fase A aplicada.
  const argumentos: Record<string, unknown> = {
    p_negocio_id: negocioId,
    p_es_lifetime: esLifetime,
  };
  const motivoLimpio = texto(motivo);
  if (motivoLimpio) argumentos.p_motivo = motivoLimpio.slice(0, 280);

  try {
    const { data, error } = await cliente.rpc(
      "admin_marcar_lifetime",
      argumentos,
    );

    if (error) {
      const sinSql = esFuncionInexistente(error);
      return {
        ok: false,
        motivoError: sinSql ? "sin_sql" : "error",
        error: mensajeErrorFounder(sinSql ? "sin_sql" : "error"),
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return {
        ok: false,
        motivoError: "error",
        error: mensajeErrorFounder("error"),
      };
    }

    if (cuerpo.ok === false) {
      const motivoCrudo = texto(cuerpo.motivo);
      const motivoError =
        motivoCrudo === "no_superadmin" ||
        motivoCrudo === "no_existe" ||
        motivoCrudo === "sin_sql"
          ? motivoCrudo
          : "error";
      return { ok: false, motivoError, error: mensajeErrorFounder(motivoError) };
    }

    return {
      ok: true,
      esLifetime: booleano(cuerpo.es_lifetime),
      sinCambios: booleano(cuerpo.sin_cambios),
      otorgadoEn: texto(cuerpo.otorgado_en),
      motivo: texto(cuerpo.motivo),
    };
  } catch {
    return {
      ok: false,
      motivoError: "error",
      error: mensajeErrorFounder("error"),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Superadmin: Plan Pro (freemium)                                            */
/* -------------------------------------------------------------------------- */

export interface ResultadoMarcarPlan {
  ok: boolean;
  planCodigo?: string;
  planNombre?: string;
  liberaLanding?: boolean;
  limiteProductos?: number;
  limiteEmpleados?: number;
  limiteRevendedores?: number;
  /** Saldo acreditado automáticamente al activar un plan pago. */
  saldoAcreditado?: number;
  saldoDisponible?: number;
  motivoError?: "sin_sql" | "no_superadmin" | "no_existe" | "plan_invalido" | "error";
  error?: string;
}

/** Resultado de la compatibilidad `marcarPlanPro`. */
export interface ResultadoMarcarPlanPro {
  ok: boolean;
  planPro?: boolean;
  motivoError?: "sin_sql" | "no_superadmin" | "no_existe" | "plan_invalido" | "error";
  error?: string;
}

/**
 * Asigna Freemium, Pro o Premium a un comercio (solo superadmin).
 *
 * El servidor ajusta la suscripción, el plan del negocio y la publicación de la
 * landing. Al bajar a Freemium, la landing se despublica.
 */
export async function marcarPlan(
  negocioId: string,
  planCodigo: "freemium" | "pro" | "premium",
): Promise<ResultadoMarcarPlan> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivoError: "error", error: "Supabase no configurado." };
  }
  if (!UUID.test(negocioId)) {
    return { ok: false, motivoError: "no_existe", error: "Ese negocio no existe." };
  }

  try {
    const { data, error } = await cliente.rpc("admin_marcar_plan", {
      p_negocio_id: negocioId,
      p_plan_codigo: planCodigo,
    });

    if (error) {
      const sinSql = esFuncionInexistente(error);
      return {
        ok: false,
        motivoError: sinSql ? "sin_sql" : "error",
        error: sinSql
          ? "Falta aplicar el SQL de planes (fase98-planes-freemium-pro-premium.sql)."
          : "No pudimos cambiar el plan. Probá de nuevo.",
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivoError: "error", error: "Respuesta inesperada." };
    }

    if (cuerpo.ok === false) {
      const motivo = texto(cuerpo.motivo);
      const motivoError =
        motivo === "no_superadmin" ||
        motivo === "no_existe" ||
        motivo === "plan_invalido"
          ? motivo
          : "error";
      return {
        ok: false,
        motivoError,
        error:
          motivoError === "no_superadmin"
            ? "Solo una cuenta superadmin puede cambiar el plan."
            : motivoError === "no_existe"
              ? "Ese negocio no existe. Recargá la lista."
              : motivoError === "plan_invalido"
                ? "El plan elegido no está activo."
                : "No pudimos cambiar el plan. Probá de nuevo.",
      };
    }

    return {
      ok: true,
      planCodigo: texto(cuerpo.plan_codigo) ?? planCodigo,
      planNombre: texto(cuerpo.plan_nombre) ?? undefined,
      liberaLanding: booleano(cuerpo.libera_landing),
      limiteProductos: Math.max(0, Math.trunc(numero(cuerpo.limite_productos))),
      limiteEmpleados: Math.max(0, Math.trunc(numero(cuerpo.limite_empleados))),
      limiteRevendedores: Math.max(
        0,
        Math.trunc(numero(cuerpo.limite_revendedores)),
      ),
      saldoAcreditado: Math.max(0, numero(cuerpo.saldo_acreditado)),
      saldoDisponible: Math.max(0, numero(cuerpo.saldo_disponible)),
    };
  } catch {
    return {
      ok: false,
      motivoError: "error",
      error: "No pudimos cambiar el plan. Probá de nuevo.",
    };
  }
}

/** Compatibilidad con la UI anterior de dos estados. */
export async function marcarPlanPro(
  negocioId: string,
  planPro: boolean,
): Promise<ResultadoMarcarPlanPro> {
  const resultado = await marcarPlan(
    negocioId,
    planPro ? "pro" : "freemium",
  );
  return {
    ok: resultado.ok,
    planPro: resultado.liberaLanding,
    motivoError: resultado.motivoError,
    error: resultado.error,
  };
}

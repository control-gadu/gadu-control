/**
 * Helpers puros de suscripciones (Fase 4).
 *
 * Sin React, Supabase ni Dexie: los usan la UI, el cache offline y los tests
 * con `node --test`. El servidor calcula lo mismo en `mi_suscripcion()`; acá
 * se replica para poder evaluar sin conexión (fecha de vencimiento, saldo y
 * límites del plan).
 */

export type EstadoSuscripcion = "trial" | "activo" | "vencido" | "cancelado";

/** Por qué está bloqueada la cuenta (o "ok" si puede operar). */
export type MotivoBloqueo = "ok" | "vencida" | "sin_saldo" | "sin_suscripcion";

/** Roles que cuentan contra el límite del plan. */
export type RolLimitado = "empleado" | "revendedor" | "gestor_catalogo";

export interface PlanSuscripcion {
  id: string;
  /** `freemium` | `pro` | `premium` (si la base lo informa). */
  codigo?: string;
  nombre: string;
  /** Importe en ARS (la RPC conserva el nombre histórico `precio_usd`). */
  precioUsd: number;
  /** Fase 91: USD comercial guardado (15/30/60); `null` si falta. */
  precioBaseUsd?: number | null;
  limiteEmpleados: number;
  limiteRevendedores: number;
  /** Tope de productos activos del plan. */
  limiteProductos?: number;
  /** Pro y Premium publican la landing. */
  liberaLanding?: boolean;
  /** Temas/diseños de landing permitidos por el plan. */
  temasLanding?: string[];
  disenosLanding?: string[];
  diasDuracion: number;
  /** `false` = plan pausado (no se ofrece). `undefined` = se asume activo. */
  activo?: boolean;
  /** `true` = plan Freemium (sin costo, sin vencimiento). */
  esGratis?: boolean;
  /** `true` = licencia Founder/Lifetime (sin costo, sin vencimiento). */
  esLifetime?: boolean;
}

export interface UsoSuscripcion {
  administradores: number;
  empleados: number;
  revendedores: number;
}

/** Suscripción lista para la UI (negocio + plan + estado calculado). */
export interface Suscripcion {
  negocioId: string;
  nombreNegocio: string;
  plan: PlanSuscripcion;
  /** Founder/Lifetime: no se bloquea por saldo ni vencimiento. */
  esLifetime?: boolean;
  /** Fase A: ISO de cuándo se otorgó la licencia Founder (null si no aplica). */
  lifetimeOtorgadoEn?: string | null;
  /** Fase A: motivo/nota que dejó el superadmin al otorgar la licencia. */
  lifetimeMotivo?: string | null;
  /** Fase A: el negocio no tiene tope de empleadas ni revendedoras. */
  limitesIlimitados?: boolean;
  /** Estado guardado en la base. */
  estado: EstadoSuscripcion;
  /** `true` = plan Freemium: no vence ni se bloquea por saldo. */
  esGratis?: boolean;
  /** `true` = prueba Pro de 15 días activa (overlay sobre Freemium). */
  esPruebaPro?: boolean;
  /** Fin exacto de la prueba Pro, si existe. */
  proTrialHasta?: string | null;
  /** `true` = la prueba ya se usó alguna vez; no se puede repetir. */
  proTrialUsado?: boolean;
  /** Estado real (si la fecha ya pasó, `vencido`). */
  estadoEfectivo: EstadoSuscripcion;
  fechaInicio: string | null;
  fechaVencimiento: string;
  /** Fin de los 30 días visibles (el vencimiento real puede ser 10 días después). */
  fechaVisibleHasta?: string | null;
  diasVisiblesRestantes?: number;
  enGracia?: boolean;
  saldoDisponible: number;
  diasRestantes: number;
  vencida: boolean;
  bloqueada: boolean;
  motivo: MotivoBloqueo;
  uso: UsoSuscripcion;
  limites: { empleados: number; revendedores: number; productos?: number };
  /** ISO de cuándo se leyó de la nube (o del cache). */
  consultadoEn: string;
}

const TOLERANCIA_SALDO = 0.005;
const MS_POR_DIA = 86_400_000;

/**
 * Valor que devuelve el SQL para "sin límite" (`f6_cupo` y el panel usan
 * 2147483647 = int4 max). Se compara con tolerancia porque el JSON lo puede
 * traer como string numérico.
 */
export const LIMITE_ILIMITADO = 2_147_483_647;

/** ¿La cuenta tiene licencia Founder/Lifetime (gratis de por vida)? */
export function esLicenciaFounder(
  suscripcion:
    | { esLifetime?: boolean; limitesIlimitados?: boolean }
    | null
    | undefined,
): boolean {
  if (!suscripcion) return false;
  return (
    suscripcion.esLifetime === true || suscripcion.limitesIlimitados === true
  );
}

/** Texto único de "sin recarga" para un negocio Founder (panel y cliente). */
export const MENSAJE_FOUNDER_NO_RECARGA =
  "Es un negocio Founder: tiene licencia gratis de por vida y no requiere (ni admite) recarga de saldo.";

/** Mensaje legible para las acciones de Founder (nunca SQL crudo). */
export function mensajeErrorFounder(
  motivo: string | null | undefined,
): string {
  switch (motivo) {
    case "sin_sql":
      return "Falta aplicar el SQL de la Fase A (Founders/Lifetime) en Supabase.";
    case "no_superadmin":
      return "Solo una cuenta superadmin puede otorgar o quitar la licencia Founder.";
    case "no_existe":
      return "Ese negocio ya no existe. Recargá la lista.";
    default:
      return "No pudimos actualizar la licencia Founder. Probá de nuevo.";
  }
}

function fechaValida(valor: string | null | undefined): Date | null {
  if (!valor) return null;
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/**
 * Días completos entre hoy y el vencimiento (0 si ya venció).
 * Usa fechas locales para parecerse a `fecha_vencimiento::date - current_date`.
 */
export function diasRestantesHasta(
  fechaVencimiento: string | null | undefined,
  ahora: Date = new Date(),
): number {
  const vence = fechaValida(fechaVencimiento);
  if (!vence) return 0;

  const diaHoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  const diaVence = new Date(
    vence.getFullYear(),
    vence.getMonth(),
    vence.getDate(),
  );
  return Math.max(0, Math.round((diaVence.getTime() - diaHoy.getTime()) / MS_POR_DIA));
}

/** ¿La fecha de vencimiento ya pasó? */
export function estaVencida(
  fechaVencimiento: string | null | undefined,
  ahora: Date = new Date(),
): boolean {
  const vence = fechaValida(fechaVencimiento);
  if (!vence) return true;
  return vence.getTime() <= ahora.getTime();
}

/**
 * ¿La prueba Pro está activa? Es un overlay sobre Freemium: no cambia el plan
 * guardado, el cupo ni el precio. Se usa también en `accesoNube`.
 */
export function esPruebaProActiva(
  proTrialHasta: string | null | undefined,
  proTrialUsado: boolean | null | undefined = true,
  ahora: Date = new Date(),
): boolean {
  if (proTrialUsado !== true) return false;
  const hasta = fechaValida(proTrialHasta);
  if (!hasta) return false;
  return hasta.getTime() > ahora.getTime();
}

/**
 * Calcula el estado real y el bloqueo a partir de los datos de la suscripción.
 *
 * Regla (igual que el SQL): una suscripción vencida bloquea; una `activa` con
 * saldo 0 también (hay que recargar). El **Plan Freemium** no se bloquea: no
 * tiene vencimiento ni saldo; solo aplican sus topes. La **prueba Pro** es un
 * overlay: no bloquea y al vencer vuelve a Freemium, no a "vencido".
 */
export function evaluarSuscripcion(
  datos: {
    estado: EstadoSuscripcion;
    fechaVencimiento: string | null | undefined;
    saldoDisponible: number;
    esLifetime?: boolean;
    esGratis?: boolean;
    esPruebaPro?: boolean;
    proTrialHasta?: string | null;
    /** Código del plan; Pro/Premium se pagan por período, no por saldo. */
    planCodigo?: string | null;
  },
  ahora: Date = new Date(),
): {
  estadoEfectivo: EstadoSuscripcion;
  diasRestantes: number;
  vencida: boolean;
  bloqueada: boolean;
  motivo: MotivoBloqueo;
} {
  const esLifetime = datos.esLifetime === true;
  const esGratis = datos.esGratis === true;
  const esPrueba = datos.esPruebaPro === true;
  const vencida =
    esLifetime || esGratis || esPrueba
      ? false
      : estaVencida(datos.fechaVencimiento, ahora);
  const estadoEfectivo: EstadoSuscripcion =
    esLifetime || esGratis
      ? "activo"
      : esPrueba
        ? "trial"
        : vencida
          ? "vencido"
          : datos.estado;
  const esPlanPago =
    datos.planCodigo === "pro" || datos.planCodigo === "premium";
  const sinSaldo =
    !esLifetime &&
    !esGratis &&
    !esPrueba &&
    !esPlanPago &&
    estadoEfectivo === "activo" &&
    Number(datos.saldoDisponible) <= TOLERANCIA_SALDO;

  let motivo: MotivoBloqueo = "ok";
  if (vencida) motivo = "vencida";
  else if (sinSaldo) motivo = "sin_saldo";

  return {
    estadoEfectivo,
    diasRestantes: esGratis
      ? 0
      : esPrueba
        ? diasRestantesHasta(datos.proTrialHasta, ahora)
        : diasRestantesHasta(datos.fechaVencimiento, ahora),
    vencida,
    bloqueada: motivo !== "ok",
    motivo,
  };
}

/** ¿El plan permite sumar un miembro más de ese rol? */
export function puedeInvitarRol(
  suscripcion: Suscripcion | null | undefined,
  rol: RolLimitado,
): { permitido: boolean; limite: number; usados: number; restantes: number } {
  if (!suscripcion) {
    // Sin datos (SQL sin aplicar o cargando) no bloqueamos la UI.
    return { permitido: true, limite: 0, usados: 0, restantes: 0 };
  }

  // gestor_catalogo comparte el cupo de empleados del plan.
  const esStaff = rol === "empleado" || rol === "gestor_catalogo";
  const limite = esStaff
    ? suscripcion.limites.empleados
    : suscripcion.limites.revendedores;
  const usados = esStaff
    ? suscripcion.uso.empleados
    : suscripcion.uso.revendedores;

  const restantes = Math.max(0, limite - usados);
  return { permitido: usados < limite, limite, usados, restantes };
}

/** Texto para el modal de bloqueo (el pedido usa este mensaje). */
export function mensajeBloqueo(motivo: MotivoBloqueo): string {
  switch (motivo) {
    case "vencida":
      return "Tu suscripción venció. Cargá saldo para seguir.";
    case "sin_saldo":
      return "No tenés saldo disponible. Cargá saldo para seguir.";
    case "sin_suscripcion":
      return "No pudimos leer tu suscripción. Revisá tu conexión e intentá de nuevo.";
    default:
      return "Tu suscripción está al día.";
  }
}

/** Mensaje corto cuando el plan no permite otra persona. */
export function mensajeLimitePlan(rol: RolLimitado, limite: number): string {
  if (rol === "gestor_catalogo") {
    if (limite <= 0) {
      return "Tu plan actual no incluye empleadas ni gestores de catálogo. Mejorá de plan para sumar gente.";
    }
    return `Tu plan permite ${limite} lugares activos entre empleadas y gestores de catálogo. Desactivá a alguien o mejorá de plan para sumar más.`;
  }
  const persona = rol === "empleado" ? "empleadas" : "revendedoras";
  if (limite <= 0) {
    return `Tu plan actual no incluye ${persona}. Mejorá de plan para sumar gente.`;
  }
  return `Tu plan permite ${limite} ${persona} activas. Desactivá a alguien o mejorá de plan para sumar más.`;
}

/** Etiqueta visible del estado. */
export function etiquetaEstadoSuscripcion(
  estado: EstadoSuscripcion | null | undefined,
  esPruebaPro = false,
): string {
  if (esPruebaPro) return "Prueba Pro";
  if (estado === "trial") return "Prueba gratis";
  if (estado === "activo") return "Activa";
  if (estado === "vencido") return "Vencida";
  if (estado === "cancelado") return "Cancelada";
  return "Sin plan";
}

/** "12 días restantes" / "Vence hoy" / "Vencida". */
export function textoDiasRestantes(
  dias: number | null | undefined,
  vencida = false,
): string {
  const total = Number.isFinite(dias) ? Math.max(0, Math.trunc(dias as number)) : 0;
  if (vencida) return "Vencida";
  if (total === 0) return "Vence hoy";
  if (total === 1) return "1 día restante";
  return `${total} días restantes`;
}

/**
 * Texto de vigencia que no miente para planes sin vencimiento real:
 * Founder → licencia de por vida; Freemium → plan gratis sin vencimiento.
 */
export function textoVigenciaSuscripcion(s: {
  esGratis?: boolean | null;
  esLifetime?: boolean | null;
  esPruebaPro?: boolean | null;
  vencida?: boolean | null;
  diasRestantes?: number | null;
  diasVisiblesRestantes?: number | null;
  enGracia?: boolean | null;
}): string {
  if (s.esLifetime) return "Licencia de por vida · sin vencimiento";
  if (s.esPruebaPro) return `Prueba Pro · ${textoDiasRestantes(s.diasRestantes)}`;
  if (s.esGratis) return "Plan gratis · sin vencimiento";
  if (s.enGracia) return "En período de gracia";
  return textoDiasRestantes(
    s.diasVisiblesRestantes ?? s.diasRestantes,
    s.vencida === true,
  );
}

/** Precio en pesos argentinos para planes y saldo (ARS). */
export function formatearArs(monto: number): string {
  const valor = Number.isFinite(monto) ? monto : 0;
  try {
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: "ARS",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(valor);
  } catch {
    return `$ ${valor}`;
  }
}

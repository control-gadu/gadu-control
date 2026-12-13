/**
 * Contrato puro del entitlement "Plan Pro" de GADU Control hacia GADU Turnos.
 *
 * Este módulo NO habla con Supabase, NO hace fetch y NO conoce React/Dexie.
 * Solo define:
 * - el contrato versionado que Control publicará (Paso 2),
 * - la matriz plan efectivo -> `features.turnos_pro`,
 * - el parser defensivo que Turnos podrá reutilizar/copiar.
 *
 * Decisión del Paso 1:
 * - La prueba Pro de 15 días cruza como `plan: "pro"`, `trial: true`,
 *   `source: "trial"` y `valid_until` exacto (`pro_trial_hasta`).
 * - Para planes pagos, Control entrega el corte real (`fecha_vencimiento`),
 *   que incluye los 10 días de gracia; no usa el fin visible de 30 días.
 * - No se envían cupos, precios, CBU, pagos ni datos de clientes.
 */

export const VERSION_ENTITLEMENT_TURNOS = 1 as const;

/** Días de la prueba Pro. Se documenta para que Turnos no invente otro plazo. */
export const DIAS_PRUEBA_PRO_TURNOS = 15;

export type PlanEfectivoTurnos = "founder" | "premium" | "pro" | "freemium";

export type FuenteEntitlementTurnos =
  | "paid"
  | "trial"
  | "founder"
  | "manual"
  | "freemium";

export type MotivoEntitlementTurnos =
  | "sin_sesion"
  | "sin_negocio"
  | "sin_sql"
  | "no_superadmin"
  | "contrato_invalido"
  | "plan_invalido"
  | "fecha_invalida"
  | "error";

export interface FeaturesTurnos {
  /** Beneficio Pro dentro de GADU Turnos. */
  turnos_pro: boolean;
}

/**
 * Matriz única de negocio: qué plan efectivo de Control da Turnos Pro.
 *
 * La prueba no aparece como plan propio: se normaliza a `pro` + `trial`.
 * Un plan vencido se normaliza a `freemium` antes de consultar esta matriz.
 */
export const MATRIZ_TURNOS_PRO: Readonly<
  Record<PlanEfectivoTurnos, boolean>
> = Object.freeze({
  founder: true,
  premium: true,
  pro: true,
  freemium: false,
});

export const PLANES_CON_TURNOS_PRO: readonly PlanEfectivoTurnos[] =
  Object.freeze(["founder", "premium", "pro"] as const);

export interface EntitlementTurnosOk {
  ok: true;
  version: typeof VERSION_ENTITLEMENT_TURNOS;
  /** `auth.users.id` de la cuenta que consume el beneficio. */
  subject: string;
  /** Negocio de Control; `null` si la cuenta no tiene uno. */
  negocioId: string | null;
  /** Plan efectivo ya normalizado (vencido => freemium). */
  plan: PlanEfectivoTurnos;
  /** `true` si Turnos Pro está habilitado ahora. */
  pro: boolean;
  /** `true` solo para la prueba de 15 días vigente. */
  trial: boolean;
  source: FuenteEntitlementTurnos;
  /** Fin exacto del beneficio; `null` solo para Founder. */
  validUntil: string | null;
  /** Eco de `validUntil` para la prueba; `null` fuera de trial. */
  trialHasta: string | null;
  features: FeaturesTurnos;
  issuedAt: string;
}

export interface EntitlementTurnosError {
  ok: false;
  motivo: MotivoEntitlementTurnos;
  error?: string;
}

export type EntitlementTurnos = EntitlementTurnosOk | EntitlementTurnosError;

/** Entrada pura para construir un entitlement desde el plan efectivo. */
export interface EntradaEntitlementTurnos {
  subject: string;
  negocioId?: string | null;
  plan: PlanEfectivoTurnos;
  /** Si falta, se infiere: founder, freemium, trial o paid. */
  source?: FuenteEntitlementTurnos | null;
  validUntil?: string | Date | null;
  trialHasta?: string | Date | null;
  issuedAt?: string | Date | null;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function esUuid(valor: unknown): valor is string {
  return typeof valor === "string" && UUID.test(valor.trim());
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function esPlan(valor: unknown): valor is PlanEfectivoTurnos {
  return (
    valor === "founder" ||
    valor === "premium" ||
    valor === "pro" ||
    valor === "freemium"
  );
}

function esFuente(valor: unknown): valor is FuenteEntitlementTurnos {
  return (
    valor === "paid" ||
    valor === "trial" ||
    valor === "founder" ||
    valor === "manual" ||
    valor === "freemium"
  );
}

function motivoConocido(valor: unknown): MotivoEntitlementTurnos {
  switch (valor) {
    case "sin_sesion":
    case "sin_negocio":
    case "sin_sql":
    case "no_superadmin":
    case "contrato_invalido":
    case "plan_invalido":
    case "fecha_invalida":
    case "error":
      return valor;
    default:
      return "error";
  }
}

function fecha(valor: unknown): Date | null {
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : valor;
  }
  if (typeof valor !== "string" || !valor.trim()) return null;
  const interpretada = new Date(valor);
  return Number.isNaN(interpretada.getTime()) ? null : interpretada;
}

/** `null` = ausente; `undefined` = inválida. */
function isoDe(valor: unknown): string | null | undefined {
  if (valor === null || valor === undefined || valor === "") return null;
  const interpretada = fecha(valor);
  return interpretada ? interpretada.toISOString() : undefined;
}

function error(
  motivo: MotivoEntitlementTurnos,
  detalle?: string,
): EntitlementTurnosError {
  return detalle ? { ok: false, motivo, error: detalle } : { ok: false, motivo };
}

/** Features derivadas del plan efectivo. No acepta features del payload. */
export function featuresTurnosParaPlan(
  plan: PlanEfectivoTurnos,
): FeaturesTurnos {
  return { turnos_pro: MATRIZ_TURNOS_PRO[plan] };
}

/**
 * Construye el entitlement canónico a partir del plan efectivo ya calculado.
 *
 * Reglas:
 * - Founder: pro, sin vencimiento, source founder.
 * - Freemium: sin beneficio, sin vencimiento.
 * - Pro/Premium/Manual: `validUntil` obligatorio; si ya venció, plan = freemium.
 * - Trial: plan pro, source trial, fecha exacta obligatoria; si venció,
 *   plan = freemium, trial = false. No toca cupos ni precios.
 */
export function construirEntitlementTurnos(
  entrada: EntradaEntitlementTurnos,
  ahora: Date = new Date(),
): EntitlementTurnos {
  const instante = fecha(ahora);
  if (!instante) return error("fecha_invalida", "Fecha de evaluación inválida.");

  if (!esUuid(entrada.subject)) {
    return error("contrato_invalido", "subject debe ser un auth.users.id UUID.");
  }

  const negocioId = entrada.negocioId ?? null;
  if (negocioId !== null && !esUuid(negocioId)) {
    return error("contrato_invalido", "negocioId debe ser un UUID.");
  }

  const plan = entrada.plan;
  if (!esPlan(plan)) return error("plan_invalido", "Plan desconocido.");

  const validUntil = isoDe(entrada.validUntil);
  if (validUntil === undefined) {
    return error("fecha_invalida", "validUntil no es una fecha válida.");
  }

  const trialHasta = isoDe(entrada.trialHasta);
  if (trialHasta === undefined) {
    return error("fecha_invalida", "trialHasta no es una fecha válida.");
  }

  const issuedAtCrudo = isoDe(entrada.issuedAt);
  if (issuedAtCrudo === undefined) {
    return error("fecha_invalida", "issuedAt no es una fecha válida.");
  }
  const issuedAt = issuedAtCrudo ?? instante.toISOString();

  let source = entrada.source ?? null;
  if (source !== null && !esFuente(source)) {
    return error("contrato_invalido", "Source desconocido.");
  }

  if (source === null) {
    if (plan === "founder") source = "founder";
    else if (plan === "freemium") source = "freemium";
    else if (trialHasta) source = "trial";
    else source = "paid";
  }

  if (plan === "founder") {
    if (source !== "founder") {
      return error("contrato_invalido", "Founder debe usar source founder.");
    }
    return {
      ok: true,
      version: VERSION_ENTITLEMENT_TURNOS,
      subject: entrada.subject.toLowerCase(),
      negocioId: negocioId?.toLowerCase() ?? null,
      plan: "founder",
      pro: true,
      trial: false,
      source: "founder",
      validUntil: null,
      trialHasta: null,
      features: featuresTurnosParaPlan("founder"),
      issuedAt,
    };
  }

  if (plan === "freemium") {
    if (source !== "freemium") {
      return error(
        "contrato_invalido",
        "Freemium debe usar source freemium.",
      );
    }
    return {
      ok: true,
      version: VERSION_ENTITLEMENT_TURNOS,
      subject: entrada.subject.toLowerCase(),
      negocioId: negocioId?.toLowerCase() ?? null,
      plan: "freemium",
      pro: false,
      trial: false,
      source: "freemium",
      validUntil: null,
      trialHasta: null,
      features: featuresTurnosParaPlan("freemium"),
      issuedAt,
    };
  }

  // Pro / Premium
  if (source === "founder" || source === "freemium") {
    return error(
      "contrato_invalido",
      "Un plan pago no puede tener source founder/freemium.",
    );
  }

  const esTrial = source === "trial";
  if (esTrial && plan !== "pro") {
    return error("contrato_invalido", "La prueba solo aplica al plan pro.");
  }
  if (esTrial && !trialHasta && !validUntil) {
    return error("fecha_invalida", "La prueba necesita valid_until exacto.");
  }
  if (!esTrial && trialHasta) {
    return error(
      "contrato_invalido",
      "trialHasta solo se admite con source trial.",
    );
  }
  if (esTrial && trialHasta && validUntil && trialHasta !== validUntil) {
    return error(
      "contrato_invalido",
      "trial_hasta y valid_until deben coincidir.",
    );
  }

  const vencimiento = esTrial ? (trialHasta ?? validUntil) : validUntil;
  if (!vencimiento) {
    return error("fecha_invalida", "El plan pago necesita validUntil.");
  }

  const vigente = new Date(vencimiento).getTime() > instante.getTime();
  const planEfectivo: PlanEfectivoTurnos = vigente ? plan : "freemium";

  return {
    ok: true,
    version: VERSION_ENTITLEMENT_TURNOS,
    subject: entrada.subject.toLowerCase(),
    negocioId: negocioId?.toLowerCase() ?? null,
    plan: planEfectivo,
    pro: vigente && MATRIZ_TURNOS_PRO[planEfectivo],
    trial: esTrial && vigente,
    source,
    validUntil: vencimiento,
    trialHasta: esTrial ? vencimiento : null,
    features: featuresTurnosParaPlan(planEfectivo),
    issuedAt,
  };
}

function objeto(valor: unknown): Record<string, unknown> | null {
  if (typeof valor === "string") {
    try {
      return objeto(JSON.parse(valor));
    } catch {
      return null;
    }
  }
  if (Array.isArray(valor)) {
    return valor.length > 0 ? objeto(valor[0]) : null;
  }
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function campo(
  fila: Record<string, unknown>,
  snake: string,
  camel: string,
): unknown {
  return fila[snake] ?? fila[camel];
}

/**
 * Parsea la respuesta JSON de la RPC/endpoint de Control.
 *
 * Es defensivo:
 * - acepta snake_case y camelCase,
 * - acepta `ok:false` con motivo,
 * - ignora `pro`/`features` del payload y los recalcula desde el plan/fecha,
 * - descarta cualquier campo sensible (precios, cupos, CBG, pagos, clientes).
 */
export function parseEntitlementTurnos(
  valor: unknown,
  ahora: Date = new Date(),
): EntitlementTurnos {
  const fila = objeto(valor);
  if (!fila) return error("contrato_invalido", "Respuesta vacía o inválida.");

  if (fila.ok === false) {
    return {
      ok: false,
      motivo: motivoConocido(fila.motivo),
      error: texto(fila.error) ?? undefined,
    };
  }

  const version = Number(fila.version ?? 1);
  if (version !== VERSION_ENTITLEMENT_TURNOS) {
    return error("contrato_invalido", "Versión de contrato no soportada.");
  }

  const planCrudo = texto(fila.plan);
  if (!esPlan(planCrudo)) {
    return error("plan_invalido", "Plan ausente o desconocido.");
  }

  const sourceCrudo = texto(fila.source);
  let source: FuenteEntitlementTurnos | null = null;
  if (sourceCrudo) {
    if (!esFuente(sourceCrudo)) {
      return error("contrato_invalido", "Source desconocido.");
    }
    source = sourceCrudo;
  }

  // El SQL de Control ya normaliza un plan vencido a plan:"freemium", pero
  // conserva el source histórico ("trial"/"paid") para auditoría. El contrato
  // de salida debe ser freemium limpio: no es un contrato inválido.
  if (
    planCrudo === "freemium" &&
    (source === "trial" || source === "paid")
  ) {
    source = "freemium";
  }

  const subject = texto(campo(fila, "subject", "subject"));
  const negocioId = texto(campo(fila, "negocio_id", "negocioId"));

  return construirEntitlementTurnos(
    {
      subject: subject ?? "",
      negocioId,
      plan: planCrudo,
      source,
      validUntil: texto(campo(fila, "valid_until", "validUntil")),
      trialHasta: texto(campo(fila, "trial_hasta", "trialHasta")),
      issuedAt: texto(campo(fila, "issued_at", "issuedAt")),
    },
    ahora,
  );
}

/** Type guard para no repetir `if (!valor.ok)` en Turnos. */
export function esEntitlementTurnosOk(
  valor: EntitlementTurnos,
): valor is EntitlementTurnosOk {
  return valor.ok === true;
}

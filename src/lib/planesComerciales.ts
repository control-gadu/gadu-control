/**
 * Tarifario comercial de GADU Control (landing pública).
 *
 * Este módulo es la **fuente única** de los números que se publican en
 * `/inicio`. No reemplaza a la base: lo que efectivamente se cobra vive en
 * `public.planes` (`precio_usd`, que desde la Fase 65 contiene ARS) y lo
 * muestra `/suscripcion` vía la RPC `mi_suscripcion`.
 *
 * Reglas de negocio:
 * - El piso del tarifario es **USD 25 por negocio/mes** (no por persona).
 * - Los `nombre` y los límites tienen que coincidir con el seed de
 *   `supabase/sql/fase4-suscripciones.sql`; hay un test que lo verifica.
 * - Todos los planes incluyen el sistema completo: el plan solo cambia el
 *   tamaño del equipo y el acompañamiento. **No hay feature gating.**
 *
 * Es un módulo puro a propósito (sin React, Next ni alias `@/`) para poder
 * testearlo con `node --test`.
 *
 * Precios en base: `supabase/sql/fase73-precios-planes.sql`.
 */

/** Tipo de cambio de referencia usado al publicar el tarifario (Fase 65). */
export const ARS_POR_USD_REFERENCIA = 1_000;

/** Piso comercial: ningún plan puede publicarse por debajo de esto. */
export const PRECIO_MINIMO_USD = 25;

/**
 * Modelo comercial de GADU Control: Freemium, Pro y Premium.
 *
 * - Freemium ($0): 30 productos, 1 empleado, 1 revendedor. Sin landing pública.
 * - Pro ($35.000 ARS): 300 productos, 2 empleados, 2 revendedores. Landing
 *   pública con QR y variedad limitada de temas/diseños.
 * - Premium ($70.000 ARS): 1.000 productos, 10 empleados, 10 revendedores.
 *   Landing pública con QR y catálogo completo de temas/diseños.
 *
 * El Freemium es permanente. La **prueba Pro opt-in de 15 días** (Fases
 * 115/162/163) se habilita por etapas desde SuperAdmin y se activa una sola vez
 * por negocio (no aplica a Founder): no cambia el plan, no consume cupo y no
 * fija precio; solo habilita hasta 100 productos y la landing temporalmente.
 * Se libera cuando la plataforma completa los 60 cupos Pro pagos (F-05); el
 * Pro pago mantiene 300 productos y al vencer la prueba se vuelve a 30.
 * El upgrade a Pro/Premium se coordina desde la app.
 */

/** Plan gratuito permanente (fuente única de sus topes). */
export const PLAN_FREEMIUM = {
  id: "freemium",
  nombre: "Freemium",
  precioArs: 0,
  limiteProductos: 30,
  limiteEmpleados: 1,
  limiteRevendedores: 1,
} as const;

export type PlanComercialId = "freemium" | "pro" | "premium";

/** Temas limitados de Pro (3 × 2 con los diseños de abajo). */
export const TEMAS_LANDING_PRO: readonly string[] = [
  "libreta",
  "noir",
  "rose",
];

/** Temas completos de Premium (12 del catálogo). */
export const TEMAS_LANDING_PREMIUM: readonly string[] = [
  "libreta",
  "noir",
  "tinta",
  "rose",
  "bosque",
  "pizarra",
  "cobalto",
  "lavanda",
  "violeta",
  "durazno",
  "fucsia",
  "turquesa",
];

/** Diseños limitados de Pro. */
export const DISENOS_LANDING_PRO: readonly string[] = [
  "clasico",
  "editorial",
  "profesionales",
];

/** Diseños completos de Premium. */
export const DISENOS_LANDING_PREMIUM: readonly string[] = [
  "clasico",
  "editorial",
  "vidriera",
  "tienda",
  "web",
  "profesionales",
  "turnos",
  "inmobiliaria",
];

/** Plazos publicados por defecto (fallback si la base no informa). */
export const DURACIONES_PLAN: readonly number[] = [30, 90, 180, 365];
export type DuracionPlan = number;

const MESES_CONOCIDOS: Record<number, number> = {
  30: 1,
  90: 3,
  120: 4,
  180: 6,
  365: 12,
};

/** Meses que representa un plazo (acepta plazos nuevos por días). */
export function mesesDeDuracion(dias: number): number {
  const directo = MESES_CONOCIDOS[dias];
  if (Number.isFinite(directo) && directo > 0) return directo;
  const seguro = Number.isFinite(dias) && dias > 0 ? dias : 30;
  return Math.max(1, Math.round(seguro / 30));
}

/** Compatibilidad: mapa de meses de los plazos conocidos. */
export const MESES_POR_DURACION: Record<number, number> = {
  ...MESES_CONOCIDOS,
};

const DESCUENTOS_CONOCIDOS: Record<number, number> = {
  30: 0,
  90: 0.05,
  120: 0.08,
  180: 0.09,
  365: 0.15,
};

/** Descuento de referencia para un plazo; 0 si es un plazo nuevo. */
export function descuentoBaseDuracion(dias: number): number {
  const valor = DESCUENTOS_CONOCIDOS[dias];
  return Number.isFinite(valor) ? valor : 0;
}

/** Compatibilidad: descuentos de los plazos conocidos. */
export const DESCUENTO_POR_DURACION: Record<number, number> = {
  ...DESCUENTOS_CONOCIDOS,
};

export interface PlanPeriodo {
  dias: number;
  precioArs: number;
}

export interface PlanComercial {
  id: PlanComercialId;
  /** Debe coincidir con `planes.nombre` (unique en la base). */
  nombre: string;
  /** Bajada corta de la tarjeta. */
  para: string;
  /** Precio mensual en ARS, por negocio (no por persona). */
  precioArs: number;
  /** Referencia en USD para el ancla comercial. */
  precioUsdRef: number;
  /**
   * Fase 91: USD comercial guardado en `planes.precio_base_usd` (15/30/60).
   * `null` = todavía no se guardó; en ese caso el USD se deriva del ARS con el
   * blue vigente. Nunca se completa con `precioUsdRef` (que es nominal).
   */
  precioBaseUsd?: number | null;
  /** Debe coincidir con `planes.limite_empleados`. */
  limiteEmpleados: number;
  /** Debe coincidir con `planes.limite_revendedores`. */
  limiteRevendedores: number;
  /** Tope de productos activos del plan. */
  limiteProductos: number;
  /** Pro y Premium publican la landing; Freemium solo la previsualiza. */
  liberaLanding: boolean;
  /** Temas de landing permitidos para el plan. */
  temasLanding: readonly string[];
  /** Diseños de landing permitidos para el plan. */
  disenosLanding: readonly string[];
  /** Días de duración del período (si la base lo informa). */
  diasDuracion?: number;
  /** Precios por plazo (los activos del catálogo), con descuento por mayor plazo. */
  periodos: readonly PlanPeriodo[];
  /** Descuento aplicado por plazo, como fracción (0.09 = 9%). */
  descuentos: Record<string, number>;
  /** Plan que se destaca en la grilla. */
  destacado?: boolean;
}

/** Fila mínima y pública que devuelve `planes_publicos()` (sin ids ni datos internos). */
export interface PlanPublico {
  nombre: string;
  /** `freemium` | `pro` | `premium` (fase98). */
  codigo?: string;
  precioArs: number;
  /** Fase 91: USD comercial guardado en la base; `null`/ausente si falta. */
  precioBaseUsd?: number | null;
  limiteEmpleados: number;
  limiteRevendedores: number;
  limiteProductos?: number;
  liberaLanding?: boolean;
  temasLanding?: string[];
  disenosLanding?: string[];
  diasDuracion: number;
  /** Mapa `{ "30": 50000, "90": 142500, ... }` si la base lo informa. */
  preciosPeriodos?: Record<string, number>;
  /** Mapa de porcentajes `{ "30": 0, "90": 5, ... }` si la base lo informa. */
  descuentosPeriodos?: Record<string, number>;
  /** Plazos activos informados por el catálogo (Fase 89). */
  plazos?: number[];
}

/** Precio proporcional con descuento por plazo. */
export function calcularPeriodos(
  precioMensual: number,
  descuentos: Record<string, number> = DESCUENTO_POR_DURACION,
  plazos: readonly number[] = DURACIONES_PLAN,
): PlanPeriodo[] {
  const base = Number.isFinite(precioMensual) && precioMensual > 0
    ? precioMensual
    : 0;

  return plazos.map((dias) => {
    const descuento = Number(descuentos[dias]);
    const seguro = Number.isFinite(descuento)
      ? Math.min(0.95, Math.max(0, descuento))
      : descuentoBaseDuracion(dias);
    return {
      dias,
      precioArs: Math.round(
        base * mesesDeDuracion(dias) * (1 - seguro),
      ),
    };
  });
}

/** Precio de un plan para un plazo; cae al proporcional si falta el dato. */
export function precioPeriodo(
  plan: Pick<PlanComercial, "precioArs" | "periodos" | "descuentos">,
  dias: DuracionPlan,
): number {
  return (
    plan.periodos.find((periodo) => periodo.dias === dias)?.precioArs ??
    calcularPeriodos(plan.precioArs, plan.descuentos, [dias]).find(
      (periodo) => periodo.dias === dias,
    )?.precioArs ??
    plan.precioArs
  );
}

/** Descuento (fracción) del plan para un plazo. */
export function descuentoPeriodo(
  plan: Pick<PlanComercial, "descuentos">,
  dias: DuracionPlan,
): number {
  const valor = Number(plan.descuentos?.[dias]);
  return Number.isFinite(valor)
    ? Math.min(0.95, Math.max(0, valor))
    : descuentoBaseDuracion(dias);
}

export function etiquetaDuracion(dias: DuracionPlan): string {
  const meses = mesesDeDuracion(dias);
  return `${meses} ${meses === 1 ? "mes" : "meses"} (${dias} días)`;
}

/**
 * Los tres planes, en orden de precio ascendente.
 *
 * Tarifario estándar: USD 0 / 35 / 70 (a la referencia de $1.000). El cupo
 * vigente de Pro se rige por su tramo (`precioMensualPro` / `planConTramo`).
 * Los planes pagos superan el piso comercial de USD 25 por negocio/mes.
 */
const PLANES_BASE: ReadonlyArray<
  Omit<PlanComercial, "periodos" | "descuentos">
> = [
  {
    id: "freemium",
    nombre: "Freemium",
    para: "Para empezar sin costo",
    precioArs: 0,
    precioUsdRef: 0,
    limiteProductos: PLAN_FREEMIUM.limiteProductos,
    limiteEmpleados: PLAN_FREEMIUM.limiteEmpleados,
    limiteRevendedores: PLAN_FREEMIUM.limiteRevendedores,
    liberaLanding: false,
    temasLanding: ["libreta"],
    disenosLanding: ["clasico"],
  },
  {
    id: "pro",
    nombre: "Pro",
    para: "Para crecer y publicar tu web",
    precioArs: 35_000,
    precioUsdRef: 35,
    limiteProductos: 300,
    limiteEmpleados: 2,
    limiteRevendedores: 2,
    liberaLanding: true,
    temasLanding: [...TEMAS_LANDING_PRO],
    disenosLanding: [...DISENOS_LANDING_PRO],
    destacado: true,
  },
  {
    id: "premium",
    nombre: "Premium",
    para: "Para escalar el equipo",
    precioArs: 70_000,
    precioUsdRef: 70,
    limiteProductos: 1_000,
    limiteEmpleados: 10,
    limiteRevendedores: 10,
    liberaLanding: true,
    temasLanding: [...TEMAS_LANDING_PREMIUM],
    disenosLanding: [...DISENOS_LANDING_PREMIUM],
  },
];

export const PLANES_COMERCIALES: readonly PlanComercial[] = PLANES_BASE.map(
  (plan) => ({
    ...plan,
    periodos: calcularPeriodos(plan.precioArs),
    descuentos: { ...DESCUENTO_POR_DURACION },
  }),
);

/** Precio mínimo en ARS que habilita el piso comercial. */
export function pisoArs(): number {
  return PRECIO_MINIMO_USD * ARS_POR_USD_REFERENCIA;
}

/**
 * Margen del piso: el ARS guardado puede quedar por debajo del nominal porque
 * el precio comercial es en USD y el blue cambia. 10% de tolerancia.
 */
export const TOLERANCIA_PISO_ARS = 0.1;

/**
 * ¿El plan respeta el piso de USD 25 y la coherencia ARS ↔ USD?
 *
 * El precio comercial es en **USD** y el ARS guardado se calcula con el blue
 * vigente, así que ya no es un múltiplo fijo de $1.000: se acepta cualquier
 * ARS por encima de la referencia nominal (con la tolerancia del piso).
 * Lo usa el test; la landing no necesita evaluarlo en runtime.
 */
export function planCumplePiso(plan: PlanComercial): boolean {
  if (!Number.isFinite(plan.precioArs) || !Number.isFinite(plan.precioUsdRef)) {
    return false;
  }
  // El plan Freemium es $0 por definición: no aplica el piso comercial.
  if (plan.precioArs === 0) return plan.precioUsdRef === 0;
  if (plan.precioUsdRef < PRECIO_MINIMO_USD) return false;
  if (plan.precioArs < pisoArs()) return false;

  const arsMinimo =
    plan.precioUsdRef * ARS_POR_USD_REFERENCIA * (1 - TOLERANCIA_PISO_ARS);
  return plan.precioArs >= arsMinimo;
}

/** Etiqueta de límites para una tarjeta: "30 productos · 1 empleada · 1 revendedora". */
export function etiquetaLimites(plan: PlanComercial): string {
  const producto = plan.limiteProductos === 1 ? "producto" : "productos";
  const empleada = plan.limiteEmpleados === 1 ? "empleada" : "empleadas";
  const revendedora =
    plan.limiteRevendedores === 1 ? "revendedora" : "revendedoras";
  return `${plan.limiteProductos} ${producto} · ${plan.limiteEmpleados} ${empleada} · ${plan.limiteRevendedores} ${revendedora}`;
}

function normalizarNombre(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^plan\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function filaPublicaValida(fila: PlanPublico): boolean {
  return (
    Boolean(fila.nombre.trim()) &&
    Number.isFinite(fila.precioArs) &&
    fila.precioArs >= 0 &&
    Number.isFinite(fila.limiteEmpleados) &&
    fila.limiteEmpleados >= 0 &&
    Number.isFinite(fila.limiteRevendedores) &&
    fila.limiteRevendedores >= 0 &&
    (fila.limiteProductos === undefined ||
      (Number.isFinite(fila.limiteProductos) && fila.limiteProductos >= 0)) &&
    Number.isFinite(fila.diasDuracion) &&
    fila.diasDuracion >= 1
  );
}

function normalizarPlazos(valor: unknown): number[] {
  const vistos = new Set<number>();
  if (Array.isArray(valor)) {
    for (const crudo of valor) {
      const dias = Number(crudo);
      if (Number.isFinite(dias) && dias >= 7 && dias <= 730) {
        vistos.add(Math.trunc(dias));
      }
    }
  }
  if (vistos.size === 0) return [...DURACIONES_PLAN];
  return [...vistos].sort((a, b) => a - b);
}

function normalizarDescuentos(
  descuentos: Record<string, number> | undefined,
  plazos: readonly number[],
): Record<string, number> {
  const salida: Record<string, number> = {};

  for (const dias of plazos) {
    const crudo = Number(descuentos?.[String(dias)]);
    salida[dias] =
      Number.isFinite(crudo) && crudo >= 0 && crudo <= 100
        ? crudo / 100
        : descuentoBaseDuracion(dias);
  }

  return salida;
}

function normalizarPreciosPeriodos(
  precios: Record<string, number> | undefined,
  precioMensual: number,
  descuentos: Record<string, number>,
  plazos: readonly number[],
): Record<string, number> {
  const precio30 = Number(precios?.["30"]);
  const base =
    Number.isFinite(precio30) && precio30 > 0 ? precio30 : precioMensual;
  const calculados = calcularPeriodos(base, descuentos, plazos);
  const salida: Record<string, number> = {};

  for (const { dias, precioArs } of calculados) {
    const crudo = Number(precios?.[String(dias)]);
    salida[dias] =
      Number.isFinite(crudo) && crudo >= 0 ? Math.round(crudo) : precioArs;
  }

  return salida;
}

/**
 * Cruza los planes vigentes de la base con el tarifario comercial.
 *
 * - Primero busca por nombre normalizado (el seed usa los mismos nombres).
 * - Si la dueña/superadmin renombró un plan, intenta por límites de equipo.
 * - Si no hay filas válidas de `public.planes`, devuelve una lista vacía:
 *   el precio de la base es la única fuente pública. No se inventan tarifas
 *   de respaldo en código.
 *
 * El resultado puede tener menos de tres planes si la base no trae todos los
 * publicados; el consumidor debe mostrar “tarifario no disponible”.
 */
export function combinarPlanes(
  planesNube: readonly PlanPublico[] | null | undefined,
): PlanComercial[] {
  const base = PLANES_COMERCIALES.map((plan) => ({ ...plan }));
  if (!planesNube || planesNube.length === 0) return [];

  const filas = planesNube.filter(filaPublicaValida);

  const combinados: PlanComercial[] = [];
  for (const plan of base) {
    const porCodigo = filas.find(
      (fila) => fila.codigo && fila.codigo === plan.id,
    );
    const porNombre = filas.find(
      (fila) => normalizarNombre(fila.nombre) === normalizarNombre(plan.nombre),
    );
    // Sin código ni nombre que coincida, la fila es de otro esquema (planes
    // viejos): se ignora. Si no coincide ninguna, más abajo la lista queda
    // vacía y el consumidor muestra “tarifario no disponible”.
    const fila = porCodigo ?? porNombre;
    if (!fila) continue;

    const plazos = normalizarPlazos(fila.plazos);
    const descuentos = normalizarDescuentos(fila.descuentosPeriodos, plazos);
    const precios = normalizarPreciosPeriodos(
      fila.preciosPeriodos,
      fila.precioArs,
      descuentos,
      plazos,
    );
    const periodos = plazos.map((dias) => ({
      dias,
      precioArs: precios[dias],
    }));

    combinados.push({
      ...plan,
      nombre: fila.nombre.trim(),
      precioArs: precios[30] ?? fila.precioArs,
      precioBaseUsd:
        Number.isFinite(Number(fila.precioBaseUsd)) &&
        Number(fila.precioBaseUsd) > 0
          ? Number(fila.precioBaseUsd)
          : null,
      precioUsdRef:
        precios[30] === 0
          ? 0
          : Math.max(
              1,
              Math.round((precios[30] ?? fila.precioArs) / ARS_POR_USD_REFERENCIA),
            ),
      limiteEmpleados: fila.limiteEmpleados,
      limiteRevendedores: fila.limiteRevendedores,
      limiteProductos: fila.limiteProductos ?? plan.limiteProductos,
      liberaLanding: fila.liberaLanding ?? plan.liberaLanding,
      temasLanding:
        Array.isArray(fila.temasLanding) && fila.temasLanding.length > 0
          ? fila.temasLanding
          : plan.temasLanding,
      disenosLanding:
        Array.isArray(fila.disenosLanding) && fila.disenosLanding.length > 0
          ? fila.disenosLanding
          : plan.disenosLanding,
      diasDuracion: fila.diasDuracion,
      periodos,
      descuentos,
    });
  }

  // Si ninguna fila se pudo cruzar (nombres/límites distintos), no hay
  // tarifario público: el consumidor debe avisar que no está disponible.
  if (combinados.length === 0) return [];
  // No validamos orden ascendente: confiamos en que la base es la fuente de verdad.
  // Si los precios no son estrictamente ascendentes, solo logueamos warning
  // en desarrollo y usamos los datos de la nube (fuente de verdad).
  if (process.env.NODE_ENV !== "production") {
    const precios = combinados.map((plan) => plan.precioArs);
    const ordenados = [...precios].sort((a, b) => a - b);
    if (precios.some((precio, indice) => precio !== ordenados[indice])) {
      console.warn("[planes] precios de la nube no son ascendentes:", precios);
    }
  }

  return combinados;
}

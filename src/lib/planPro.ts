import { PLAN_FREEMIUM } from "./planesComerciales.ts";
import { linkWhatsapp } from "./catalogo.ts";
import {
  datosDeCobro,
  normalizarWhatsappCobro,
} from "./pagosInfo.ts";
import { formatearArs, LIMITE_ILIMITADO } from "./suscripcion.ts";

/**
 * Reglas de límites y upgrade del modelo Freemium / Pro / Premium.
 *
 * - Freemium: 30 productos, 1 empleado, 1 revendedor.
 * - Prueba Pro (15 días, overlay de Freemium): 100 productos; al vencer vuelve
 *   a 30 y pausa los excedentes. Se libera al completar los 60 cupos Pro pagos.
 * - Pro: 300 productos, 2 empleados, 2 revendedores + landing + QR.
 * - Premium: 1.000 productos, 10 empleados, 10 revendedores + landing + QR.
 *
 * La fuente de los topes es `planesComerciales.ts` / `planes` en Supabase.
 * Este módulo solo resuelve textos y links de upgrade.
 */

export const LIMITE_PRODUCTOS_FREEMIUM = PLAN_FREEMIUM.limiteProductos;

/** Tope de la Prueba Pro de 15 días (F-05 / Fase 169): 100 productos activos. */
export const LIMITE_PRODUCTOS_PRUEBA_PRO = 100;

/**
 * Negocios Pro pago activos que deben completarse para liberar la Prueba Pro
 * (compuerta de cupo 60, F-05 / Fase 169; umbral confirmado: >= 60).
 */
export const CUPOS_PRO_MINIMOS_PRUEBA = 60;

export type MotivoUpgrade =
  | "productos"
  | "landing"
  | "revendedoras"
  | "general";

export type PlanUpgrade = "pro" | "premium";

export interface BeneficioUpgrade {
  titulo: string;
  detalle: string;
}

export const PRECIOS_PLAN = {
  pro: 35_000,
  premium: 70_000,
  moneda: "ARS",
} as const;

/**
 * Precio mensual de Pro a mostrar en el próximo tramo.
 *
 * Fase 111 reemplaza el precio único por tramos ($15k/$20k/$25k/$35k). El
 * contador público trae el precio del próximo cupo; si todavía no llegó o no
 * está disponible, se conserva la tarifa estándar histórica para no romper la
 * landing ni los tests existentes.
 */
export function precioProDesde(
  contador?: { precioArs?: number | null } | null,
): number {
  const valor = Number(contador?.precioArs);
  return Number.isFinite(valor) && valor > 0
    ? Math.round(valor)
    : PRECIOS_PLAN.pro;
}

/** Texto corto: "desde $15.000/mes" o "desde $35.000/mes". */
export function textoPrecioProDesde(
  contador?: { precioArs?: number | null } | null,
): string {
  return `desde ${formatearArs(precioProDesde(contador))}/mes`;
}

export const BENEFICIOS_PRO: readonly BeneficioUpgrade[] = [
  {
    titulo: "Hasta 300 productos",
    detalle: "Cargá 300 productos activos en tu catálogo.",
  },
  {
    titulo: "Hasta 2 empleados y 2 revendedores",
    detalle: "Sumá dos personas de cada rol a tu equipo.",
  },
  {
    titulo: "Landing publicada + QR",
    detalle:
      "Tu página web oficial con 3 temas y 3 diseños, lista para compartir y con QR descargable.",
  },
];

export const BENEFICIOS_PREMIUM: readonly BeneficioUpgrade[] = [
  {
    titulo: "Hasta 1.000 productos",
    detalle: "Escalá el catálogo sin preocuparte por el tope.",
  },
  {
    titulo: "Hasta 10 empleados y 10 revendedores",
    detalle: "Equipo completo con todos los roles.",
  },
  {
    titulo: "Landing con catálogo completo de temas y diseños",
    detalle:
      "12 temas y 8 diseños para que tu página no se parezca a las demás, más QR descargable.",
  },
];

/** Tope de productos del plan; si no hay dato, cae al tope Freemium. */
export function limiteProductosDe(
  plan?: { limiteProductos?: number | null } | null,
): number {
  const valor = Number(plan?.limiteProductos);
  return Number.isFinite(valor) && valor >= 0
    ? Math.trunc(valor)
    : LIMITE_PRODUCTOS_FREEMIUM;
}

/**
 * Tope conservador para cuando `useSuscripcion()` todavía no cargó.
 *
 * `planCodigo`/`planPro` no distinguen por sí solos una prueba Pro de un Pro
 * pago: durante la prueba el plan real sigue siendo Freemium, pero el acceso
 * marca `planPro`. Por eso el llamador debe pasar `esPruebaPro` cuando lo sepa.
 *
 * Mientras la suscripción no resolvió no se asume el cupo pago: el fallback
 * para un estado Pro es 100 (`LIMITE_PRODUCTOS_PRUEBA_PRO`, el tope de la
 * Prueba Pro vigente). Una vez resuelta, `limiteProductosDeSuscripcion` usa
 * el tope real (300 Pro pago o 1.000 Premium). Esto impide que una Prueba Pro
 * cree el producto 101 durante la ventana de carga sin conocer aún el tope.
 */
export function limiteProductosFallback(
  planCodigo?: string | null,
  planPro?: boolean,
  esPruebaPro?: boolean,
): number {
  if (planCodigo === "premium") return 1_000;
  if (esPruebaPro === true) return LIMITE_PRODUCTOS_PRUEBA_PRO;
  // Conservador: ante la duda (trial o Pro pago aún sin suscripción),
  // el tope de la Prueba Pro vigente.
  if (planPro || planCodigo === "pro") return LIMITE_PRODUCTOS_PRUEBA_PRO;
  return LIMITE_PRODUCTOS_FREEMIUM;
}

/**
 * Tope de productos a partir de la suscripción completa.
 *
 * Founder/Lifetime y los límites ilimitados tienen prioridad absoluta: se les
 * asigna el cupo máximo real, igual que el trigger SQL (sin tope).
 */
export function limiteProductosDeSuscripcion(
  suscripcion?:
    | {
        esLifetime?: boolean;
        limitesIlimitados?: boolean;
        limites?: { productos?: number | null } | null;
        plan?: { limiteProductos?: number | null } | null;
      }
    | null,
): number {
  if (!suscripcion) return LIMITE_PRODUCTOS_FREEMIUM;
  if (suscripcion.esLifetime === true || suscripcion.limitesIlimitados === true) {
    return LIMITE_ILIMITADO;
  }
  const productos = Number(suscripcion.limites?.productos);
  if (Number.isFinite(productos) && productos >= 0) {
    return Math.trunc(productos);
  }
  return limiteProductosDe(suscripcion.plan);
}

/** ¿Se puede sumar un producto más con el tope actual? */
export function puedeAgregarProducto(
  limite: number,
  cantidadActual: number,
): boolean {
  const tope = Number.isFinite(limite) && limite >= 0
    ? Math.trunc(limite)
    : LIMITE_PRODUCTOS_FREEMIUM;
  const total = Number.isFinite(cantidadActual)
    ? Math.max(0, Math.trunc(cantidadActual))
    : 0;
  return total < tope;
}

/** `12 / 300 productos usados` o `1.000 productos · Premium`. */
export function textoUsoProductos(
  limite: number,
  cantidadActual: number,
  planNombre?: string | null,
): string {
  const tope = Number.isFinite(limite) && limite >= 0
    ? Math.trunc(limite)
    : LIMITE_PRODUCTOS_FREEMIUM;
  const total = Number.isFinite(cantidadActual)
    ? Math.max(0, Math.trunc(cantidadActual))
    : 0;
  const plan = String(planNombre ?? "").trim();
  if (plan && plan.toLowerCase() !== "freemium") {
    return `${total} ${total === 1 ? "producto" : "productos"} · ${plan}`;
  }
  return `${total} / ${tope} productos usados`;
}

/** Título del modal según el punto de conversión. */
export function tituloUpgrade(motivo: MotivoUpgrade): string {
  switch (motivo) {
    case "productos":
      return "Llegaste al tope de productos";
    case "landing":
      return "Publicá tu Landing Page";
    case "revendedoras":
      return "Sumá más revendedoras";
    default:
      return "Pasá a Pro o Premium";
  }
}

/** Bajada del modal según el punto de conversión. */
export function bajadaUpgrade(motivo: MotivoUpgrade): string {
  switch (motivo) {
    case "productos":
      return "Tu plan actual tiene un tope de productos. Con Pro o Premium cargás más y además liberás la landing con QR.";
    case "landing":
      return "Pro y Premium publican tu página web oficial con datos del negocio, ubicación, redes, link al catálogo y QR descargable.";
    case "revendedoras":
      return "Pro y Premium amplían los enlaces de venta con referencia y la cantidad de revendedoras del equipo.";
    default:
      return "Desbloqueá más productos, más equipo y la landing pública con QR.";
  }
}

/** Mensaje prearmado para activar un plan por WhatsApp. */
export interface OpcionesMensajeUpgrade {
  alias?: string | null;
  linkSuperadmin?: string | null;
  /** Texto base editable desde Superadmin; vacío = mensaje estándar. */
  mensajeBase?: string | null;
  /** Datos de conciliación de la Fase 2; se agregan solo si existen. */
  cuenta?: string | null;
  slug?: string | null;
  cupo?: number | null;
  tramo?: number | null;
  monto?: number | null;
  referencia?: string | null;
  vence?: string | null;
  garantia?: boolean;
  sinPermanencia?: boolean;
}

export function mensajeUpgradeWhatsApp(
  plan: PlanUpgrade,
  nombreComercio?: string | null,
  opciones: OpcionesMensajeUpgrade = {},
): string {
  const comercio = String(nombreComercio ?? "").trim();
  const nombrePlan = plan === "premium" ? "Premium" : "Pro";
  const baseEstandar = `Hola Franco, quiero activar el Plan ${nombrePlan} de GADU Control para cargar más productos, ampliar mi equipo y publicar mi Landing Page con QR.`;
  const basePersonalizada = String(opciones.mensajeBase ?? "").trim();
  const base = basePersonalizada || baseEstandar;
  const partes = [base];
  if (comercio) partes.push(`Mi comercio es ${comercio}.`);

  const cuenta = String(opciones.cuenta ?? "").trim();
  if (cuenta) partes.push(`Cuenta: ${cuenta}.`);

  const slug = String(opciones.slug ?? "").trim();
  if (slug) partes.push(`Página: /${slug}.`);

  const cupo = Number(opciones.cupo);
  const tramo = Number(opciones.tramo);
  if (Number.isFinite(cupo) && cupo > 0) {
    partes.push(
      `Cupo: #${Math.trunc(cupo)}${Number.isFinite(tramo) && tramo > 0 ? ` · Tramo ${Math.trunc(tramo)}` : ""}.`,
    );
  }

  const monto = Number(opciones.monto);
  if (Number.isFinite(monto) && monto > 0) {
    partes.push(`Monto: ${formatearArs(monto)}.`);
  }

  const alias = String(opciones.alias ?? "").trim();
  if (alias) partes.push(`Transferí el pago al alias ${alias}.`);

  const referencia = String(opciones.referencia ?? "").trim();
  if (referencia) partes.push(`Referencia: ${referencia}.`);

  const vence = String(opciones.vence ?? "").trim();
  if (vence) partes.push(`Vence: ${vence}.`);

  if (opciones.garantia === true) {
    partes.push(
      "Garantía de 20 días desde la activación: si cancelo dentro de ese plazo, pido la devolución del primer mes.",
    );
  }
  if (opciones.sinPermanencia === true) {
    partes.push("Sin permanencia: puedo cancelar cuando quiera.");
  }

  const link = String(opciones.linkSuperadmin ?? "").trim();
  if (link) partes.push(`Link de activación: ${link}`);

  return partes.join(" ");
}

/**
 * Link interno de Superadmin con el negocio y el plan precargados.
 * El query param no autoriza nada: la ruta sigue protegida por rol.
 */
export function linkActivacionSuperadmin(
  negocioId: string | null | undefined,
  plan: PlanUpgrade,
  baseUrl?: string | null,
): string | null {
  const id = String(negocioId ?? "").trim();
  if (!id) return null;
  const base = String(baseUrl ?? "").trim().replace(/\/+$/, "");
  return `${base}/superadmin/negocios/${encodeURIComponent(id)}?plan=${plan}&origen=activacion`;
}

/**
 * Link de WhatsApp para pedir un plan. Prioriza el número que se pase en
 * `opciones.whatsapp` (configuración de plataforma) y usa el entorno como
 * respaldo. Si no hay un número válido devuelve `null`: la activación nunca
 * debe abrir WhatsApp sin destinatario.
 */
export interface OpcionesLinkUpgrade extends OpcionesMensajeUpgrade {
  whatsapp?: string | null;
}

export function linkUpgradeWhatsApp(
  plan: PlanUpgrade,
  nombreComercio?: string | null,
  entorno: Record<string, string | undefined> = process.env,
  opciones: OpcionesLinkUpgrade = {},
): string | null {
  const mensaje = mensajeUpgradeWhatsApp(plan, nombreComercio, opciones);
  const cobro = datosDeCobro(entorno);
  const numero =
    normalizarWhatsappCobro(opciones.whatsapp) ??
    normalizarWhatsappCobro(cobro.whatsapp);
  if (!numero) return null;
  return linkWhatsapp(numero, mensaje);
}

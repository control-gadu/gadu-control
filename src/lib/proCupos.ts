import { diasGarantia } from "./planProDatos.ts";
import type { NegocioPro } from "./resumenPro.ts";

/**
 * Reglas puras del panel de cobros Pro (Tramo 2D).
 *
 * Sin React ni Supabase: las usa la UI, la capa de datos y los tests.
 * No ejecutan nada: solo deciden qué mostrar y qué texto usar.
 */

export type ModoAccionPro = "reembolso" | "cancelacion";

type NegocioPrecio = Pick<NegocioPro, "precioPactadoArs" | "planCodigo">;
type NegocioGarantia = Pick<
  NegocioPro,
  "esLifetime" | "garantiaEstado" | "garantiaHasta"
>;
type NegocioCancelacion = Pick<
  NegocioPro,
  "esLifetime" | "estadoCobro" | "planCodigo"
> & { esPruebaPro?: boolean };

/** Etiqueta del plan que se está cobrando (Freemium se convierte en Pro). */
export function planLabelPro(planCodigo: string | null | undefined): string {
  return planCodigo === "premium" ? "Premium" : "Pro";
}

/**
 * Precio mensual sugerido para el cobro:
 * - Pro: el precio pactado de su cupo; si falta, la tarifa estándar.
 * - Premium: $70.000.
 * - Freemium: el precio del próximo cupo, o $35.000 si no hay contador.
 */
export function precioMensualSugeridoPro(
  negocio: NegocioPrecio,
  precioProximoCupo?: number | null,
): number {
  const pactado = Number(negocio.precioPactadoArs);
  const proximo = Number(precioProximoCupo);

  if (negocio.planCodigo === "pro") {
    return Number.isFinite(pactado) && pactado > 0
      ? Math.round(pactado)
      : 35_000;
  }
  if (negocio.planCodigo === "premium") return 70_000;
  return Number.isFinite(proximo) && proximo > 0
    ? Math.round(proximo)
    : 35_000;
}

/** Monto del período: precio mensual × meses, con descuento opcional. */
export function sugerirMontoPro(
  precioMensual: number,
  dias: number,
  descuento = 0,
): number {
  const base = Number(precioMensual);
  const plazo = Number(dias);
  if (!Number.isFinite(base) || base <= 0) return 0;
  if (!Number.isFinite(plazo) || plazo <= 0) return 0;

  const meses = Math.max(1, Math.round(plazo / 30));
  const crudo = Number(descuento);
  const desc = Number.isFinite(crudo)
    ? Math.min(0.95, Math.max(0, crudo))
    : 0;

  return Math.round(base * meses * (1 - desc));
}

/** Valida la edición de un tramo antes de llamar a la RPC. */
export function validarTramoPro(
  tramo: number,
  precioUsd: number,
  arsPorUsd: number,
): "tramo_invalido" | "precio_usd_invalido" | "tasa_invalida" | "precio_ars_invalido" | null {
  const numeroTramo = Number(tramo);
  if (!Number.isInteger(numeroTramo) || numeroTramo < 1 || numeroTramo > 4) {
    return "tramo_invalido";
  }
  const usd = Number(precioUsd);
  if (!Number.isFinite(usd) || usd <= 0 || usd > 100000) {
    return "precio_usd_invalido";
  }
  const tasa = Number(arsPorUsd);
  if (!Number.isFinite(tasa) || tasa <= 0 || tasa > 1000000) {
    return "tasa_invalida";
  }
  const ars = Math.round(usd * tasa * 100) / 100;
  if (ars < 1000 || ars > 5000000) {
    return "precio_ars_invalido";
  }
  return null;
}

/** Valida el pago antes de llamar a la RPC; devuelve el motivo o `null`. */
export function validarPagoPro(
  dias: number,
  monto: number,
): "dias_invalidos" | "monto_invalido" | null {
  const plazo = Number(dias);
  if (!Number.isInteger(plazo) || plazo < 1 || plazo > 730) {
    return "dias_invalidos";
  }
  const importe = Number(monto);
  if (!Number.isFinite(importe) || importe <= 0) {
    return "monto_invalido";
  }
  return null;
}

/** Referencia de conciliación: CUPO-27-slug / PRO-slug. */
export function referenciaPagoPro(
  slug: string | null | undefined,
  cupo: number | null | undefined,
): string | null {
  const limpio = String(slug ?? "").trim();
  const numero = Number(cupo);
  if (Number.isInteger(numero) && numero >= 1) {
    return `CUPO-${numero}${limpio ? `-${limpio}` : ""}`;
  }
  return limpio ? `PRO-${limpio}` : null;
}

/**
 * Se puede reembolsar si la garantía está vigente o pedida y todavía no
 * venció. Un pedido posterior al día 20 se rechaza igual en la RPC.
 */
export function puedeReembolsar(
  negocio: NegocioGarantia,
  ahora: Date = new Date(),
): boolean {
  if (negocio.esLifetime) return false;
  if (
    negocio.garantiaEstado !== "vigente" &&
    negocio.garantiaEstado !== "solicitada"
  ) {
    return false;
  }
  return diasGarantia(negocio.garantiaHasta, ahora) > 0;
}

/** Se puede cancelar un plan pago activo; Founder y Freemium no. */
export function puedeCancelar(negocio: NegocioCancelacion): boolean {
  if (negocio.esLifetime) return false;
  if (negocio.esPruebaPro === true) return false;
  if (negocio.estadoCobro === "cancelado") return false;
  return negocio.planCodigo === "pro" || negocio.planCodigo === "premium";
}

/** El pago Pro solo aplica a Pro o a la conversión desde Freemium. */
export function puedeRegistrarPago(
  planCodigo: string | null | undefined,
  esLifetime: boolean,
): boolean {
  return !esLifetime && planCodigo !== "premium";
}

/** Mensaje limpio para los motivos que devuelven las RPC de Fase 1. */
export function mensajeErrorPro(motivo: string | null | undefined): string {
  switch (motivo) {
    case "sin_sql":
      return "Falta aplicar la Fase 1 (cupos, pagos y garantía) en Supabase.";
    case "no_superadmin":
      return "Solo una cuenta superadmin puede ver y operar los cobros Pro.";
    case "no_existe":
      return "Ese negocio ya no existe. Recargá la lista.";
    case "plan_invalido":
      return "El Plan Pro no está configurado o está inactivo en los planes.";
    case "monto_invalido":
      return "El monto debe ser mayor a cero.";
    case "dias_invalidos":
      return "El período debe estar entre 1 y 730 días.";
    case "es_founder":
      return "Es un negocio Founder: no se le cobra ni se le cambia el plan.";
    case "no_downgrade":
      return "Ese negocio ya tiene Premium: no se puede bajar a Pro desde un cobro.";
    case "sin_suscripcion":
      return "El negocio no tiene una suscripción para operar.";
    case "fuera_de_garantia":
      return "Pasaron los 20 días de garantía: el reembolso ya no aplica.";
    case "ya_reembolsado":
      return "El primer mes ya fue reembolsado.";
    case "sin_pago":
      return "No hay un pago de alta registrado para reembolsar.";
    default:
      return "No pudimos completar la operación. Probá de nuevo.";
  }
}

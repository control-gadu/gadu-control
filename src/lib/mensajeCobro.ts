/**
 * Mensaje único de WhatsApp para cobro, renovación, cancelación y garantía.
 *
 * Módulo puro (sin React ni Supabase). Reemplaza los mensajes armados a mano
 * en cada pantalla y siempre incluye los datos que permiten conciliar el pago:
 * comercio, slug, cuenta, cupo/tramo, monto, alias, vencimiento y referencia.
 *
 * Omite las líneas sin dato: nunca escribe "null" ni inventa importes.
 */

import { linkWhatsapp, normalizarWhatsappCobro } from "./catalogo.ts";
import { formatearArs } from "./suscripcion.ts";

export interface DatosMensajeCobro {
  comercio?: string | null;
  slug?: string | null;
  /** Correo de la cuenta que contrata (para no adivinar quién pagó). */
  cuenta?: string | null;
  plan?: string | null;
  cupo?: number | null;
  tramo?: number | null;
  monto?: number | null;
  alias?: string | null;
  cbu?: string | null;
  vence?: string | null;
  referencia?: string | null;
  /** Agrega la política de garantía de 20 días. */
  garantia?: boolean;
  /** Agrega "sin permanencia". */
  sinPermanencia?: boolean;
}

export interface DatosSolicitudCancelacion {
  comercio?: string | null;
  cupo?: number | null;
  /** Fecha visible hasta la que conserva el acceso. */
  accesoHasta?: string | null;
}

export interface DatosSolicitudGarantia {
  comercio?: string | null;
  cupo?: number | null;
  activadoEn?: string | null;
  monto?: number | null;
}

function limpiar(valor: unknown, max = 160): string | null {
  if (typeof valor !== "string") return null;
  const texto = valor.replace(/\s+/g, " ").trim().slice(0, max);
  return texto || null;
}

function numero(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : null;
}

/**
 * Mensaje de activación/renovación. La primera línea siempre existe; el resto
 * se agrega solo cuando hay dato.
 */
export function mensajeCobro(datos: DatosMensajeCobro): string {
  const plan = limpiar(datos.plan) ?? "Pro";
  const comercio = limpiar(datos.comercio);
  const slug = limpiar(datos.slug);
  const cuenta = limpiar(datos.cuenta);
  const cupo = numero(datos.cupo);
  const tramo = numero(datos.tramo);
  const monto = numero(datos.monto);
  const alias = limpiar(datos.alias);
  const cbu = limpiar(datos.cbu);
  const vence = limpiar(datos.vence);
  const referencia = limpiar(datos.referencia);

  const partes: string[] = [
    `Hola, quiero activar o renovar el Plan ${plan} de GADU Control.`,
  ];

  if (comercio) {
    partes.push(`Comercio: ${comercio}${slug ? ` (${slug})` : ""}`);
  }
  if (cuenta) partes.push(`Cuenta: ${cuenta}`);
  if (cupo !== null) {
    const tramoTexto = tramo !== null ? ` · Tramo ${tramo}` : "";
    partes.push(`Cupo: #${cupo}${tramoTexto}`);
  }
  if (monto !== null && monto > 0) {
    partes.push(`Monto: ${formatearArs(monto)}`);
  }
  if (alias) partes.push(`Alias: ${alias}`);
  if (cbu) partes.push(`CBU/CVU: ${cbu}`);
  if (vence) partes.push(`Vence: ${vence}`);
  if (referencia) partes.push(`Referencia: ${referencia}`);
  if (datos.garantia === true) {
    partes.push(
      "Garantía: 20 días desde la activación (devolución del primer mes si cancelo dentro de los 20 días).",
    );
  }
  if (datos.sinPermanencia === true) {
    partes.push("Sin permanencia: puedo cancelar cuando quiera.");
  }

  return partes.join("\n");
}

/** Link de WhatsApp con destinatario; `null` si no hay número válido. */
export function linkCobroPro(
  whatsapp: string | null | undefined,
  datos: DatosMensajeCobro,
): string | null {
  const numero = normalizarWhatsappCobro(whatsapp);
  return numero ? linkWhatsapp(numero, mensajeCobro(datos)) : null;
}

/** Pedido de baja: el comercio conserva el acceso hasta el fin del período. */
export function mensajeSolicitudCancelacion(
  datos: DatosSolicitudCancelacion = {},
): string {
  const comercio = limpiar(datos.comercio);
  const cupo = numero(datos.cupo);
  const accesoHasta = limpiar(datos.accesoHasta);

  const partes: string[] = [
    "Hola, quiero cancelar mi Plan Pro de GADU Control.",
  ];
  if (comercio) {
    partes.push(
      `Comercio: ${comercio}${cupo !== null ? ` (cupo #${cupo})` : ""}.`,
    );
  }
  if (accesoHasta) {
    partes.push(
      `Entiendo que mantengo el acceso hasta el ${accesoHasta} y que no se renueva automáticamente.`,
    );
  } else {
    partes.push("Entiendo que no se renueva automáticamente.");
  }
  return partes.join("\n");
}

/** Pedido de garantía: solo aplica dentro de los 20 días desde el alta. */
export function mensajeSolicitudGarantia(
  datos: DatosSolicitudGarantia = {},
): string {
  const comercio = limpiar(datos.comercio);
  const cupo = numero(datos.cupo);
  const activadoEn = limpiar(datos.activadoEn);
  const monto = numero(datos.monto);

  const partes: string[] = [
    "Hola, quiero solicitar la garantía de 20 días del Plan Pro de GADU Control.",
  ];
  if (comercio) {
    partes.push(
      `Comercio: ${comercio}${cupo !== null ? ` (cupo #${cupo})` : ""}.`,
    );
  }
  if (activadoEn) partes.push(`Activación: ${activadoEn}.`);
  if (monto !== null && monto > 0) {
    partes.push(`Primer pago: ${formatearArs(monto)}.`);
  }
  partes.push("Quedo a la espera de la devolución del primer mes.");
  return partes.join("\n");
}

/** Link de WhatsApp para un pedido (cancelación o garantía); `null` sin número. */
export function linkSolicitud(
  whatsapp: string | null | undefined,
  mensaje: string,
): string | null {
  const numero = normalizarWhatsappCobro(whatsapp);
  return numero ? linkWhatsapp(numero, mensaje) : null;
}

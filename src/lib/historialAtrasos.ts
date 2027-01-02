import type {
  Cuota,
  ReprogramacionCuota,
} from "@/types/models";

/**
 * Historial transparente de atrasos y acuerdos de pago.
 *
 * No bloquea ni sanciona: sólo resume hechos verificables (cuotas vencidas,
 * pagos posteriores al vencimiento y reprogramaciones) para que quien cobra
 * pueda conversar mejor con la persona.
 */

export type CalificacionAtraso =
  | "sin-datos"
  | "al-dia"
  | "ocasional"
  | "recurrente";

export interface EventoHistorial {
  id: string;
  tipo: "vencimiento" | "pago-tarde" | "reprogramacion";
  fecha: string;
  titulo: string;
  detalle: string;
}

export interface ResumenHistorial {
  calificacion: CalificacionAtraso;
  etiqueta: string;
  detalle: string;
  totalCuotas: number;
  vencidas: number;
  reprogramaciones: number;
  pagadasConAtraso: number;
  diasAtrasoMax: number;
  eventos: EventoHistorial[];
}

const TOLERANCIA = 0.01;

function redondear2(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

function fechaDePago(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const iso = valor.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

function diasEntre(desde: string, hasta: string): number {
  const a = Date.parse(`${desde}T00:00:00Z`);
  const b = Date.parse(`${hasta}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function notaTexto(nota: string | null | undefined): string {
  return String(nota ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
}

function saldoDe(cuota: Cuota): number {
  return Math.max(
    0,
    redondear2(Number(cuota.monto ?? 0) - Number(cuota.monto_pagado ?? 0)),
  );
}

/** Etiquetas claras; no se usan términos peyorativos ni bloqueos. */
export const ETIQUETAS_CALIFICACION: Record<CalificacionAtraso, string> = {
  "sin-datos": "Sin historial",
  "al-dia": "Al día",
  ocasional: "Atraso ocasional",
  recurrente: "Posterga seguido",
};

function eventosDeReprogramacion(
  cuota: Cuota,
  historial: ReprogramacionCuota[] | undefined,
): EventoHistorial[] {
  return (historial ?? []).map((evento) => {
    const nota = notaTexto(evento.nota);
    return {
      id: evento.id,
      tipo: "reprogramacion",
      fecha: evento.reprogramada_en,
      titulo: `Cuota ${cuota.numero_cuota} reprogramada`,
      detalle: `De ${evento.fecha_original} a ${evento.fecha_nueva}${
        nota ? ` · “${nota}”` : ""
      }`,
    };
  });
}

/**
 * Calcula el resumen por cliente.
 *
 * - Vencida: cuota con saldo y fecha anterior a hoy.
 * - Pago tarde: cuota pagada cuya fecha de pago es posterior al vencimiento.
 * - Reprogramación: evento guardado en la cuota (fecha original y nueva).
 * - Recurrente: 2+ cuotas vencidas o 2+ reprogramaciones, o 2+ pagos tarde.
 */
export function calcularHistorialAtrasos(
  cuotas: readonly Cuota[],
  hoyISO: string,
): ResumenHistorial {
  if (cuotas.length === 0) {
    return {
      calificacion: "sin-datos",
      etiqueta: ETIQUETAS_CALIFICACION["sin-datos"],
      detalle: "Todavía no hay cuotas para calificar.",
      totalCuotas: 0,
      vencidas: 0,
      reprogramaciones: 0,
      pagadasConAtraso: 0,
      diasAtrasoMax: 0,
      eventos: [],
    };
  }

  const eventos: EventoHistorial[] = [];
  let vencidas = 0;
  let reprogramaciones = 0;
  let pagadasConAtraso = 0;
  let diasAtrasoMax = 0;

  for (const cuota of cuotas) {
    const historial = Array.isArray(cuota.historial_reprogramaciones)
      ? cuota.historial_reprogramaciones
      : [];
    reprogramaciones += historial.length;
    eventos.push(...eventosDeReprogramacion(cuota, historial));

    const saldo = saldoDe(cuota);
    if (saldo > TOLERANCIA && cuota.fecha_vencimiento < hoyISO) {
      vencidas += 1;
      const dias = diasEntre(cuota.fecha_vencimiento, hoyISO);
      diasAtrasoMax = Math.max(diasAtrasoMax, dias);
      eventos.push({
        id: `vencida-${cuota.id}`,
        tipo: "vencimiento",
        fecha: cuota.fecha_vencimiento,
        titulo: `Cuota ${cuota.numero_cuota} vencida`,
        detalle: `${dias} día${dias === 1 ? "" : "s"} de atraso${
          notaTexto(cuota.nota_promesa) ? ` · “${notaTexto(cuota.nota_promesa)}”` : ""
        }`,
      });
    }

    const pago = fechaDePago(cuota.fecha_pago);
    if (pago && pago > cuota.fecha_vencimiento) {
      pagadasConAtraso += 1;
      const dias = diasEntre(cuota.fecha_vencimiento, pago);
      diasAtrasoMax = Math.max(diasAtrasoMax, dias);
      eventos.push({
        id: `pago-tarde-${cuota.id}`,
        tipo: "pago-tarde",
        fecha: pago,
        titulo: `Cuota ${cuota.numero_cuota} pagada con atraso`,
        detalle: `${dias} día${dias === 1 ? "" : "s"} después del vencimiento`,
      });
    }
  }

  const recurrente =
    vencidas >= 2 || reprogramaciones >= 2 || pagadasConAtraso >= 2;
  const conAntecedente =
    vencidas > 0 || reprogramaciones > 0 || pagadasConAtraso > 0;

  const calificacion: CalificacionAtraso = !conAntecedente
    ? "al-dia"
    : recurrente
      ? "recurrente"
      : "ocasional";

  const partes: string[] = [];
  if (vencidas > 0) {
    partes.push(`${vencidas} vencida${vencidas === 1 ? "" : "s"}`);
  }
  if (reprogramaciones > 0) {
    partes.push(
      `${reprogramaciones} reprogramación${reprogramaciones === 1 ? "" : "es"}`,
    );
  }
  if (pagadasConAtraso > 0) {
    partes.push(
      `${pagadasConAtraso} pago${pagadasConAtraso === 1 ? "" : "s"} con atraso`,
    );
  }
  if (diasAtrasoMax > 0) {
    partes.push(`hasta ${diasAtrasoMax} día${diasAtrasoMax === 1 ? "" : "s"}`);
  }

  eventos.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));

  return {
    calificacion,
    etiqueta: ETIQUETAS_CALIFICACION[calificacion],
    detalle: partes.length > 0 ? partes.join(" · ") : "Sin atrasos registrados.",
    totalCuotas: cuotas.length,
    vencidas,
    reprogramaciones,
    pagadasConAtraso,
    diasAtrasoMax,
    eventos: eventos.slice(0, 12),
  };
}

/**
 * La visibilidad se apoya en RLS y en `esClienteVisible`; esta guarda pura es
 * una segunda barrera para la UI y los tests.
 */
export function puedeVerHistorial(
  rol:
    | "admin"
    | "empleado"
    | "revendedor"
    | "gestor_catalogo"
    | "superadmin"
    | null
    | undefined,
  clienteCreadoPor: string | null | undefined,
  usuarioId: string | null | undefined,
): boolean {
  if (rol === "admin" || rol === "empleado") return true;
  if (rol === "revendedor") {
    return Boolean(usuarioId) && clienteCreadoPor === usuarioId;
  }
  return false;
}

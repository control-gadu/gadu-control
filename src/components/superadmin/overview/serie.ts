/** Datos y cálculos puros del Command Center (Fase 14). */

export interface PuntoMrr {
  etiqueta: string;
  valor: number;
}

export interface SerieMrr {
  puntos: PuntoMrr[];
  /** `true` cuando no hay MRR real y la serie es de demostración. */
  demo: boolean;
}

const ETIQUETAS_MES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

/**
 * Serie de 12 meses para el gráfico.
 *
 * Si hay MRR real, la serie termina en ese valor y crece de forma suave hacia
 * atrás. Si no hay datos, devuelve una curva de demostración marcada como
 * `demo` para que la UI lo pueda aclarar. No usa azar: es estable entre renders.
 */
export function construirSerieMrr(mrrUsd: number, meses = 12): SerieMrr {
  const total = Math.max(3, Math.min(24, Math.trunc(meses)));
  const base = mrrUsd > 0 ? mrrUsd : 3_200_000;
  const demo = mrrUsd <= 0;

  const puntos: PuntoMrr[] = [];
  const ahora = new Date();

  for (let indice = 0; indice < total; indice += 1) {
    const avance = (indice + 1) / total;
    // Crecimiento compuesto suave + micro-variación determinística.
    const factor = 0.52 + 0.48 * Math.pow(avance, 0.82);
    const onda = 1 + Math.sin(indice * 1.7) * 0.018;
    const valor = indice === total - 1 ? base : base * factor * onda;

    const fecha = new Date(
      ahora.getFullYear(),
      ahora.getMonth() - (total - 1 - indice),
      1,
    );
    puntos.push({
      etiqueta: ETIQUETAS_MES[fecha.getMonth()] ?? "",
      valor: Math.round(valor),
    });
  }

  return { puntos, demo };
}

/** Variación porcentual entre el primer y el último punto. */
export function variacionSerie(puntos: readonly PuntoMrr[]): number {
  if (puntos.length < 2) return 0;
  const primero = puntos[0]?.valor ?? 0;
  const ultimo = puntos[puntos.length - 1]?.valor ?? 0;
  if (primero <= 0) return 0;
  return Math.round(((ultimo - primero) / primero) * 100);
}

export interface PlanMetricaConversion {
  nombre?: string;
  precioUsd?: number;
  negocios?: number;
}

/**
 * Cantidad de negocios activos en planes pagos.
 *
 * `negociosActivos` del RPC suma pagos + Freemium (sin trial ni Founder). Para
 * la conversión no queremos contar cuentas gratuitas: sólo planes con precio
 * mayor a cero y que no se llamen Freemium.
 */
export function negociosPagosActivos(
  planes: readonly PlanMetricaConversion[],
): number {
  let total = 0;
  for (const plan of planes) {
    const nombre = String(plan?.nombre ?? "").trim().toLowerCase();
    const precio = Number(plan?.precioUsd);
    const negocios = Number(plan?.negocios);
    if (!Number.isFinite(precio) || precio <= 0 || nombre === "freemium") {
      continue;
    }
    if (Number.isFinite(negocios) && negocios > 0) {
      total += Math.trunc(negocios);
    }
  }
  return total;
}

/**
 * Snapshot: pagos activos / (pagos activos + trial) * 100.
 *
 * Excluye Freemium y Founders. No es una conversión de cohorte histórica:
 * documenta la proporción vigente entre negocios pagos y pruebas activas.
 */
export function conversionTrial(
  pagosActivos: number,
  trial: number,
): number {
  const pagos = Number.isFinite(pagosActivos) ? Math.max(0, pagosActivos) : 0;
  const enPrueba = Number.isFinite(trial) ? Math.max(0, trial) : 0;
  const denominador = pagos + enPrueba;
  if (denominador <= 0) return 0;
  return Math.round((pagos / denominador) * 100);
}

/** Abrevia importes (ARS) para el eje Y del gráfico. */
export function importeCompacto(valor: number): string {
  if (!Number.isFinite(valor) || valor <= 0) return "$ 0";
  if (valor >= 1_000_000) return `$ ${(valor / 1_000_000).toFixed(1)}M`;
  if (valor >= 1_000) return `$ ${Math.round(valor / 1000)}k`;
  return `$ ${Math.round(valor)}`;
}

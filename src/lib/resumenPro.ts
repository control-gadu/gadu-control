/**
 * Resumen de suscripciones Pro para SuperAdmin.
 *
 * Parsea la respuesta de `admin_suscripciones_resumen()` (4 bloques + una fila
 * por negocio), tolerando números como string, campos nulos y respuestas
 * parciales. Módulo puro para testear con `node --test`.
 */

import {
  etiquetaEstadoCobro,
  etiquetaTramo,
  normalizarEstadoCobro,
  normalizarGarantiaEstado,
  type EstadoCobroPro,
  type GarantiaEstado,
} from "./planProDatos.ts";

export interface BloquePro {
  tramo: number;
  desdeCupo: number;
  hastaCupo: number | null;
  precioArs: number;
  etiqueta: string;
  cuposAsignados: number;
  cuposActivos: number;
  mrrArs: number;
}

export interface TramoPro {
  tramo: number;
  desdeCupo: number;
  hastaCupo: number | null;
  precioArs: number;
  /** Fase 114: null = todavía no configurado en USD. */
  precioUsd: number | null;
  arsPorUsd: number | null;
  etiqueta: string;
  actualizadoEn: string | null;
  actualizadoPor: string | null;
}

export interface UltimoPagoPro {
  fecha: string | null;
  montoArs: number;
  periodoDias: number | null;
  aliasUsado: string | null;
  metodo: string | null;
  comprobanteUrl: string | null;
}

export interface NegocioPro {
  negocioId: string;
  nombreNegocio: string;
  slug: string | null;
  duenoEmail: string | null;
  planCodigo: string | null;
  esLifetime: boolean;
  cupoNumero: number | null;
  tramo: number | null;
  tramoEtiqueta: string;
  precioPactadoArs: number | null;
  fechaVisibleHasta: string | null;
  fechaVencimiento: string | null;
  diasRestantes: number | null;
  enGracia: boolean;
  estadoEfectivo: string | null;
  bloqueada: boolean;
  motivo: string | null;
  garantiaHasta: string | null;
  garantiaEstado: GarantiaEstado | null;
  estadoCobro: EstadoCobroPro;
  ultimoPago: UltimoPagoPro | null;
  /** Fase 114: prueba Pro activa/vencida y su fecha de fin. */
  esPruebaPro: boolean;
  proTrialHasta: string | null;
  /** Fase 163: la prueba Pro ya fue usada o consumida por Founder (no se repite). */
  proTrialUsado: boolean;
}

export interface ResumenPro {
  bloques: BloquePro[];
  negocios: NegocioPro[];
}

function objeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return objeto(valor[0]);
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function texto(valor: unknown, max = 200): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim().slice(0, max);
  return limpio || null;
}

function numero(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : null;
}

function enteroNoNegativo(valor: unknown): number {
  const n = numero(valor);
  return n !== null && Number.isInteger(n) && n >= 0 ? n : 0;
}

function booleano(valor: unknown): boolean {
  return valor === true || valor === "true";
}

function parseBloque(valor: unknown): BloquePro | null {
  const fila = objeto(valor);
  if (!fila) return null;

  const tramo = numero(fila.tramo);
  if (tramo === null || !Number.isInteger(tramo) || tramo < 1 || tramo > 4) {
    return null;
  }

  const desdeCupo = numero(fila.desde_cupo ?? fila.desdeCupo);
  const hastaCrudo = fila.hasta_cupo ?? fila.hastaCupo;
  const hastaCupo =
    hastaCrudo === null || hastaCrudo === undefined
      ? null
      : numero(hastaCrudo);

  return {
    tramo,
    desdeCupo: desdeCupo !== null ? Math.max(0, Math.trunc(desdeCupo)) : 0,
    hastaCupo:
      hastaCupo !== null ? Math.max(0, Math.trunc(hastaCupo)) : null,
    precioArs: Math.max(0, numero(fila.precio_ars ?? fila.precioArs) ?? 0),
    etiqueta:
      texto(fila.etiqueta) ?? etiquetaTramo(tramo),
    cuposAsignados: enteroNoNegativo(
      fila.cupos_asignados ?? fila.cuposAsignados,
    ),
    cuposActivos: enteroNoNegativo(
      fila.cupos_activos ?? fila.cuposActivos,
    ),
    mrrArs: Math.max(0, numero(fila.mrr_ars ?? fila.mrrArs) ?? 0),
  };
}

function parseUltimoPago(valor: unknown): UltimoPagoPro | null {
  const fila = objeto(valor);
  if (!fila) return null;

  const fecha = texto(fila.fecha);
  const montoArs = numero(fila.monto_ars ?? fila.montoArs) ?? 0;
  if (!fecha && montoArs === 0) return null;

  return {
    fecha,
    montoArs,
    periodoDias: (() => {
      const n = numero(fila.periodo_dias ?? fila.periodoDias);
      return n !== null && n > 0 ? Math.trunc(n) : null;
    })(),
    aliasUsado: texto(fila.alias_usado ?? fila.aliasUsado),
    metodo: texto(fila.metodo),
    comprobanteUrl: texto(
      fila.comprobante_url ?? fila.comprobanteUrl,
      500,
    ),
  };
}

function parseNegocio(valor: unknown): NegocioPro | null {
  const fila = objeto(valor);
  if (!fila) return null;

  const negocioId =
    texto(fila.negocio_id ?? fila.negocioId, 80) ?? null;
  if (!negocioId) return null;

  const tramoCrudo = numero(fila.tramo);
  const tramo =
    tramoCrudo !== null &&
    Number.isInteger(tramoCrudo) &&
    tramoCrudo >= 1 &&
    tramoCrudo <= 4
      ? tramoCrudo
      : null;

  const estadoCobro = normalizarEstadoCobro(fila.estado_cobro ?? fila.estadoCobro);

  return {
    negocioId,
    nombreNegocio: texto(fila.nombre_negocio ?? fila.nombreNegocio, 200) ?? "Negocio",
    slug: texto(fila.slug),
    duenoEmail: texto(fila.dueno_email ?? fila.duenoEmail),
    planCodigo: texto(fila.plan_codigo ?? fila.planCodigo),
    esLifetime: booleano(fila.es_lifetime ?? fila.esLifetime),
    cupoNumero: (() => {
      const n = numero(fila.cupo_numero ?? fila.cupoNumero);
      return n !== null && Number.isInteger(n) && n >= 1 ? n : null;
    })(),
    tramo,
    tramoEtiqueta: tramo ? etiquetaTramo(tramo) : "—",
    precioPactadoArs: (() => {
      const n = numero(fila.precio_pactado_ars ?? fila.precioPactadoArs);
      return n !== null && n > 0 ? n : null;
    })(),
    fechaVisibleHasta: texto(
      fila.fecha_visible_hasta ?? fila.fechaVisibleHasta,
    ),
    fechaVencimiento: texto(
      fila.fecha_vencimiento ?? fila.fechaVencimiento,
    ),
    diasRestantes: (() => {
      const n = numero(fila.dias_restantes ?? fila.diasRestantes);
      return n !== null ? Math.trunc(n) : null;
    })(),
    enGracia: booleano(fila.en_gracia ?? fila.enGracia),
    estadoEfectivo: texto(fila.estado_efectivo ?? fila.estadoEfectivo),
    bloqueada: booleano(fila.bloqueada),
    motivo: texto(fila.motivo),
    garantiaHasta: texto(fila.garantia_hasta ?? fila.garantiaHasta),
    garantiaEstado: normalizarGarantiaEstado(
      fila.garantia_estado ?? fila.garantiaEstado,
    ),
    estadoCobro,
    ultimoPago: parseUltimoPago(fila.ultimo_pago ?? fila.ultimoPago),
    esPruebaPro: booleano(fila.es_prueba_pro ?? fila.esPruebaPro),
    proTrialHasta: texto(fila.pro_trial_hasta ?? fila.proTrialHasta),
    proTrialUsado: booleano(fila.pro_trial_usado ?? fila.proTrialUsado),
  };
}

/**
 * Parsea `admin_tramos_pro()`. Devuelve `null` si la respuesta no es válida;
 * un array vacío es válido (base sin tramos, no debería pasar).
 */
export function parseTramosPro(valor: unknown): TramoPro[] | null {
  const fila = objeto(valor);
  if (!fila || fila.ok === false) return null;
  if (!Array.isArray(fila.tramos)) return null;

  const tramos: TramoPro[] = [];
  for (const item of fila.tramos) {
    const tramo = objeto(item);
    if (!tramo) continue;
    const numeroTramo = numero(tramo.tramo);
    if (
      numeroTramo === null ||
      !Number.isInteger(numeroTramo) ||
      numeroTramo < 1 ||
      numeroTramo > 4
    ) {
      continue;
    }

    const precioArs = numero(tramo.precio_ars ?? tramo.precioArs);
    if (precioArs === null || precioArs <= 0) continue;

    const hastaCrudo = tramo.hasta_cupo ?? tramo.hastaCupo;
    const hastaCupo =
      hastaCrudo === null || hastaCrudo === undefined
        ? null
        : numero(hastaCrudo);

    const precioUsd = numero(tramo.precio_usd ?? tramo.precioUsd);
    const arsPorUsd = numero(tramo.ars_por_usd ?? tramo.arsPorUsd);

    tramos.push({
      tramo: numeroTramo,
      desdeCupo: Math.max(
        0,
        Math.trunc(numero(tramo.desde_cupo ?? tramo.desdeCupo) ?? 0),
      ),
      hastaCupo:
        hastaCupo !== null ? Math.max(0, Math.trunc(hastaCupo)) : null,
      precioArs: Math.max(0, precioArs),
      precioUsd:
        precioUsd !== null && precioUsd > 0
          ? Math.round(precioUsd * 100) / 100
          : null,
      arsPorUsd:
        arsPorUsd !== null && arsPorUsd > 0
          ? Math.round(arsPorUsd * 10000) / 10000
          : null,
      etiqueta: texto(tramo.etiqueta) ?? etiquetaTramo(numeroTramo),
      actualizadoEn: texto(
        tramo.actualizado_en ?? tramo.actualizadoEn,
      ),
      actualizadoPor: texto(
        tramo.actualizado_por ?? tramo.actualizadoPor,
      ),
    });
  }

  return tramos;
}

/**
 * Parsea el JSON del RPC. Devuelve `null` si la respuesta no es un objeto o
 * viene marcada como error; si faltan arrays, devuelve listas vacías.
 */
export function parseResumenPro(valor: unknown): ResumenPro | null {
  const fila = objeto(valor);
  if (!fila || fila.ok === false) return null;

  const bloquesRaw = Array.isArray(fila.bloques) ? fila.bloques : [];
  const negociosRaw = Array.isArray(fila.negocios) ? fila.negocios : [];

  if (!Array.isArray(fila.bloques) && !Array.isArray(fila.negocios)) {
    return null;
  }

  return {
    bloques: bloquesRaw
      .map(parseBloque)
      .filter((bloque): bloque is BloquePro => bloque !== null)
      .sort((a, b) => a.tramo - b.tramo),
    negocios: negociosRaw
      .map(parseNegocio)
      .filter((negocio): negocio is NegocioPro => negocio !== null),
  };
}

/** Etiqueta del estado de cobro con fallback seguro. */
export function textoEstadoCobro(estado: unknown): string {
  return etiquetaEstadoCobro(estado);
}

/**
 * Agrupa las filas por bloque para renderizar la tabla por tramo.
 * Las filas sin tramo (Freemium o grandfather manual) van a `sinTramo`.
 */
export function agruparPorBloque(resumen: ResumenPro): {
  porTramo: Map<number, NegocioPro[]>;
  sinTramo: NegocioPro[];
} {
  const porTramo = new Map<number, NegocioPro[]>();
  const sinTramo: NegocioPro[] = [];

  for (const negocio of resumen.negocios) {
    if (negocio.tramo === null) {
      sinTramo.push(negocio);
      continue;
    }
    const lista = porTramo.get(negocio.tramo) ?? [];
    lista.push(negocio);
    porTramo.set(negocio.tramo, lista);
  }

  return { porTramo, sinTramo };
}

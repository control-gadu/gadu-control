/**
 * Parser puro del estado global de la Prueba Pro (Fases 162, 169 y 171).
 *
 * Sin dependencias de Next ni Supabase: lo usan el server component de la
 * landing (`pruebaProGlobalServidor`), el cliente de /suscripcion
 * (`pruebaProNube`) y SuperAdmin (`pruebaProAdminNube`), y se testea directo
 * con `node:test`.
 *
 * Fail-closed: cualquier respuesta inválida o sin los booleanos esperados
 * queda en `disponible: false`.
 */

export interface EstadoPruebaProGlobal {
  /** La RPC respondió ok: true con la forma esperada. */
  ok: boolean;
  /** Flag administrable de SuperAdmin (Fase 162). No implica ofrecer la prueba. */
  habilitada: boolean;
  /** >= 60 negocios Pro pago activos con pago confirmado (Fases 169 y 171). */
  compuertaAbierta: boolean;
  /** Conteo de negocios Pro pago activos; null si no vino o vino inválido. */
  cuposPagos: number | null;
  /** Umbral publicado por el servidor; null si no vino o vino inválido. */
  cuposRequeridos: number | null;
  /** Único campo que debe mirar la oferta: habilitada && compuertaAbierta. */
  disponible: boolean;
}

const ESTADO_INVALIDO: EstadoPruebaProGlobal = {
  ok: false,
  habilitada: false,
  compuertaAbierta: false,
  cuposPagos: null,
  cuposRequeridos: null,
  disponible: false,
};

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return comoObjeto(valor[0]);
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function numero(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : null;
}

/**
 * Normaliza la respuesta de `prueba_pro_global_estado()`.
 *
 * `disponible` es lo único que debe decidir si la oferta se muestra. El
 * servidor lo manda derivado desde la Fase 171; si faltara (backend previo)
 * se compone con los mismos booleanos. En ambos casos sólo es true con el
 * flag encendido Y la compuerta abierta.
 */
export function parseEstadoPruebaPro(valor: unknown): EstadoPruebaProGlobal {
  const cuerpo = comoObjeto(valor);
  if (!cuerpo || cuerpo.ok !== true) return { ...ESTADO_INVALIDO };

  const habilitada = cuerpo.habilitada === true;
  const compuertaAbierta = cuerpo.compuerta_abierta === true;
  const disponible =
    cuerpo.disponible === undefined
      ? habilitada && compuertaAbierta
      : cuerpo.disponible === true && habilitada && compuertaAbierta;

  return {
    ok: true,
    habilitada,
    compuertaAbierta,
    cuposPagos: numero(cuerpo.cupos_pro_pagos),
    cuposRequeridos: numero(cuerpo.cupos_pro_requeridos),
    disponible,
  };
}

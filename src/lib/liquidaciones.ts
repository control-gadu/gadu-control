/**
 * D7 — Reglas puras de liquidaciones de revendedoras.
 *
 * La RPC `registrar_liquidacion_revendedora` bloquea un monto que supere el
 * saldo pendiente salvo confirmación explícita (`p_permitir_exceso`). La UI
 * usa estas mismas reglas para avisar y pedir la confirmación antes de llamar.
 * Tolerancia de 0,01 alineada con la RPC.
 */

export const TOLERANCIA_LIQUIDACION = 0.01;

/** ¿El monto supera el saldo pendiente? (misma tolerancia que la RPC). */
export function excedeSaldoPendiente(
  monto: number,
  saldoPendiente: number,
): boolean {
  const m = Number(monto);
  const pendiente = Number(saldoPendiente);
  if (!Number.isFinite(m) || !Number.isFinite(pendiente)) return false;
  return m > Math.max(0, pendiente) + TOLERANCIA_LIQUIDACION;
}

/**
 * D7: cuánto queda por encima del saldo pendiente (0 si no excede).
 * Responde la misma pregunta que la RPC: el exceso se registra como saldo a
 * favor de la revendedora.
 */
export function excesoLiquidacion(
  monto: number,
  saldoPendiente: number,
): number {
  if (!excedeSaldoPendiente(monto, saldoPendiente)) return 0;
  const m = Number(monto);
  const pendiente = Math.max(0, Number(saldoPendiente));
  return Math.round((m - pendiente) * 100) / 100;
}

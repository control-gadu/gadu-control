/**
 * Programación del sync automático tras encolar un cambio (Tramo T5).
 *
 * Módulo puro (sin Dexie, timers ni React) para poder probar la decisión con
 * `node --test`. El motor usa `esperaParaSyncAutomatico` al programar el
 * `setTimeout` de `intentarSincronizarEnSegundoPlano()`.
 *
 * Objetivos:
 * - **Latencia baja**: después de guardar, el intento arranca en ~60 ms y no
 *   en 300 ms como antes.
 * - **Sin saturar**: el debounce agrupa las escrituras de una misma
 *   transacción y el cooldown impide iniciar más de un sync automático cada
 *   `INTERVALO_MINIMO_SYNC_MS` (300 ms).
 */

/** Espera base desde la última escritura (debounce corto). */
export const RETARDO_SYNC_AUTOMATICO_MS = 60;

/** Separación mínima entre dos disparos automáticos (cooldown anti-ráfaga). */
export const INTERVALO_MINIMO_SYNC_MS = 300;

/**
 * Cuánto esperar (ms) hasta el próximo intento automático de sync.
 *
 * - Sin disparo previo: `RETARDO_SYNC_AUTOMATICO_MS`.
 * - Si el último disparo fue hace `INTERVALO_MINIMO_SYNC_MS` o más: lo mismo
 *   (debounce normal).
 * - Si fue hace menos: se espera hasta completar el intervalo mínimo, pero
 *   nunca menos que el debounce corto (así también agrupa la ráfaga).
 *
 * `ahora` y `ultimoDisparoMs` se reciben como números (ms) para testear sin
 * reloj real. Un `ultimoDisparoMs` "en el futuro" (reloj movido) se trata como
 * recién disparado.
 */
export function esperaParaSyncAutomatico(
  ahora: number,
  ultimoDisparoMs: number | null,
  opciones: { retardoMs?: number; intervaloMinimoMs?: number } = {},
): number {
  const retardo = opciones.retardoMs ?? RETARDO_SYNC_AUTOMATICO_MS;
  const intervalo = opciones.intervaloMinimoMs ?? INTERVALO_MINIMO_SYNC_MS;

  if (ultimoDisparoMs === null) return retardo;

  const transcurrido = Math.max(0, ahora - ultimoDisparoMs);
  if (transcurrido >= intervalo) return retardo;

  return Math.max(retardo, intervalo - transcurrido);
}

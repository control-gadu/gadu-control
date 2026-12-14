/**
 * Resultado de sincronización para feedback visual.
 *
 * Un resultado "omitido" por cooldown no es un error: no ejecutó push ni pull.
 * En cambio, `failedCount > 0` o `pullOk === false` sí deben dejar de mostrar
 * "al día" en la UI.
 */
export interface ResultadoSyncParaFeedback {
  failedCount: number;
  pullOk: boolean;
  skipped?: boolean;
}

export function esResultadoSyncConError(
  resultado: ResultadoSyncParaFeedback | null | undefined,
): boolean {
  if (!resultado || resultado.skipped) return false;
  return resultado.failedCount > 0 || resultado.pullOk === false;
}

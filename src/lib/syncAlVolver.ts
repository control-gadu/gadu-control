/**
 * Guardas para el sync automático al volver a la pestaña/PWA.
 *
 * Sólo se dispara si hay una sesión activa, la ventana está visible y hay red.
 * El cooldown real y la deduplicación viven en `sincronizarUnaVez`; acá no se
 * usa `force`.
 */
export interface ContextoSyncAlVolver {
  visible: boolean;
  sesionActiva: boolean;
  online: boolean;
}

export function debeSincronizarAlVolver(
  contexto: ContextoSyncAlVolver,
): boolean {
  return contexto.visible && contexto.sesionActiva && contexto.online;
}

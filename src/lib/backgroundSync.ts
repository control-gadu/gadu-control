import {
  sincronizarAhora,
  type ResultadoSincronizacionCompleta,
} from "@/db/syncEngine";

/**
 * Background Sync de la PWA.
 *
 * El Service Worker no puede hablar con Supabase usando la sesión de la app:
 * la sesión vive en cookies/almacenamiento del cliente. Lo que hacemos es
 * registrar el tag `pm-sync` y, cuando el sistema operativo lo despierta,
 * pedirle a las pestañas abiertas que ejecuten la sincronización real.
 *
 * Si el navegador no soporta SyncManager, la app sigue usando el listener de
 * `online` como fallback.
 */

const TAG = "pm-sync";

type ServiceWorkerRegistrationConSync = ServiceWorkerRegistration & {
  sync?: {
    register: (tag: string) => Promise<void>;
  };
};

export async function registrarBackgroundSync(): Promise<void> {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;

  try {
    // Evita esperar para siempre en desarrollo, donde el SW no se registra.
    const existente = await navigator.serviceWorker.getRegistration();
    if (!existente) return;

    const registro = await navigator.serviceWorker.ready;
    const sync = (registro as ServiceWorkerRegistrationConSync).sync;
    if (!sync?.register) return;
    await sync.register(TAG);
  } catch {
    // Safari/Firefox o contexto sin permiso: el fallback online sigue activo.
  }
}

/** Escucha el aviso que manda el SW cuando el SO ejecuta Background Sync. */
export function escucharBackgroundSync(handler: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (!("serviceWorker" in navigator)) return () => undefined;

  const alRecibir = (evento: MessageEvent) => {
    if (evento.data?.type === "PM_SYNC_NOW") handler();
  };

  navigator.serviceWorker.addEventListener("message", alRecibir);
  return () => navigator.serviceWorker.removeEventListener("message", alRecibir);
}

/* -------------------------------------------------------------------------- */
/* Coordinación de sincronizaciones completas                                 */
/* -------------------------------------------------------------------------- */

/**
 * Varios componentes (SessionGuard, AccesoProvider, CargaInicialDatos,
 * SyncBadge) piden un sync al abrir la app. El motor deduplica el push, pero
 * no el pull: esta capa comparte la promesa en curso y aplica un cooldown corto
 * para no encadenar ráfagas de requests.
 *
 * Un botón manual pasa `force: true` para no quedar bloqueado por el cooldown.
 */
const COOLDOWN_MS = 4_000;

let syncEnCurso: Promise<ResultadoSincronizacionCompleta> | null = null;
let ultimaFinalizacion = 0;
let ultimoResultadoSync: ResultadoSincronizacionCompleta | null = null;

/** Evento para que el badge/feedback conozca el resultado del último intento. */
export const EVENTO_SYNC_RESULTADO = "pm:sync-resultado";

/** Último sync completado; sirve para inicializar el badge al montar. */
export function getUltimoResultadoSync(): ResultadoSincronizacionCompleta | null {
  return ultimoResultadoSync;
}

export interface OpcionesSincronizarUnaVez {
  force?: boolean;
}

export function sincronizarUnaVez(
  opciones: OpcionesSincronizarUnaVez = {},
): Promise<ResultadoSincronizacionCompleta> {
  const ahora = Date.now();

  if (!opciones.force && ahora - ultimaFinalizacion < COOLDOWN_MS) {
    // No ejecutamos push ni pull. No devolvemos un pullOk exitoso porque la
    // UI podría mostrar un falso "al día" sin haber consultado la nube.
    return Promise.resolve({
      successCount: 0,
      failedCount: 0,
      pullOk: false,
      skipped: true,
    });
  }

  if (syncEnCurso) return syncEnCurso;

  syncEnCurso = sincronizarAhora()
    .then((resultado) => {
      ultimoResultadoSync = resultado;
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(EVENTO_SYNC_RESULTADO, { detail: resultado }),
        );
      }
      return resultado;
    })
    .finally(() => {
      syncEnCurso = null;
      ultimaFinalizacion = Date.now();
    });

  return syncEnCurso;
}

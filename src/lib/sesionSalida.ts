import { limpiarAccesoActual } from "@/lib/accesoActual";
import { limpiarAccesoCache } from "@/lib/accesoNube";
import { limpiarSesionBoveda } from "@/lib/bovedaSesion";
import {
  finalizarSesionSoporte,
  leerSesionSoporte,
  limpiarSesionSoporte,
} from "@/lib/impersonacionNube";
import {
  prepararBorradoLocal,
  type ResultadoBorradoLocal,
} from "@/lib/limpiezaLocal";
import { clearActiveUser } from "@/lib/session";
import { limpiarCacheMiSuscripcion } from "@/lib/suscripcionNube";
import {
  cerrarSesion,
  getSupabaseClient,
} from "@/lib/supabase/client";

/**
 * Cierre de sesión completo (Fase 3).
 *
 * Es el único camino que deben usar los botones "Cerrar sesión". Hace, en este
 * orden:
 *
 *   1. `supabase.auth.signOut()` con un tope de tiempo: si no hay red, no se
 *      puede colgar la salida.
 *   2. Si después de eso la sesión local sigue viva (cookie vieja / PWA), se
 *      fuerza `signOut({ scope: "local" })` para no volver a entrar sin querer.
 *   3. Limpia el estado local: acceso en memoria, cache del rol/negocio en
 *      IndexedDB, cuenta activa del dispositivo y marcas de sincronización.
 *   4. Recarga completa con `window.location.href = "/login?salida=1"`.
 *      La recarga es intencional: el middleware y los service worker de la PWA
 *      no pueden reutilizar el documento/sesión anterior. El parámetro `salida`
 *      le dice a `/login` que no rebote a la app aunque quede una cookie vieja
 *      (el login normal sigue redirigiendo solo si hay sesión real).
 */

/** Tope para el signOut remoto: sin red igual hay que poder salir. */
const TOPE_SIGNOUT_MS = 4_000;

/** Ruta final de salida. La marca evita el rebote del login en la PWA. */
export const RUTA_SALIDA = "/login?salida=1";

function conTope<T>(promesa: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promesa.catch(() => null),
    new Promise<null>((resolver) => setTimeout(() => resolver(null), ms)),
  ]);
}

/** Borra las marcas de "ya sincronicé" para que el próximo ingreso baje todo. */
function limpiarClavesDeSincronizacion(): void {
  try {
    const claves: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const clave = window.sessionStorage.key(i);
      if (clave?.startsWith("pm.sync.")) claves.push(clave);
    }
    claves.forEach((clave) => window.sessionStorage.removeItem(clave));
  } catch {
    /* sessionStorage bloqueado */
  }
}

/**
 * Tras un signOut remoto fallido, fuerza la limpieza local de la sesión.
 * `scope: "local"` no llama al servidor: solo borra la sesión del navegador.
 */
async function asegurarSinSesionLocal(): Promise<void> {
  const cliente = getSupabaseClient();
  if (!cliente) return;

  try {
    // `signOut({ scope: "local" })` no llama a la red, pero el cliente de Auth
    // puede quedar esperando un lock interno. No permitimos que bloquee la salida.
    await conTope(cliente.auth.signOut({ scope: "local" }), 2_000);
  } catch {
    /* si tampoco se puede, el middleware decide con la cookie que quede */
  }
}

/** Cierra la sesión y recarga en `/login` (ver comentario del módulo). */
export async function cerrarSesionCompleta(
  opciones: {
    saltarCacheAcceso?: boolean;
    /** El banner ya finalizó la impersonación antes de llamar a este helper. */
    omitirFinalizarSoporte?: boolean;
  } = {},
): Promise<void> {
  // 0. Si hay una sesión asistida abierta, cerrar su fila y auditar el fin
  // antes de destruir la sesión target. El banner lo hace explícitamente y
  // pasa `omitirFinalizarSoporte` para no repetir la llamada.
  if (!opciones.omitirFinalizarSoporte) {
    try {
      if (leerSesionSoporte()?.impersonacionId) {
        await conTope(finalizarSesionSoporte(), 4_000);
      }
    } catch {
      /* el signOut debe continuar aunque falle la auditoría */
    }
  }

  try {
    // 1. signOut remoto, sin poder colgar la UI.
    try {
      await conTope(cerrarSesion(), TOPE_SIGNOUT_MS);
    } catch {
      /* `cerrarSesion` ya es best-effort */
    }

    // 2. Si quedó sesión local, la borramos sin red. También con tope: un
    // lock interno de Supabase no puede impedir llegar al login.
    await conTope(asegurarSinSesionLocal(), 2_500);

    // 3. Estado local y caches de acceso.
    try {
      limpiarAccesoActual();
    } catch {
      /* estado en memoria bloqueado */
    }
    try {
      limpiarSesionBoveda();
    } catch {
      /* bóveda bloqueada */
    }
    try {
      limpiarSesionSoporte();
    } catch {
      /* handoff de soporte bloqueado */
    }
    if (!opciones.saltarCacheAcceso) {
      try {
        // IndexedDB puede quedar bloqueada por otra pestaña/upgrade. La salida
        // no puede esperar indefinidamente a que Dexie termine.
        await conTope(limpiarAccesoCache(), 1_200);
      } catch {
        /* IndexedDB bloqueada: el cache es solo una ayuda */
      }
    }
    try {
      clearActiveUser();
    } catch {
      /* localStorage bloqueado */
    }
    limpiarClavesDeSincronizacion();

    // 3b. Cache de suscripción (evita datos viejos al volver)
    try {
      limpiarCacheMiSuscripcion();
    } catch {
      /* cache bloqueado */
    }
  } finally {
    // 4. Recarga completa SIEMPRE, incluso si falló una limpieza. La PWA y el
    // middleware no pueden reusar la sesión vieja.
    if (typeof window !== "undefined") {
      try {
        window.location.href = RUTA_SALIDA;
      } catch {
        try {
          window.location.replace(RUTA_SALIDA);
        } catch {
          /* último recurso: no hay más API de navegación disponible */
        }
      }
    }
  }
}

/**
 * Acción explícita de dispositivo compartido: valida pendientes, borra la base
 * local de esta cuenta y recién después cierra sesión. Si hay cambios sin
 * sincronizar no cierra sesión: devuelve el bloqueo para que la UI avise.
 */
export async function cerrarSesionYBorrarDatosLocales(): Promise<ResultadoBorradoLocal> {
  const borrado = await conTope(prepararBorradoLocal(), 1_500);
  if (!borrado) {
    // No pudimos verificar/borrar por una base bloqueada. Cerramos igual para
    // no dejar la sesión colgada; el aviso queda en el resultado.
    await cerrarSesionCompleta({ saltarCacheAcceso: true });
    return {
      ok: false,
      motivo: "error",
      error:
        "La base local no respondió a tiempo. Cerramos la sesión igual; revisá los datos del dispositivo antes de volver a entrar.",
    };
  }
  if (!borrado.ok) return borrado;

  await cerrarSesionCompleta({ saltarCacheAcceso: true });
  return borrado;
}

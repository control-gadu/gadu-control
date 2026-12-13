/**
 * Coordinación de pestañas para el cambio de negocio.
 *
 * - Heartbeat por pestaña en localStorage: si otra pestaña del mismo usuario
 *   sigue viva, el switch se bloquea con un mensaje claro.
 * - Web Locks (si el navegador lo soporta) serializa el rechequeo de cola y el
 *   borrado local entre pestañas.
 *
 * Es una defensa de aplicación, no una autorización: RLS y las RPC siguen
 * siendo la frontera real.
 */

const PREFIJO = "pm.negocio.pestana.";
export const LATIDO_MS = 2_000;
export const PESTANA_VENCIDA_MS = 6_000;

export interface AlmacenPestanas {
  length: number;
  key(indice: number): string | null;
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
  removeItem(clave: string): void;
}

interface Latido {
  tabId: string;
  vistoEn: number;
}

function almacenPorDefecto(): AlmacenPestanas | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function clave(usuarioId: string, tabId: string): string {
  return `${PREFIJO}${String(usuarioId).trim()}.${String(tabId).trim()}`;
}

function leerLatido(crudo: string | null): Latido | null {
  if (!crudo) return null;
  try {
    const datos = JSON.parse(crudo) as Partial<Latido>;
    if (
      typeof datos.tabId !== "string" ||
      !datos.tabId ||
      typeof datos.vistoEn !== "number" ||
      !Number.isFinite(datos.vistoEn)
    ) {
      return null;
    }
    return { tabId: datos.tabId, vistoEn: datos.vistoEn };
  } catch {
    return null;
  }
}

/** Registra/actualiza el latido de esta pestaña. */
export function registrarPestana(
  usuarioId: string,
  tabId: string,
  almacen: AlmacenPestanas | null = almacenPorDefecto(),
  ahora: number = Date.now(),
): void {
  const uid = String(usuarioId ?? "").trim();
  const tab = String(tabId ?? "").trim();
  if (!almacen || !uid || !tab) return;
  try {
    almacen.setItem(
      clave(uid, tab),
      JSON.stringify({ tabId: tab, vistoEn: ahora } satisfies Latido),
    );
  } catch {
    /* almacenamiento lleno/bloqueado */
  }
}

/** Borra el latido de esta pestaña. */
export function limpiarPestana(
  usuarioId: string,
  tabId: string,
  almacen: AlmacenPestanas | null = almacenPorDefecto(),
): void {
  const uid = String(usuarioId ?? "").trim();
  const tab = String(tabId ?? "").trim();
  if (!almacen || !uid || !tab) return;
  try {
    almacen.removeItem(clave(uid, tab));
  } catch {
    /* ignorado */
  }
}

/** Otras pestañas vivas del mismo usuario, sin contar la actual. */
export function otrasPestanasActivas(
  usuarioId: string,
  tabId: string,
  almacen: AlmacenPestanas | null = almacenPorDefecto(),
  ahora: number = Date.now(),
): string[] {
  const uid = String(usuarioId ?? "").trim();
  const tab = String(tabId ?? "").trim();
  if (!almacen || !uid || !tab) return [];

  const prefijo = `${PREFIJO}${uid}.`;
  const vivas: string[] = [];
  const aBorrar: string[] = [];

  try {
    for (let i = 0; i < almacen.length; i += 1) {
      const key = almacen.key(i);
      if (!key || !key.startsWith(prefijo)) continue;
      const latido = leerLatido(almacen.getItem(key));
      if (!latido) {
        aBorrar.push(key);
        continue;
      }
      if (ahora - latido.vistoEn > PESTANA_VENCIDA_MS) {
        aBorrar.push(key);
        continue;
      }
      if (latido.tabId !== tab) vivas.push(latido.tabId);
    }
    for (const key of aBorrar) almacen.removeItem(key);
  } catch {
    return [];
  }

  return [...new Set(vivas)];
}

export function hayOtraPestanaActiva(
  usuarioId: string,
  tabId: string,
  almacen: AlmacenPestanas | null = almacenPorDefecto(),
  ahora: number = Date.now(),
): boolean {
  return otrasPestanasActivas(usuarioId, tabId, almacen, ahora).length > 0;
}

/* -------------------------------------------------------------------------- */
/* Web Locks                                                                  */
/* -------------------------------------------------------------------------- */

interface LockManagerLike {
  request<T>(
    name: string,
    options: { mode: "exclusive" },
    callback: () => Promise<T>,
  ): Promise<T>;
}

/** Serializa el rechequeo/purga entre pestañas cuando Web Locks existe. */
export async function conBloqueoCambioNegocio<T>(
  tarea: () => Promise<T>,
): Promise<T> {
  if (typeof navigator === "undefined") return tarea();
  const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
  if (!locks) return tarea();
  return locks.request("gadu-negocio-switch", { mode: "exclusive" }, tarea);
}

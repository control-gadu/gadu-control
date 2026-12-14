/**
 * Sesión de la Bóveda de Contabilidad (Balance).
 *
 * Reglas de negocio:
 * - El desbloqueo dura como máximo **60 minutos** desde que se ingresó el PIN
 *   (o la biometría). Pasado ese plazo hay que volver a pedir la clave.
 * - Además, si pasan **15 minutos sin actividad**, la bóveda se bloquea aunque
 *   no haya llegado el tope absoluto. Así, si la dueña deja el teléfono en el
 *   mostrador, el Balance no queda abierto.
 *
 * El estado se guarda en `sessionStorage` por usuario y negocio (no en
 * Supabase): no genera *Egress* ni *Disk IO* remoto y desaparece al cerrar la
 * pestaña. Cambiar de negocio nunca reutiliza el desbloqueo de otro negocio.
 *
 * Este módulo es puro (sin React ni Dexie) para poder testearlo con
 * `node --test`.
 */

/** Tope absoluto desde el desbloqueo. */
export const BOVEDA_TTL_MS = 60 * 60 * 1000;

/** Bloqueo por inactividad. */
export const BOVEDA_IDLE_MS = 15 * 60 * 1000;

/** Cada cuánto revisamos el vencimiento mientras la bóveda está abierta. */
export const BOVEDA_TICK_MS = 20 * 1000;

/** Caché del `hasPin` para no repetir la RPC en cada navegación. */
export const BOVEDA_HASPIN_TTL_MS = 10 * 60 * 1000;

export interface EstadoBoveda {
  /** Epoch ms del desbloqueo. */
  at: number;
  /** Epoch ms de la última actividad detectada. */
  last: number;
}

export function claveEstado(usuarioId: string, negocioId: string): string {
  return `pm.boveda.unlocked.${usuarioId}.${negocioId}`;
}

export function claveHasPin(usuarioId: string, negocioId: string): string {
  return `pm.boveda.hasPin.${usuarioId}.${negocioId}`;
}

const PREFIJO_ESTADO = "pm.boveda.unlocked.";
const PREFIJO_HASPIN = "pm.boveda.hasPin.";

/** Prefijo de TODAS las claves locales de la Bóveda (sesión, PIN y biometría). */
export const PREFIJO_CLAVES_BOVEDA = "pm.boveda.";

/** Almacén mínimo compatible con `sessionStorage`/`localStorage`. */
export interface AlmacenClaves {
  readonly length: number;
  key(indice: number): string | null;
  removeItem(clave: string): void;
}

export function esClaveBoveda(clave: string | null | undefined): boolean {
  return typeof clave === "string" && clave.startsWith(PREFIJO_CLAVES_BOVEDA);
}

/**
 * Claves de estado anteriores a F-01: `unlocked.<usuario>` o
 * `hasPin.<usuario>` sin negocio. Se limpian porque no se pueden asignar a un
 * negocio concreto sin arriesgar herencia cruzada.
 */
export function esClaveEstadoLegada(clave: string | null | undefined): boolean {
  if (typeof clave !== "string") return false;
  const resto = clave.startsWith(PREFIJO_ESTADO)
    ? clave.slice(PREFIJO_ESTADO.length)
    : clave.startsWith(PREFIJO_HASPIN)
      ? clave.slice(PREFIJO_HASPIN.length)
      : null;
  return Boolean(resto && resto.length > 0 && !resto.includes("."));
}

/**
 * Borra las claves de estado viejas (sin negocio) de un almacén. No toca la
 * credencial WebAuthn ni claves de otros módulos.
 */
export function limpiarClavesBovedaLegadas(almacen: AlmacenClaves): number {
  const claves: string[] = [];
  for (let indice = 0; indice < almacen.length; indice += 1) {
    const clave = almacen.key(indice);
    if (clave && esClaveEstadoLegada(clave)) claves.push(clave);
  }
  for (const clave of claves) almacen.removeItem(clave);
  return claves.length;
}

export function limpiarClavesBovedaLegadasEnNavegador(): void {
  if (typeof window === "undefined") return;
  try {
    limpiarClavesBovedaLegadas(window.sessionStorage);
  } catch {
    /* storage bloqueado */
  }
  try {
    limpiarClavesBovedaLegadas(window.localStorage);
  } catch {
    /* storage bloqueado */
  }
}

function limpiarEstadoEnAlmacen(almacen: AlmacenClaves): number {
  const claves: string[] = [];
  for (let indice = 0; indice < almacen.length; indice += 1) {
    const clave = almacen.key(indice);
    if (
      clave &&
      (clave.startsWith(PREFIJO_ESTADO) || clave.startsWith(PREFIJO_HASPIN))
    ) {
      claves.push(clave);
    }
  }
  for (const clave of claves) almacen.removeItem(clave);
  return claves.length;
}

/**
 * Limpia todo estado de desbloqueo/caché de hasPin (de todos los negocios),
 * pero conserva las credenciales WebAuthn. Se usa al cambiar de negocio.
 */
export function limpiarEstadoBoveda(): void {
  if (typeof window === "undefined") return;
  try {
    limpiarEstadoEnAlmacen(window.sessionStorage);
  } catch {
    /* storage bloqueado */
  }
  try {
    limpiarEstadoEnAlmacen(window.localStorage);
  } catch {
    /* storage bloqueado */
  }
}

/**
 * Borra todas las claves `pm.boveda.*` de un almacén y devuelve cuántas quitó.
 * Es puro respecto de React y testeable con un almacén falso.
 */
export function limpiarAlmacenBoveda(almacen: AlmacenClaves): number {
  const claves: string[] = [];
  for (let indice = 0; indice < almacen.length; indice += 1) {
    const clave = almacen.key(indice);
    if (esClaveBoveda(clave) && clave) claves.push(clave);
  }
  for (const clave of claves) almacen.removeItem(clave);
  return claves.length;
}

/**
 * Limpieza de cierre de sesión: borra la sesión desbloqueada, el cache de
 * `hasPin` y la credencial WebAuthn local. No toca la base Dexie ni la sesión
 * de Supabase (eso lo hace `cerrarSesionCompleta`).
 */
export function limpiarSesionBoveda(): void {
  if (typeof window === "undefined") return;
  try {
    limpiarAlmacenBoveda(window.sessionStorage);
  } catch {
    /* storage bloqueado */
  }
  try {
    limpiarAlmacenBoveda(window.localStorage);
  } catch {
    /* storage bloqueado */
  }
}

/** Serializa sin tolerar valores inválidos. */
export function serializarEstado(estado: EstadoBoveda): string {
  return JSON.stringify({ at: estado.at, last: estado.last });
}

/**
 * Reconstruye el estado guardado. Devuelve `null` ante cualquier dato roto:
 * preferimos pedir el PIN de nuevo antes que abrir la bóveda sin control.
 */
export function parsearEstado(crudo: string | null | undefined): EstadoBoveda | null {
  if (!crudo) return null;
  try {
    const datos = JSON.parse(crudo) as Partial<EstadoBoveda> | null;
    const at = Number(datos?.at);
    const last = Number(datos?.last);
    if (!Number.isFinite(at) || !Number.isFinite(last)) return null;
    if (at <= 0 || last <= 0) return null;
    return { at, last };
  } catch {
    return null;
  }
}

/** Milisegundos que le quedan a la sesión (0 = ya venció). */
export function restanteMs(
  estado: EstadoBoveda,
  ahora: number = Date.now(),
): number {
  const porTope = estado.at + BOVEDA_TTL_MS - ahora;
  const porInactividad = estado.last + BOVEDA_IDLE_MS - ahora;
  return Math.max(0, Math.min(porTope, porInactividad));
}

/** ¿Hay que volver a pedir la clave? */
export function estadoVencido(
  estado: EstadoBoveda,
  ahora: number = Date.now(),
): boolean {
  return restanteMs(estado, ahora) <= 0;
}

/** Marca actividad sin mover el tope absoluto. */
export function marcarActividad(
  estado: EstadoBoveda,
  ahora: number = Date.now(),
): EstadoBoveda {
  return { at: estado.at, last: Math.max(estado.last, ahora) };
}

/** Minutos enteros restantes, para mostrar en la UI. */
export function minutosRestantes(
  estado: EstadoBoveda,
  ahora: number = Date.now(),
): number {
  return Math.ceil(restanteMs(estado, ahora) / 60_000);
}

/** Estado inicial al desbloquear: tope absoluto + última actividad = ahora. */
export function estadoAlDesbloquear(ahora: number = Date.now()): EstadoBoveda {
  return { at: ahora, last: ahora };
}

/* -------------------------------------------------------------------------- */
/* Caché de `hasPin`                                                          */
/* -------------------------------------------------------------------------- */

export interface HasPinCache {
  valor: boolean;
  at: number;
}

export function serializarHasPin(cache: HasPinCache): string {
  return JSON.stringify({ v: cache.valor, at: cache.at });
}

/** Devuelve el valor cacheado solo si sigue fresco. */
export function leerHasPinCache(
  crudo: string | null | undefined,
  ahora: number = Date.now(),
): boolean | null {
  if (!crudo) return null;
  try {
    const datos = JSON.parse(crudo) as { v?: unknown; at?: unknown } | null;
    const at = Number(datos?.at);
    if (!Number.isFinite(at) || datos?.v === undefined) return null;
    if (ahora - at > BOVEDA_HASPIN_TTL_MS) return null;
    return datos.v === true;
  } catch {
    return null;
  }
}

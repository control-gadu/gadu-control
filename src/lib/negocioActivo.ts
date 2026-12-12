/**
 * Preferencia local del negocio activo.
 *
 * Es una etiqueta de dispositivo, no una autorización: el negocio preferido
 * siempre se revalida contra las membresías activas que devuelve RLS. Si no
 * existe o dejó de ser válido, se limpia y se usa el negocio más antiguo.
 *
 * No toca IndexedDB, `syncEngine` ni datos de negocio.
 */

const PREFIJO = "pm.negocio.activo.";
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AlmacenPreferencia {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
  removeItem(clave: string): void;
}

/** Clave por usuario; nunca una preferencia global del dispositivo. */
export function claveNegocioActivo(usuarioId: string): string {
  return `${PREFIJO}${String(usuarioId ?? "").trim()}`;
}

function almacenPorDefecto(): AlmacenPreferencia | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Preferencia válida (UUID) o `null`. */
export function leerNegocioActivo(
  usuarioId: string,
  almacen: AlmacenPreferencia | null = almacenPorDefecto(),
): string | null {
  const uid = String(usuarioId ?? "").trim();
  if (!almacen || !uid) return null;
  try {
    const valor = String(almacen.getItem(claveNegocioActivo(uid)) ?? "").trim();
    return UUID.test(valor) ? valor.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Guarda una preferencia sólo si es un UUID y hay usuario. */
export function guardarNegocioActivo(
  usuarioId: string,
  negocioId: string,
  almacen: AlmacenPreferencia | null = almacenPorDefecto(),
): boolean {
  const uid = String(usuarioId ?? "").trim();
  const negocio = String(negocioId ?? "").trim();
  if (!almacen || !uid || !UUID.test(negocio)) return false;
  try {
    almacen.setItem(claveNegocioActivo(uid), negocio.toLowerCase());
    return true;
  } catch {
    return false;
  }
}

/** Borra la preferencia del usuario. */
export function limpiarNegocioActivo(
  usuarioId: string,
  almacen: AlmacenPreferencia | null = almacenPorDefecto(),
): void {
  const uid = String(usuarioId ?? "").trim();
  if (!almacen || !uid) return;
  try {
    almacen.removeItem(claveNegocioActivo(uid));
  } catch {
    /* almacenamiento bloqueado */
  }
}

/**
 * Elige la membresía preferida si está en la lista; si no, la primera
 * (la más antigua, porque la consulta viene ordenada por `creado_en`).
 */
export function elegirMembresiaActiva<T extends { negocio_id: string }>(
  membresias: readonly T[],
  preferido: string | null,
): T | null {
  if (membresias.length === 0) return null;
  const objetivo = String(preferido ?? "").trim().toLowerCase();
  if (objetivo) {
    const encontrada = membresias.find(
      (fila) => String(fila.negocio_id ?? "").trim().toLowerCase() === objetivo,
    );
    if (encontrada) return encontrada;
  }
  return membresias[0] ?? null;
}

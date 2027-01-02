import { almacenDispositivo, type Almacen } from "./almacenDispositivo.ts";

/**
 * Memoria de la variante de `select` que funciona en `miembros_negocio`.
 *
 * `consultarAccesoNube` tiene una cadena de campos por si la base todavía no
 * tiene todas las columnas. Sin memoria, cada arranque podía hacer de 1 a 10
 * consultas hasta encontrar la buena. Acá se recuerda la última variante
 * exitosa para intentarla primero.
 *
 * Es puro: el almacenamiento se inyecta en los tests.
 */

export const VARIANTES_ACCESO = [
  "con_precio_costo",
  "completo",
  "sin_prueba_pro",
  "sin_plan_codigo",
  "sin_plan_pro",
  "sin_confirmacion",
  "sin_moneda",
  "sin_modo",
  "sin_tema",
  "sin_logo_fase5",
  "sin_logo",
  "minimo",
] as const;

export type VarianteAcceso = (typeof VARIANTES_ACCESO)[number];

const CLAVE = "pm.acceso.variante.v1";

/**
 * La memoria vence a las 24 h: si el esquema se migró, la app vuelve a probar
 * la variante completa sola, sin quedar atrapada en una mínima para siempre.
 */
export const TTL_VARIANTE_MS = 24 * 60 * 60 * 1000;

function esVariante(valor: string | null): valor is VarianteAcceso {
  return Boolean(valor) && (VARIANTES_ACCESO as readonly string[]).includes(valor!);
}

/** Última variante que respondió bien (si no venció), o `null`. */
export function leerVarianteAcceso(
  almacen: Almacen | null = almacenDispositivo(),
  ahora: number = Date.now(),
  ttlMs: number = TTL_VARIANTE_MS,
): VarianteAcceso | null {
  if (!almacen) return null;
  try {
    const crudo = almacen.getItem(CLAVE);
    if (!crudo) return null;

    let variante: string | null = crudo;
    let cuando = 0;

    // Formato nuevo: {v, ts}. Formato viejo: el id pelado (sin vencimiento).
    try {
      const datos = JSON.parse(crudo) as { v?: unknown; ts?: unknown };
      if (datos && typeof datos.v === "string") {
        variante = datos.v;
        cuando = Number(datos.ts) || 0;
      }
    } catch {
      /* formato plano */
    }

    if (!esVariante(variante)) return null;
    if (cuando > 0 && ahora - cuando > ttlMs) return null;
    return variante;
  } catch {
    return null;
  }
}

/** Recuerda la variante exitosa con su marca de tiempo. */
export function guardarVarianteAcceso(
  variante: VarianteAcceso,
  almacen: Almacen | null = almacenDispositivo(),
  ahora: number = Date.now(),
): void {
  if (!almacen) return;
  try {
    almacen.setItem(CLAVE, JSON.stringify({ v: variante, ts: ahora }));
  } catch {
    /* almacenamiento bloqueado: se vuelve a probar desde el principio */
  }
}

/** Olvida la memoria (cambio de entorno, logout o tests). */
export function olvidarVarianteAcceso(
  almacen: Almacen | null = almacenDispositivo(),
): void {
  if (!almacen) return;
  try {
    almacen.removeItem(CLAVE);
  } catch {
    /* sin almacenamiento */
  }
}

/**
 * Reordena para intentar primero la variante recordada, conservando el orden
 * original para el resto. Si la recordada ya no existe, devuelve el orden tal
 * cual.
 */
export function ordenarVariantes<T extends { id: VarianteAcceso }>(
  variantes: readonly T[],
  cacheada: VarianteAcceso | null,
): T[] {
  if (!cacheada) return [...variantes];
  const preferida = variantes.find((variante) => variante.id === cacheada);
  if (!preferida) return [...variantes];
  return [preferida, ...variantes.filter((variante) => variante.id !== cacheada)];
}

/**
 * Subida concurrente acotada de fotos (Tramo T3).
 *
 * Módulo puro: no importa React, Dexie ni Supabase. Recibe las entradas y una
 * función `subir` con el mismo contrato que `subirImagenProductoProcesada`
 * (`{ ok, url?, local?, error? }`).
 *
 * - Nunca hay más de `CONCURRENCIA_SUBIDA_FOTOS` (3) subidas en vuelo.
 * - Los resultados salen en el MISMO orden que las entradas, aunque las
 *   subidas terminen desordenadas (orden estable para la galería).
 * - Un fallo es por foto: un resultado `ok: false` o una excepción no aborta
 *   las demás.
 * - Fallback seguro en serie: si la concurrencia pedida no es válida, o si la
 *   etapa en paralelo falla por una condición de concurrencia (no por una foto
 *   puntual), lo pendiente se completa de a una. Pasar `concurrencia: 1`
 *   también sirve para reintentar en serie.
 */

export const CONCURRENCIA_SUBIDA_FOTOS = 3;

export interface ResultadoSubidaFoto {
  ok: boolean;
  url?: string;
  /** `true` si quedó guardada como data URL en modo local (sin Supabase). */
  local?: boolean;
  error?: string;
}

export type SubirFoto<T> = (
  foto: T,
  indice: number,
) => Promise<ResultadoSubidaFoto>;

export interface OpcionesSubidaFotos {
  /**
   * Tope de subidas en vuelo. Default `CONCURRENCIA_SUBIDA_FOTOS`.
   * Un valor inválido (NaN, 0, negativo) o ≤ 1 cae a ejecución en serie.
   */
  concurrencia?: number;
}

function mensajeDeFallo(fallo: unknown): string {
  if (fallo instanceof Error && fallo.message.trim()) {
    return fallo.message.trim();
  }
  if (typeof fallo === "string" && fallo.trim()) return fallo.trim();
  return "No pudimos subir la foto.";
}

function normalizarConcurrencia(valor: number | undefined): number {
  if (valor === undefined) return CONCURRENCIA_SUBIDA_FOTOS;
  if (!Number.isFinite(valor) || valor < 1) return 1;
  return Math.min(CONCURRENCIA_SUBIDA_FOTOS, Math.floor(valor));
}

async function subirUna<T>(
  fotos: readonly T[],
  subir: SubirFoto<T>,
  indice: number,
  resultados: Array<ResultadoSubidaFoto | undefined>,
): Promise<void> {
  if (resultados[indice]) return;
  try {
    resultados[indice] = await subir(fotos[indice], indice);
  } catch (fallo) {
    resultados[indice] = { ok: false, error: mensajeDeFallo(fallo) };
  }
}

async function completarEnSerie<T>(
  fotos: readonly T[],
  subir: SubirFoto<T>,
  resultados: Array<ResultadoSubidaFoto | undefined>,
): Promise<void> {
  for (let indice = 0; indice < fotos.length; indice += 1) {
    if (resultados[indice]) continue;
    await subirUna(fotos, subir, indice, resultados);
  }
}

/**
 * Sube `fotos` con hasta `opciones.concurrencia` (máximo 3) en paralelo.
 * Devuelve un resultado por foto en el orden original de `fotos`.
 */
export async function subirFotosEnParalelo<T>(
  fotos: readonly T[],
  subir: SubirFoto<T>,
  opciones: OpcionesSubidaFotos = {},
): Promise<ResultadoSubidaFoto[]> {
  const total = fotos.length;
  if (total === 0) return [];

  const concurrencia = normalizarConcurrencia(opciones.concurrencia);
  const resultados: Array<ResultadoSubidaFoto | undefined> = new Array(total);

  if (concurrencia <= 1) {
    await completarEnSerie(fotos, subir, resultados);
    return resultados as ResultadoSubidaFoto[];
  }

  let siguiente = 0;
  const trabajador = async (): Promise<void> => {
    while (siguiente < total) {
      const indice = siguiente;
      siguiente += 1;
      await subirUna(fotos, subir, indice, resultados);
    }
  };

  try {
    const trabajadores = Math.min(concurrencia, total);
    await Promise.all(
      Array.from({ length: trabajadores }, () => trabajador()),
    );
  } catch {
    // Falla de una condición de concurrencia (no de una foto puntual): las
    // que ya se resolvieron se conservan y lo pendiente se completa en serie.
  }

  // Red de seguridad: cualquier resultado que haya quedado sin resolver se
  // termina en serie antes de devolver.
  await completarEnSerie(fotos, subir, resultados);
  return resultados as ResultadoSubidaFoto[];
}

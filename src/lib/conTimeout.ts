/**
 * Límite de tiempo para consultas al backend.
 *
 * No cancela la petición (Supabase sigue su curso), pero evita que una pantalla
 * quede en esqueleto para siempre cuando la red está lenta o caída. Se usa para
 * lecturas del panel (equipo, comisiones, invitaciones), no para escrituras.
 */
export async function conTimeout<T>(
  promesa: PromiseLike<T>,
  ms = 7_000,
  mensaje = "La consulta tardó demasiado. Revisá la conexión y probá de nuevo.",
): Promise<T> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promesa),
      new Promise<never>((_, rechazar) => {
        temporizador = setTimeout(() => rechazar(new Error(mensaje)), ms);
      }),
    ]);
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }
}

/**
 * Igual que `conTimeout`, pero además le entrega un `AbortSignal` a la
 * consulta para que el fetch se cancele al vencer el plazo.
 *
 * Se usa en las lecturas del acceso (Supabase/PostgREST) donde una petición
 * colgada en red móvil dejaba la app en esqueleto. El plazo corre una sola vez
 * para toda la operación que se le pase.
 */
export async function conTimeoutYAborto<T>(
  consulta: (signal: AbortSignal) => PromiseLike<T>,
  ms = 7_000,
  mensaje = "La consulta tardó demasiado. Revisá la conexión y probá de nuevo.",
): Promise<T> {
  const controlador = new AbortController();
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(consulta(controlador.signal)),
      new Promise<never>((_, rechazar) => {
        temporizador = setTimeout(() => {
          controlador.abort();
          rechazar(new Error(mensaje));
        }, ms);
      }),
    ]);
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }
}

/**
 * Orquestación pura del cambio de negocio activo.
 *
 * No importa Dexie, React ni Supabase. El llamador inyecta:
 * - la validación de membresías;
 * - el guardado/restauración de la preferencia;
 * - la purga local (que ya bloquea si hay cola pendiente);
 * - la recarga de la app.
 */

export type MotivoCambioNegocio =
  | "no-miembro"
  | "mismo"
  | "sin-red"
  | "otras-pestanas"
  | "pendientes"
  | "storage"
  | "error";

export interface ResultadoCambioNegocio {
  ok: boolean;
  motivo?: MotivoCambioNegocio;
  pendientes?: number;
  error?: string;
}

export interface NegocioCambio {
  negocioId: string;
}

export interface PurgaLocalResultado {
  ok: boolean;
  motivo?: "pendientes" | "invitado" | "storage" | "sin-red" | "error";
  pendientes?: number;
  error?: string;
}

export interface CambioNegocioDeps {
  usuarioId: string;
  nuevoNegocioId: string;
  negocioActivo: string | null;
  negocios: readonly NegocioCambio[];
  guardarPreferencia: (negocioId: string) => boolean;
  limpiarPreferencia: () => void;
  prepararPurga: () => Promise<PurgaLocalResultado>;
  recargar: () => void;
  /**
   * Estado de red para el cambio. Si se omite, se consulta `navigator.onLine`
   * en el momento (el cambio nunca debe purgar la base local sin conexión).
   */
  online?: boolean;
  /** Si otra pestaña del mismo usuario sigue viva, no se toca IndexedDB. */
  otrasPestanas?: boolean;
  /** Web Lock / lock equivalente para serializar rechequeo + purga. */
  conBloqueo?: <T>(tarea: () => Promise<T>) => Promise<T>;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hayRed(online: boolean | undefined): boolean {
  if (typeof online === "boolean") return online;
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

/**
 * Orden seguro:
 * 1. Validar destino y que no sea el activo.
 * 2. Exigir conexión: sin red no se guarda preferencia ni se purga la DB.
 * 3. Guardar la preferencia; si falla, no se toca nada.
 * 4. Pedir la purga (que verifica cola pendiente antes de borrar).
 * 5. Si la purga falla, restaurar la preferencia anterior.
 * 6. Si todo salió bien, recargar.
 */
export async function cambiarNegocioSeguro(
  deps: CambioNegocioDeps,
): Promise<ResultadoCambioNegocio> {
  const usuario = String(deps.usuarioId ?? "").trim();
  const nuevo = String(deps.nuevoNegocioId ?? "").trim().toLowerCase();
  if (!usuario || !UUID.test(nuevo)) {
    return { ok: false, motivo: "no-miembro", error: "Elegí un negocio válido." };
  }

  const destino = deps.negocios.find(
    (negocio) => String(negocio.negocioId ?? "").trim().toLowerCase() === nuevo,
  );
  if (!destino) {
    return {
      ok: false,
      motivo: "no-miembro",
      error: "Ese negocio no está entre tus membresías activas.",
    };
  }

  const activo = String(deps.negocioActivo ?? "").trim().toLowerCase();
  if (activo && activo === nuevo) {
    return { ok: false, motivo: "mismo", error: "Ese ya es tu negocio activo." };
  }

  if (deps.otrasPestanas) {
    return {
      ok: false,
      motivo: "otras-pestanas",
      error:
        "Hay otra pestaña abierta con este negocio. Cerrala antes de cambiar.",
    };
  }

  if (!hayRed(deps.online)) {
    return {
      ok: false,
      motivo: "sin-red",
      error:
        "Sin conexión: para cambiar de negocio necesitás internet para descargar los datos del negocio nuevo.",
    };
  }

  const anterior = deps.negocioActivo;
  if (!deps.guardarPreferencia(destino.negocioId)) {
    return {
      ok: false,
      motivo: "storage",
      error: "No pudimos guardar la preferencia en este dispositivo.",
    };
  }

  let purga: PurgaLocalResultado;
  try {
    const tarea = async (): Promise<PurgaLocalResultado> => {
      // Rechequeo dentro del lock, justo antes de purgar: la red pudo caerse
      // mientras se guardaba la preferencia. Nunca borramos la DB sin red.
      if (!hayRed(deps.online)) {
        return {
          ok: false,
          motivo: "sin-red",
          error:
            "Sin conexión: no se borró la copia local. Probá de nuevo cuando vuelva internet.",
        };
      }
      return deps.prepararPurga();
    };
    purga = deps.conBloqueo
      ? await deps.conBloqueo(tarea)
      : await tarea();
  } catch (fallo) {
    purga = {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }

  if (!purga.ok) {
    if (anterior) deps.guardarPreferencia(anterior);
    else deps.limpiarPreferencia();

    return {
      ok: false,
      motivo:
        purga.motivo === "pendientes"
          ? "pendientes"
          : purga.motivo === "sin-red"
            ? "sin-red"
            : "error",
      pendientes: purga.pendientes,
      error: purga.error,
    };
  }

  deps.recargar();
  return { ok: true };
}

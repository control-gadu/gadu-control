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
  motivo?: "pendientes" | "invitado" | "storage" | "error";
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
  /** Si otra pestaña del mismo usuario sigue viva, no se toca IndexedDB. */
  otrasPestanas?: boolean;
  /** Web Lock / lock equivalente para serializar rechequeo + purga. */
  conBloqueo?: <T>(tarea: () => Promise<T>) => Promise<T>;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Orden seguro:
 * 1. Validar destino y que no sea el activo.
 * 2. Guardar la preferencia; si falla, no se toca nada.
 * 3. Pedir la purga (que verifica cola pendiente antes de borrar).
 * 4. Si la purga falla, restaurar la preferencia anterior.
 * 5. Si todo salió bien, recargar.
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
    const tarea = deps.prepararPurga;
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
      motivo: purga.motivo === "pendientes" ? "pendientes" : "error",
      pendientes: purga.pendientes,
      error: purga.error,
    };
  }

  deps.recargar();
  return { ok: true };
}

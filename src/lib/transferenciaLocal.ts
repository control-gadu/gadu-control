/**
 * G5: limpieza local del vendedor cuando pierde la titularidad.
 *
 * No toca syncEngine, Dexie directo ni React. El llamador inyecta la purga
 * (que ya bloquea por cola pendiente), la preferencia y la recarga.
 */

import {
  cambiarNegocioSeguro,
  type NegocioCambio,
  type PurgaLocalResultado,
} from "./cambioNegocio.ts";

export type MotivoLimpiezaTransferencia =
  | "ok"
  | "otras-pestanas"
  | "pendientes"
  | "storage"
  | "error";

export interface ResultadoLimpiezaTransferencia {
  ok: boolean;
  motivo?: MotivoLimpiezaTransferencia;
  pendientes?: number;
  error?: string;
}

export interface LimpiezaTransferenciaDeps {
  usuarioId: string;
  negocioTransferido: string;
  negociosRestantes: readonly NegocioCambio[];
  otrasPestanas?: boolean;
  prepararPurga: () => Promise<PurgaLocalResultado>;
  guardarPreferencia: (negocioId: string) => boolean;
  limpiarPreferencia: () => void;
  recargar: () => void;
  conBloqueo?: <T>(tarea: () => Promise<T>) => Promise<T>;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ¿El negocio activo ya no está entre las membresías activas? */
export function negocioPerdido(
  negocioActivo: string | null | undefined,
  negocios: readonly NegocioCambio[],
  listaConfirmada: boolean,
): boolean {
  const activo = String(negocioActivo ?? "").trim().toLowerCase();
  if (!activo || !listaConfirmada) return false;
  return !negocios.some(
    (negocio) => String(negocio.negocioId ?? "").trim().toLowerCase() === activo,
  );
}

function resultadoError(
  motivo: MotivoLimpiezaTransferencia,
  error?: string,
  pendientes?: number,
): ResultadoLimpiezaTransferencia {
  return { ok: false, motivo, error, pendientes };
}

/**
 * Limpia la sesión local del vendedor:
 * - si quedan otros negocios, cambia a uno con la purga normal;
 * - si no queda ninguno, purga, limpia la preferencia y recarga.
 *
 * Nunca purga si hay cola pendiente u otra pestaña viva.
 */
export async function limpiarNegocioTransferido(
  deps: LimpiezaTransferenciaDeps,
): Promise<ResultadoLimpiezaTransferencia> {
  const usuario = String(deps.usuarioId ?? "").trim();
  const transferido = String(deps.negocioTransferido ?? "").trim().toLowerCase();
  if (!usuario || !UUID.test(transferido)) {
    return resultadoError("error", "Negocio transferido inválido.");
  }

  if (deps.otrasPestanas) {
    return resultadoError(
      "otras-pestanas",
      "Hay otra pestaña abierta. Cerrá las demás pestañas para limpiar la sesión local.",
    );
  }

  const restantes = deps.negociosRestantes.filter(
    (negocio) => UUID.test(String(negocio.negocioId ?? "").trim().toLowerCase()),
  );

  if (restantes.length > 0) {
    const cambio = await cambiarNegocioSeguro({
      usuarioId: usuario,
      nuevoNegocioId: String(restantes[0].negocioId),
      negocioActivo: transferido,
      negocios: restantes,
      guardarPreferencia: deps.guardarPreferencia,
      limpiarPreferencia: deps.limpiarPreferencia,
      prepararPurga: deps.prepararPurga,
      recargar: deps.recargar,
      otrasPestanas: false,
      conBloqueo: deps.conBloqueo,
    });

    if (cambio.ok) return { ok: true, motivo: "ok" };
    return resultadoError(
      cambio.motivo === "pendientes"
        ? "pendientes"
        : cambio.motivo === "storage"
          ? "storage"
          : "error",
      cambio.error,
      cambio.pendientes,
    );
  }

  let purga: PurgaLocalResultado;
  try {
    purga = deps.conBloqueo
      ? await deps.conBloqueo(deps.prepararPurga)
      : await deps.prepararPurga();
  } catch (fallo) {
    return resultadoError(
      "error",
      fallo instanceof Error ? fallo.message : "Error inesperado.",
    );
  }

  if (!purga.ok) {
    return resultadoError(
      purga.motivo === "pendientes"
        ? "pendientes"
        : purga.motivo === "storage"
          ? "storage"
          : "error",
      purga.error,
      purga.pendientes,
    );
  }

  deps.limpiarPreferencia();
  deps.recargar();
  return { ok: true, motivo: "ok" };
}

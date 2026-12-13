"use client";

import { db } from "@/db/dexie";
import {
  getActiveUserId,
  getDbNameForUser,
  GUEST_USER_ID,
} from "@/lib/session";
import { contarPendientesDeCola } from "./limpiezaLocalGuard";

/**
 * Borrado explícito de la base local de la cuenta actual (M2).
 *
 * No se ejecuta en el logout normal: sólo desde la acción destructiva de
 * `/cuenta`. Nunca borra si hay cambios sin sincronizar.
 */

export interface ResultadoBorradoLocal {
  ok: boolean;
  motivo?: "pendientes" | "invitado" | "storage" | "error";
  pendientes?: number;
  error?: string;
}

export async function prepararBorradoLocal(
  usuarioId: string = getActiveUserId(),
): Promise<ResultadoBorradoLocal> {
  if (!usuarioId || usuarioId === GUEST_USER_ID) {
    return {
      ok: false,
      motivo: "invitado",
      error: "El modo invitado no se borra desde esta acción.",
    };
  }

  try {
    const cola = await db.sync_queue.toArray();
    const pendientes = contarPendientesDeCola(cola);
    if (pendientes > 0) {
      return { ok: false, motivo: "pendientes", pendientes };
    }

    // Rechequeo final inmediatamente antes de cerrar: otra operación pudo
    // encolarse mientras se verificaba la primera vez.
    const colaFinal = await db.sync_queue.toArray();
    const pendientesFinal = contarPendientesDeCola(colaFinal);
    if (pendientesFinal > 0) {
      return { ok: false, motivo: "pendientes", pendientes: pendientesFinal };
    }

    const nombreEsperado = getDbNameForUser(usuarioId);
    if (db.name !== nombreEsperado) {
      return {
        ok: false,
        motivo: "error",
        error: "La base local abierta no coincide con la cuenta activa.",
      };
    }

    db.close();
    await db.delete();
    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

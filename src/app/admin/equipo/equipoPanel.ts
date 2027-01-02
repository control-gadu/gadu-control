/**
 * Decisiones puras del panel "Mi equipo" (`/admin/equipo`).
 *
 * Sin React, Supabase ni Dexie a propósito: la página solo dibuja y estas
 * funciones se testean en `node --test`. Los textos de los motivos viven en
 * `src/lib/negocio.ts`; acá solo se decide qué acción mostrar y qué tono usar.
 */

export type RolPanel = "admin" | "empleado" | "revendedor" | "gestor_catalogo";

/** Forma mínima de un miembro para las decisiones del panel. */
export interface MiembroPanel {
  usuarioId: string;
  email: string | null;
  nombre: string | null;
  rol: RolPanel;
  activo: boolean;
  creadoEn: string | null;
  esDueno: boolean;
}

/** Acción disponible sobre una fila de la lista. */
export type AccionMiembro = "ninguna" | "desactivar" | "reactivar";

/**
 * Etiqueta de la fila. Sólo el `dueno_id` real es "Dueña"; un admin invitado
 * es "Co-admin", aunque tenga el mismo rol técnico `admin`.
 *
 * `genero` es opcional: sin argumento devuelve la forma femenina histórica
 * (los tests y llamadas viejas siguen igual). Con `"m"` usa "Dueño"/"Empleado"/
 * "Revendedor" y con `"n"` cae a "Titular"/"Integrante"/"Vendedor(a)".
 */
export function etiquetaMiembro(
  miembro: Pick<MiembroPanel, "rol" | "esDueno">,
  genero: "f" | "m" | "n" = "f",
): string {
  if (miembro.esDueno) {
    return genero === "m" ? "Dueño" : genero === "n" ? "Titular" : "Dueña";
  }
  if (miembro.rol === "admin") return "Co-admin";
  if (miembro.rol === "empleado") {
    return genero === "m" ? "Empleado" : genero === "n" ? "Integrante" : "Empleada";
  }
  if (miembro.rol === "revendedor") {
    return genero === "m"
      ? "Revendedor"
      : genero === "n"
        ? "Vendedor(a)"
        : "Revendedora";
  }
  if (miembro.rol === "gestor_catalogo") return "Gestor de catálogo";
  return "Sin rol";
}

/** Tono del aviso inline (éxito, advertencia ámbar o error rojo). */
export type TonoMensajeEquipo = "success" | "aviso" | "error";

/**
 * La dueña nunca se toca desde el panel; el resto se desactiva si está activa,
 * o se reactiva si está dada de baja.
 */
export function accionMiembro(miembro: {
  esDueno: boolean;
  activo: boolean;
}): AccionMiembro {
  if (miembro.esDueno) return "ninguna";
  return miembro.activo ? "desactivar" : "reactivar";
}

export interface ResumenEquipo {
  /** Total de filas (incluida la dueña). */
  total: number;
  activos: number;
  inactivos: number;
  /** Personas además de la dueña (a quienes se puede gestionar). */
  invitados: number;
}

/** Cuenta miembros activos/inactivos e invitados (sin contar a la dueña). */
export function resumenEquipo(
  miembros: readonly { esDueno: boolean; activo: boolean }[],
): ResumenEquipo {
  let activos = 0;
  let duenos = 0;

  for (const miembro of miembros) {
    if (miembro.activo) activos += 1;
    if (miembro.esDueno) duenos += 1;
  }

  return {
    total: miembros.length,
    activos,
    inactivos: miembros.length - activos,
    invitados: Math.max(0, miembros.length - duenos),
  };
}

/**
 * Orden de la libreta: la dueña primero y después el resto en el orden en que
 * llegó de la RPC (no reordenamos por nombre para no mover filas al gestionar).
 * No muta la lista original.
 */
export function ordenarMiembros<T extends { esDueno: boolean }>(
  miembros: readonly T[],
): T[] {
  return [
    ...miembros.filter((miembro) => miembro.esDueno),
    ...miembros.filter((miembro) => !miembro.esDueno),
  ];
}

/**
 * Tono del aviso de una invitación.
 *
 * - `ok` → verde tinta.
 * - `no_existe` (falta el primer ingreso con Google) y `sin_sql` son avisos
 *   accionables, no errores: ámbar.
 * - El resto es rojo.
 */
export function tonoMensajeInvitacion(
  ok: boolean,
  motivo: string | null | undefined,
): TonoMensajeEquipo {
  if (ok) return "success";
  if (motivo === "no_existe" || motivo === "sin_sql") return "aviso";
  return "error";
}

/**
 * Tono del aviso de activar/desactivar un miembro.
 *
 * `es_yo`, `es_dueno`, `no_miembro` y `sin_sql` explican por qué no se pudo:
 * son advertencias ámbar; `error` genuino es rojo.
 */
export function tonoMensajeAccion(
  ok: boolean,
  motivo: string | null | undefined,
): TonoMensajeEquipo {
  if (ok) return "success";
  if (
    motivo === "sin_sql" ||
    motivo === "es_yo" ||
    motivo === "es_dueno" ||
    motivo === "no_miembro" ||
    motivo === "no_dueno"
  ) {
    return "aviso";
  }
  return "error";
}

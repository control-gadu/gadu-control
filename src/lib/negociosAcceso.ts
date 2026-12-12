import { normalizarRolNegocio } from "./accesoActual.ts";
import type { RolNegocio } from "../types/models.ts";

/** Resumen no destructivo de un negocio al que la cuenta tiene acceso. */
export interface NegocioAccesoResumen {
  negocioId: string;
  nombre: string;
  slug: string | null;
  rol: RolNegocio;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function objeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return valor.length > 0 ? objeto(valor[0]) : null;
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

/**
 * Normaliza las filas de `miembros_negocio` para la lista informativa.
 *
 * - Sólo acepta filas del usuario autenticado (defensa extra además de RLS).
 * - Sólo membresías activas.
 * - Deduplica por negocio (la tabla ya tiene unique, pero el parser no confía).
 * - Nunca devuelve email, teléfono ni datos de otro usuario.
 */
export function normalizarNegociosAcceso(
  valor: unknown,
  usuarioId: string,
): NegocioAccesoResumen[] {
  if (!Array.isArray(valor)) return [];
  const objetivo = String(usuarioId ?? "").trim().toLowerCase();
  if (!objetivo) return [];

  const salida: NegocioAccesoResumen[] = [];
  const vistos = new Set<string>();

  for (const filaCruda of valor) {
    const fila = objeto(filaCruda);
    if (!fila) continue;

    const usuario = texto(fila.usuario_id)?.toLowerCase() ?? null;
    if (usuario !== objetivo) continue;
    if (fila.activo === false) continue;

    const negocioId = texto(fila.negocio_id);
    if (!negocioId || !UUID.test(negocioId) || vistos.has(negocioId)) continue;

    const rol = normalizarRolNegocio(fila.rol);
    if (!rol) continue;

    const negocio = objeto(fila.negocios);
    const nombre = texto(negocio?.nombre_negocio) ?? "Negocio";
    const slug = texto(negocio?.slug);

    vistos.add(negocioId);
    salida.push({ negocioId, nombre, slug, rol });
  }

  return salida;
}

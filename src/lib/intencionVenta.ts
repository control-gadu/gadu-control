import { normalizarRolNegocio } from "./accesoActual.ts";
import type { NegocioAccesoResumen } from "./negociosAcceso.ts";

/**
 * Decisión pura del banner de intención de venta (`?vender=1`).
 *
 * La ficha pública no monta el `AccesoProvider`, así que este módulo separa
 * la decisión de la consulta a Supabase para poder probarla sin React:
 *
 * - Si el negocio del link es el activo y el rol puede operar, se muestra el
 *   banner de vendedor (abrir Nueva venta).
 * - Si el negocio del link es otra membresía activa de la misma cuenta, se
 *   ofrece cambiar de negocio en vez de esconder la intención.
 * - Si no hay membresía/rol operativo, no se muestra nada.
 */
export interface AccesoIntencionVenta {
  negocioId?: string | null;
  slug?: string | null;
  rol?: string | null;
}

export type DecisionIntencionVenta =
  | { estado: "vendedor"; destino: null }
  | { estado: "cambiar"; destino: NegocioAccesoResumen }
  | { estado: "otro"; destino: null };

/** Roles que pueden operar el catálogo y cargar ventas. */
export function rolPermiteVenta(rol: string | null | undefined): boolean {
  return normalizarRolNegocio(rol) !== null;
}

function normalizarId(valor: string | null | undefined): string {
  return String(valor ?? "").trim().toLowerCase();
}

export function negocioCoincide(
  acceso: AccesoIntencionVenta,
  negocioId: string,
  negocioSlug: string,
): boolean {
  const id = normalizarId(negocioId);
  const slug = normalizarId(negocioSlug);
  return Boolean(
    (id && normalizarId(acceso.negocioId) === id) ||
      (slug && normalizarId(acceso.slug) === slug),
  );
}

/** Busca la membresía del negocio del link; primero por id y luego por slug. */
export function buscarNegocioDeLink(
  negocios: readonly NegocioAccesoResumen[],
  negocioId: string,
  negocioSlug: string,
): NegocioAccesoResumen | null {
  const id = normalizarId(negocioId);
  const slug = normalizarId(negocioSlug);
  if (id) {
    const porId = negocios.find(
      (negocio) => normalizarId(negocio.negocioId) === id,
    );
    if (porId) return porId;
  }
  if (!slug) return null;
  return (
    negocios.find((negocio) => normalizarId(negocio.slug) === slug) ?? null
  );
}

export function decidirIntencionVenta({
  activo,
  negocios,
  negocioId,
  negocioSlug,
}: {
  activo: AccesoIntencionVenta;
  negocios: readonly NegocioAccesoResumen[];
  negocioId: string;
  negocioSlug: string;
}): DecisionIntencionVenta {
  if (negocioCoincide(activo, negocioId, negocioSlug)) {
    return rolPermiteVenta(activo.rol)
      ? { estado: "vendedor", destino: null }
      : { estado: "otro", destino: null };
  }

  const destino = buscarNegocioDeLink(negocios, negocioId, negocioSlug);
  if (!destino || !rolPermiteVenta(destino.rol)) {
    return { estado: "otro", destino: null };
  }

  return { estado: "cambiar", destino };
}

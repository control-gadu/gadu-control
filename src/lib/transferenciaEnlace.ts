import type { OfertaTransferencia } from "./transferenciaOferta.ts";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Enlace estable para que el comprador abra una oferta concreta. */
export function urlAceptacionTransferencia(
  ofertaId: string,
  origen?: string | null,
): string {
  const id = String(ofertaId ?? "").trim().toLowerCase();
  if (!UUID.test(id)) return "/perfil/transferencia/aceptar";
  const base = String(origen ?? "").trim().replace(/\/+$/, "");
  return `${base}/perfil/transferencia/aceptar?oferta=${encodeURIComponent(id)}`;
}

/** Lee `?oferta=<uuid>` sin depender de Next. */
export function idOfertaDesdeBusqueda(busqueda: string): string | null {
  const params = new URLSearchParams(busqueda.startsWith("?") ? busqueda : `?${busqueda}`);
  const id = String(params.get("oferta") ?? "").trim().toLowerCase();
  return UUID.test(id) ? id : null;
}

export function buscarOfertaPorId(
  ofertas: readonly OfertaTransferencia[],
  ofertaId: string | null,
): OfertaTransferencia | null {
  const id = String(ofertaId ?? "").trim().toLowerCase();
  if (!id) return null;
  return (
    ofertas.find((oferta) => oferta.id.trim().toLowerCase() === id) ?? null
  );
}

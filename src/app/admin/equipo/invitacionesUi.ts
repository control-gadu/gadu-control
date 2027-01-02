// Import relativo con extensión `.ts`: este módulo se testea con node --test
// (no resuelve el alias `@/`).
import { linkInvitacion, normalizarToken } from "../../../lib/invitaciones.ts";

/**
 * Decisiones puras de la UI de invitaciones por link (Fase 6).
 *
 * Sin React, Supabase ni DOM: resuelve el link que se comparte y decide si
 * corresponde abrir el modal de "Invitación creada". Así el panel solo dibuja.
 */

export type RolInvitacion = "empleado" | "revendedor" | "gestor_catalogo";

/** Campos que importan de `ResultadoAccionEquipo` (sin acoplarse al módulo nube). */
export interface ResultadoInvitacionUi {
  ok: boolean;
  motivo?: string;
  pendiente?: boolean;
  token?: string | null;
  linkInvitacion?: string | null;
  email?: string | null;
  rol?: string | null;
  nombreNegocio?: string | null;
}

export interface DatosInvitacionCreada {
  email: string;
  rol: RolInvitacion;
  /** Link absoluto (o relativo si el origen no es http(s)). */
  link: string;
  nombreNegocio: string | null;
}

function rolValido(valor: string | null | undefined): RolInvitacion | null {
  return valor === "empleado" ||
    valor === "revendedor" ||
    valor === "gestor_catalogo"
    ? valor
    : null;
}

/**
 * Resuelve el link de una invitación creada.
 *
 * Preferimos armarlo con el origen actual (`window.location.origin`) para que en
 * desarrollo apunte a localhost. Si el token no es válido, caemos al link que
 * devolvió el servidor. Sin ninguno de los dos, no hay nada para compartir.
 */
export function resolverLinkInvitacion(
  token: string | null | undefined,
  origen: string | null | undefined,
  linkDelServidor: string | null | undefined,
): string {
  const tokenNormalizado = normalizarToken(token);
  const desdeToken = tokenNormalizado
    ? linkInvitacion(tokenNormalizado, origen)
    : "";
  if (desdeToken) return desdeToken;
  return (linkDelServidor ?? "").trim();
}

/**
 * Datos del modal "Invitación creada".
 *
 * Devuelve `null` cuando la invitación no quedó pendiente (correo existente) o
 * cuando no hay link compartible: en esos casos se mantiene el aviso/toast de
 * siempre, sin abrir modal.
 */
export function datosInvitacionCreada(entrada: {
  resultado: ResultadoInvitacionUi;
  /** Correo y rol que se enviaron en el formulario (fallback). */
  correoPedido: string;
  rolPedido: RolInvitacion;
  origen: string | null | undefined;
}): DatosInvitacionCreada | null {
  const { resultado, correoPedido, rolPedido, origen } = entrada;

  if (!resultado.ok || !resultado.pendiente) return null;

  const link = resolverLinkInvitacion(
    resultado.token,
    origen,
    resultado.linkInvitacion,
  );
  if (!link) return null;

  const email = (resultado.email ?? "").trim() || (correoPedido ?? "").trim();
  const rol =
    rolValido(resultado.rol) ?? rolValido(resultado.rol?.toLowerCase() ?? null) ?? rolPedido;
  const nombreNegocio = (resultado.nombreNegocio ?? "").trim() || null;

  return { email, rol, link, nombreNegocio };
}

/**
 * Link para compartir una invitación pendiente de la lista.
 *
 * Igual que el modal: arma con el origen de la app y usa el link del servidor
 * como respaldo. `null` si no hay token válido ni link guardado.
 */
export function resolverLinkPendiente(
  invitacion: {
    token?: string | null;
    linkInvitacion?: string | null;
  },
  origen: string | null | undefined,
): string | null {
  const link = resolverLinkInvitacion(
    invitacion.token,
    origen,
    invitacion.linkInvitacion,
  );
  return link || null;
}

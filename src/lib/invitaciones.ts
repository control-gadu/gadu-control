/**
 * Invitaciones por link / WhatsApp (Fase 6).
 *
 * Helpers puros (sin React, Supabase ni Dexie) para armar el link público y el
 * mensaje de WhatsApp. Los tests de Node los cubren directamente.
 */

/** Valida el token que viene en `/invitacion/[token]` (UUID v4/v7 o genérico). */
export function esTokenInvitacion(valor: string | null | undefined): boolean {
  const token = (valor ?? "").trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    token,
  );
}

/** Normaliza el token (minúsculas, sin espacios) o devuelve null. */
export function normalizarToken(valor: string | null | undefined): string | null {
  const token = (valor ?? "").trim().toLowerCase();
  return esTokenInvitacion(token) ? token : null;
}

/**
 * Link de invitación.
 *
 * `origen` suele ser `window.location.origin`; si no es un http(s) válido se
 * devuelve una ruta relativa (sirve igual dentro de la app).
 */
export function linkInvitacion(
  token: string | null | undefined,
  origen?: string | null,
): string {
  const limpio = normalizarToken(token);
  if (!limpio) return "";
  const ruta = `/invitacion/${limpio}`;
  const base = (origen ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+$/i.test(base)) return ruta;
  return `${base}${ruta}`;
}

/** Mensaje que se comparte por WhatsApp con la persona invitada. */
export function mensajeWhatsAppInvitacion(
  nombreNegocio: string | null | undefined,
  link: string,
): string {
  const nombre = (nombreNegocio ?? "").trim();
  const destino = (link ?? "").trim();
  const equipo = nombre ? `mi equipo de ${nombre}` : "mi equipo";
  return `Hola! Aceptá la invitación para unirte a ${equipo} en este link: ${destino}`;
}

/** URL de WhatsApp lista para abrir (sin teléfono: la persona elige el chat). */
export function linkWhatsAppInvitacion(
  nombreNegocio: string | null | undefined,
  link: string,
): string {
  return `https://wa.me/?text=${encodeURIComponent(
    mensajeWhatsAppInvitacion(nombreNegocio, link),
  )}`;
}

/** Etiqueta legible del rol de una invitación. */
export function etiquetaRolInvitacion(rol: string | null | undefined): string {
  return rol === "revendedor"
    ? "Revendedora"
    : rol === "empleado"
      ? "Empleada"
      : rol === "gestor_catalogo"
        ? "Gestor de catálogo"
        : "Invitada";
}

/** Motivos de error de `aceptar_invitacion` → mensaje para la pantalla. */
export function mensajeErrorInvitacion(motivo: string | null | undefined): string {
  switch (motivo) {
    case "token_invalido":
      return "El link de invitación no es válido. Pedile uno nuevo a la dueña.";
    case "ya_usada":
      return "Esta invitación ya fue usada. Si necesitás otro acceso, pedí un link nuevo.";
    case "email_no_coincide":
      return "Esta invitación es para otro correo. Iniciá sesión con la cuenta invitada.";
    case "sin_invitacion":
      return "No encontramos una invitación pendiente para tu correo.";
    case "limite_empleados":
    case "limite_revendedores":
      return "El plan del negocio ya no tiene lugar para ese rol. Avisale a la dueña.";
    case "sin_sesion":
      return "Iniciá sesión para aceptar la invitación.";
    case "sin_sql":
      return "Falta aplicar el SQL de invitaciones (supabase/sql/fase6-invitaciones-link.sql).";
    default:
      return "No pudimos aceptar la invitación. Probá de nuevo en unos segundos.";
  }
}

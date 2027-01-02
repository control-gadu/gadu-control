/**
 * Helpers puros de onboarding y equipo (Fase 3).
 *
 * Sin React, Supabase ni Dexie a propósito: los usan los formularios, la capa
 * de acceso y los tests con `node --test`. Las reglas de slug replican
 * `public.slugify()` de Postgres (el servidor igual normaliza y resuelve
 * colisiones con sufijo).
 */

export type RolMiembro = "admin" | "empleado" | "revendedor" | "gestor_catalogo";

/** Largo máximo del slug (igual que `slugify` en la base). */
export const SLUG_MAX = 60;

/** Slug aceptado: minúsculas, números y guiones simples. */
const SLUG_VALIDO = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Normaliza un texto a slug URL-safe: sin acentos, minúsculas, todo lo que no
 * sea `[a-z0-9]` pasa a `-`, sin guiones repetidos ni en los extremos, máx. 60.
 */
export function limpiarSlug(valor: string | null | undefined): string {
  const base = (valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

  return base.slice(0, SLUG_MAX).replace(/-+$/g, "");
}

/** Sugerencia de slug a partir del nombre del negocio (nunca vacía). */
export function sugerirSlug(nombre: string | null | undefined): string {
  return limpiarSlug(nombre) || "mi-negocio";
}

/** ¿El slug ya está normalizado y es válido para la base? */
export function slugValido(valor: string | null | undefined): boolean {
  const slug = (valor ?? "").trim();
  if (slug.length === 0 || slug.length > SLUG_MAX) return false;
  return SLUG_VALIDO.test(slug);
}

/** Validación simple de correo (suficiente para un formulario de invitación). */
export function esEmailValido(valor: string | null | undefined): boolean {
  const email = (valor ?? "").trim();
  if (email.length === 0 || email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/** Nombre de respaldo a partir de la parte local del correo. */
export function nombreDesdeEmail(valor: string | null | undefined): string {
  const email = (valor ?? "").trim();
  const local = email.split("@")[0] ?? "";
  const palabras = local
    .split(/[._-]+/)
    .filter(Boolean)
    .slice(0, 2);

  if (palabras.length === 0) return "Sin nombre";
  return palabras
    .map((palabra) => palabra.charAt(0).toUpperCase() + palabra.slice(1))
    .join(" ");
}

/** Etiqueta visible de un rol dentro del negocio. */
export function etiquetaRol(rol: RolMiembro | string | null | undefined): string {
  if (rol === "admin") return "Dueña";
  if (rol === "empleado") return "Empleada";
  if (rol === "revendedor") return "Revendedora";
  if (rol === "gestor_catalogo") return "Gestor de catálogo";
  return "Sin rol";
}

/** ¿Es uno de los roles que se pueden asignar desde el panel de equipo? */
export function rolInvitables(rol: string | null | undefined): boolean {
  return (
    rol === "empleado" ||
    rol === "revendedor" ||
    rol === "gestor_catalogo"
  );
}

/**
 * Traduce el `motivo` que devuelven las RPC de equipo a un mensaje para la UI.
 * Los textos de "no existe" son la instrucción concreta que pide el flujo.
 */
export function mensajeInvitacion(motivo: string | null | undefined): string {
  switch (motivo) {
    case "invitado":
      return "Listo: ya tiene acceso al negocio.";
    case "actualizado":
      return "Ya estaba en el equipo; actualizamos su rol.";
    case "no_existe":
      return "Pídele que ingrese a la app con Google primero y avisame.";
    case "es_dueno":
      return "Esa es la cuenta de la dueña del negocio.";
    case "es_admin":
      return "Esa persona ya es administradora; no se puede bajar de rol desde acá.";
    case "no_admin":
      return "Solo la dueña o un administrador pueden invitar.";
    case "no_dueno":
      return "Solo la dueña puede habilitar la lectura del precio de costo.";
    case "limite_empleados":
      return "Tu plan ya usó todos los lugares de empleadas/catálogo disponibles. Desactivá a alguien o mejorá de plan.";
    case "limite_revendedores":
      return "Tu plan ya usó todas las revendedoras disponibles. Desactivá a alguien o mejorá de plan.";
    case "sin_suscripcion":
      return "Tu negocio no tiene una suscripción activa. Revisá Mi suscripción.";
    case "sin_sql_equipo":
      return "Falta aplicar el SQL de la Fase 3 (equipo) en Supabase.";
    case "email_invalido":
      return "Revisá el correo: parece incompleto.";
    case "rol_invalido":
      return "Elegí empleada, revendedora o gestor de catálogo.";
    case "sin_negocio":
      return "Tu cuenta todavía no tiene un negocio.";
    case "sin_sesion":
      return "Se venció la sesión: volvé a entrar.";
    case "sin_sql":
      return "Falta aplicar el SQL de la Fase 3 (equipo e invitaciones) en Supabase.";
    case "no_miembro":
      return "Esa persona ya no es parte del equipo.";
    case "es_yo":
      return "No podés desactivar tu propio acceso.";
    case "error":
      return "No pudimos completar la acción. Probá de nuevo.";
    default:
      return "No pudimos completar la acción.";
  }
}

/** Mensaje del estado de un miembro (activo / dado de baja). */
export function etiquetaEstado(activo: boolean | null | undefined): string {
  return activo === false ? "Inactiva" : "Activa";
}

/** Iniciales para el avatar del miembro. */
export function inicialesMiembro(
  nombre: string | null | undefined,
  email: string | null | undefined,
): string {
  const nombreLimpio = (nombre ?? "").trim();
  const emailLimpio = (email ?? "").trim();
  if (!nombreLimpio && !emailLimpio) return "?";

  const base = nombreLimpio || nombreDesdeEmail(emailLimpio);
  const palabras = base.split(/\s+/).filter(Boolean).slice(0, 2);
  if (palabras.length === 0) return "?";
  return palabras.map((palabra) => palabra.charAt(0).toUpperCase()).join("");
}

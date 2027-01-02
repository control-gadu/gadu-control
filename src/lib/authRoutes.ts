/**
 * Rutas y redirecciones de autenticación.
 *
 * La app exige una cuenta de Google para abrirse. Este módulo concentra las
 * reglas para que el middleware (servidor), el AuthGate (cliente) y el login
 * decidan exactamente lo mismo.
 *
 * Sin dependencias de Next/React: se puede testear con `node --test`.
 */

/** Rutas que se pueden abrir sin sesión (login, legales, assets de la PWA). */
export const RUTAS_PUBLICAS: readonly string[] = [
  "/login",
  "/registro",
  "/terminos",
  "/aviso-legal",
  "/privacidad",
  "/cookies",
  "/offline.html",
  "/manifest.json",
  "/sw.js",
  "/favicon.ico",
  "/robots.txt",
  // Catálogo público: lo abre una clienta desde un link de WhatsApp, sin cuenta.
  "/catalogo",
  // Invitación por link: la persona que la recibe puede no tener sesión todavía.
  "/invitacion",
  // Invitación Founder: se abre antes de iniciar sesión.
  "/founder",
  // Landing comercial y demo pública (Fase 12).
  "/inicio",
  "/demo",
  // Manual operativo público: se puede leer sin cuenta.
  "/manual",
  // Endpoint server-to-server del puente Turnos: la autorización vive en el
  // route (secreto + HMAC), no en la cookie de sesión de Control.
  "/api/gadu/entitlement-turnos",
  // Tramo C1: cron diario de mantenimiento. El route valida
  // `Authorization: Bearer <CRON_SECRET>` (fail-closed); no usa cookie.
  "/api/cron/mantenimiento",
];

/** Prefijos públicos (el callback de OAuth, los iconos, el catálogo y las invitaciones). */
const PREFIJOS_PUBLICOS: readonly string[] = [
  "/auth/",
  "/icons/",
  "/marca/",
  "/catalogo/",
  "/invitacion/",
  "/founder/",
  "/manual/",
  // API pública de eventos del catálogo; el route solo lee eventos activos.
  "/api/catalogo/eventos/",
];

/**
 * Primeros segmentos que NO son una landing de comercio.
 *
 * La landing pública vive en `/<slug>` (un solo segmento). Para no abrir rutas
 * privadas por accidente, sólo se consideran públicas las rutas de un segmento
 * que no estén en esta lista.
 */
const SEGMENTOS_RESERVADOS = new Set([
  "login",
  "registro",
  "clientes",
  "ventas",
  "productos",
  "combos",
  "rendimiento",
  "admin",
  "cuenta",
  "perfil",
  "suscripcion",
  "superadmin",
  "inicio",
  "demo",
  "manual",
  "terminos",
  "aviso-legal",
  "privacidad",
  "cookies",
  "catalogo",
  "mi-pagina",
  "auth",
  "invitacion",
  "founder",
  "api",
  "_next",
  "icons",
  "fonts",
  "sql",
  "offline.html",
  "soporte",
]);

/**
 * Prefijos que nunca pueden ser una landing: evita que `/catalogos`,
 * `/invitaciones` o `/demos` se abran sin sesión por parecerse a una ruta
 * conocida.
 */
const PREFIJOS_RESERVADOS: readonly string[] = [
  "catalogo",
  "invitacion",
  "founder",
  "inicio",
  "demo",
  "manual",
  "admin",
  "cuenta",
  "perfil",
  "suscripcion",
  "superadmin",
  "login",
  "registro",
  "soporte",
  "mi-pagina",
  "terminos",
  "aviso-legal",
  "privacidad",
  "cookies",
  "api",
  "auth",
  "icons",
  "fonts",
  "sql",
];

/**
 * ¿La ruta es la landing pública de un comercio (`/<slug>`)?
 *
 * Es un único segmento con forma de slug y que no colisiona con una ruta
 * conocida de la app. La página valida en el servidor si la landing está
 * publicada; si no, muestra "no disponible".
 */
export function esSlugLandingPublico(pathname: string): boolean {
  const ruta = normalizarRuta(pathname);
  if (ruta === "/" || ruta.includes("/", 1)) return false;
  const segmento = ruta.slice(1).toLowerCase();
  if (!segmento || SEGMENTOS_RESERVADOS.has(segmento)) return false;
  if (PREFIJOS_RESERVADOS.some((prefijo) => segmento.startsWith(prefijo))) {
    return false;
  }
  return /^[a-z0-9][a-z0-9-]{0,79}$/.test(segmento);
}

/** Normaliza una ruta de navegación: sin query/hash, con barra inicial. */
export function normalizarRuta(pathname: string): string {
  const cruda = (pathname ?? "").split("#")[0].split("?")[0].trim();
  if (!cruda) return "/";
  const conBarra = cruda.startsWith("/") ? cruda : `/${cruda}`;
  if (conBarra.length > 1 && conBarra.endsWith("/")) {
    return conBarra.replace(/\/+$/, "") || "/";
  }
  return conBarra;
}

/**
 * ¿La ruta se puede ver sin iniciar sesión?
 *
 * Los archivos estáticos (imágenes, fuentes, JS, CSS) también son públicos:
 * el middleware ya los excluye, pero el shell y los tests comparten la regla.
 */
export function esRutaPublica(pathname: string): boolean {
  const ruta = normalizarRuta(pathname);

  if (RUTAS_PUBLICAS.includes(ruta)) return true;
  if (PREFIJOS_PUBLICOS.some((prefijo) => ruta.startsWith(prefijo))) return true;
  if (esSlugLandingPublico(ruta)) return true;

  // Assets: /img/logo.png, /fuentes/x.woff2, etc.
  if (/\.[a-z0-9]{2,8}$/i.test(ruta)) return true;

  return false;
}

/**
 * Endpoints server-to-server con autenticación propia (secreto/HMAC).
 *
 * Usan un bucket de rate limit dedicado en el middleware: no deben caer en el
 * contador global de 60/min del tráfico de navegación de /api. La comparación
 * es por ruta exacta normalizada: no abre prefijos ni subrutas.
 */
const RUTAS_API_MAQUINA: readonly string[] = [
  "/api/gadu/entitlement-turnos",
  "/api/cron/mantenimiento",
];

export function esApiMaquina(pathname: string): boolean {
  return RUTAS_API_MAQUINA.includes(normalizarRuta(pathname));
}

/**
 * Valida el parámetro `next` de login/callback.
 *
 * Solo acepta rutas internas. Evita redirecciones abiertas a otro dominio
 * (`https://...`, `//evil.com`) y valores raros con saltos de línea.
 */
export function rutaSegura(
  valor: string | null | undefined,
  respaldo = "/",
): string {
  const ruta = (valor ?? "").trim();
  if (!ruta) return respaldo;
  if (ruta.length > 2000) return respaldo;
  if (ruta.includes("://")) return respaldo;
  if (!ruta.startsWith("/")) return respaldo;
  if (ruta.startsWith("//")) return respaldo;
  if (ruta.includes("\\") || /[\r\n\t]/.test(ruta)) return respaldo;
  return ruta;
}

/** URL de login conservando el destino al que la persona quería entrar. */
export function rutaDeIngreso(pathname: string, search = ""): string {
  const destino = `${normalizarRuta(pathname)}${search ?? ""}`;
  return `/login?next=${encodeURIComponent(destino)}`;
}

/* -------------------------------------------------------------------------- */
/* Módulos de ingreso (puente con GADU Turnos)                                */
/* -------------------------------------------------------------------------- */

/**
 * Módulos que GADU Turnos puede pedir después del login (`?modulo=...`).
 *
 * Lista cerrada a propósito: el valor viene de un enlace externo y `rutaSegura`
 * sólo garantiza "ruta interna", no "ruta existente ni permitida". Al usarlo
 * como clave de este mapa, `?modulo=/superadmin` cae a `/` en vez de navegar a
 * una pantalla de la app.
 */
export const MODULOS_INGRESO = {
  landing: "/mi-pagina",
  catalogo: "/productos",
} as const;

export type ModuloIngreso = keyof typeof MODULOS_INGRESO;

/** Clave de módulo válida (sin importar mayúsculas ni espacios). */
export function moduloDe(valor: unknown): ModuloIngreso | null {
  const clave = String(valor ?? "").trim().toLowerCase().slice(0, 20);
  if (!clave) return null;
  return Object.prototype.hasOwnProperty.call(MODULOS_INGRESO, clave)
    ? (clave as ModuloIngreso)
    : null;
}

/**
 * `modulo` cuando viene embebido dentro de `next`.
 *
 * El middleware mueve la ruta privada completa (con su query) a
 * `/login?next=...`, así que un deep link `/<ruta>?modulo=landing` llega como
 * `next=%2F<ruta>%3Fmodulo%3Dlanding` y el módulo ya no está en la URL visible.
 */
export function moduloDeNext(
  next: string | null | undefined,
): ModuloIngreso | null {
  const ruta = (next ?? "").trim();
  const indice = ruta.indexOf("?");
  if (indice < 0) return null;
  try {
    return moduloDe(new URLSearchParams(ruta.slice(indice + 1)).get("modulo"));
  } catch {
    return null;
  }
}

/**
 * Destino final del login / callback.
 *
 * - Un `next` interno y válido siempre manda (incluye su query).
 * - `next` que apunta a `/login` se descarta para no hacer un bucle.
 * - Sin destino explícito, manda el módulo pedido por GADU Turnos.
 */
export function destinoDeIngreso(
  next: string | null | undefined,
  modulo?: string | null,
): string {
  const seguro = rutaSegura(next, "/");
  if (seguro !== "/") {
    const ruta = normalizarRuta(seguro);
    const esLogin = ruta === "/login" || ruta.startsWith("/login/");
    if (!esLogin) return seguro;
  }
  const clave = moduloDe(modulo);
  return clave ? MODULOS_INGRESO[clave] : "/";
}

/**
 * Destino de la raíz pública (Fase 12).
 *
 * `/` es el dashboard para quien tiene sesión, pero sin sesión mostramos la
 * landing comercial. Devuelve `/inicio` solo en ese caso; el middleware decide
 * el `NextResponse.redirect`. Es puro para poder testearlo sin NextRequest.
 */
export function destinoRaizPublica(
  pathname: string,
  tieneSesion: boolean,
): string | null {
  return normalizarRuta(pathname) === "/" && !tieneSesion ? "/inicio" : null;
}

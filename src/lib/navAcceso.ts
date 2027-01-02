import type { RolEfectivo } from "@/types/models";

/**
 * Navegación permitida según el rol efectivo de la cuenta.
 *
 * Este módulo es puro a propósito (no importa React ni Next): lo comparten el
 * riel, la barra inferior, los guards de ruta y los tests con `node --test`.
 *
 * Regla de oro: sin rol resuelto no se muestra ningún destino de negocio, y el
 * Balance nunca aparece "por las dudas". Mientras el acceso se está resolviendo,
 * la UI puede usar la navegación de admin como placeholder para no dejar la
 * barra vacía (ver `BottomNav` / `RailNav`).
 */

/** Destino de navegación con los roles que lo pueden ver. */
export interface DestinoNav {
  href: string;
  etiqueta: string;
  /** Etiqueta corta para la barra inferior móvil (opcional). */
  etiquetaCorta?: string;
  roles: readonly RolEfectivo[];
}

/** Ruta del panel global de soporte (no muestra datos de ningún negocio). */
export const RUTA_SUPERADMIN = "/superadmin";

/** Roles que pertenecen a un negocio; el superadmin queda afuera a propósito. */
export const ROLES_LIBRETA: readonly Exclude<RolEfectivo, "superadmin">[] = [
  "admin",
  "empleado",
  "revendedor",
];

/**
 * Lista canónica de destinos y quién los ve:
 * - Admin (dueña): todo, incluido Balance.
 * - Empleada / revendedora: la libreta, sin Balance.
 * - Gestor de catálogo: sólo Catálogo (más perfil/legales universales).
 * - Superadmin: solo el panel global, nunca datos de negocio.
 */
export const DESTINOS_NAV: readonly DestinoNav[] = [
  { href: "/", etiqueta: "Hoy", roles: ROLES_LIBRETA },
  { href: "/clientes", etiqueta: "Clientes", roles: ROLES_LIBRETA },
  { href: "/ventas", etiqueta: "Ventas", roles: ROLES_LIBRETA },
  {
    href: "/productos",
    etiqueta: "Catálogo",
    roles: [...ROLES_LIBRETA, "gestor_catalogo"],
  },
  { href: "/mi-pagina", etiqueta: "Mi Página Web", etiquetaCorta: "Mi Web", roles: ["admin"] },
  { href: "/rendimiento", etiqueta: "Mi rendimiento", roles: ["revendedor"] },
  { href: "/admin", etiqueta: "Balance", roles: ["admin"] },
  { href: RUTA_SUPERADMIN, etiqueta: "Superadmin", roles: ["superadmin"] },
];

/** Rutas que cualquier cuenta puede abrir (perfil, manual público y legales). */
export const RUTAS_UNIVERSALES: readonly string[] = [
  "/perfil",
  "/cuenta",
  "/manual",
  "/suscripcion",
  "/terminos",
  "/aviso-legal",
  "/privacidad",
  "/cookies",
];

/**
 * Rutas que tienen su propio guard de rol/plan y que `RutaPorRol` debe dejar
 * montar. No se agregan a `DESTINOS_NAV` para no ocupar lugar en la nav: la
 * pantalla conserva la responsabilidad final (p. ej. el chequeo de plan de
 * `/combos`).
 */
export const RUTAS_CON_GUARD_PROPIO: Readonly<
  Record<string, readonly RolEfectivo[]>
> = {
  "/combos": ["admin", "empleado"],
};

/** Normaliza una ruta: sin query ni hash, con barra inicial y sin barra final. */
function normalizarRuta(pathname: string): string {
  const crudo = (pathname ?? "").split("#")[0].split("?")[0].trim();
  if (!crudo) return "/";
  const conBarra = crudo.startsWith("/") ? crudo : `/${crudo}`;
  if (conBarra.length > 1 && conBarra.endsWith("/")) {
    return conBarra.replace(/\/+$/, "") || "/";
  }
  return conBarra;
}

/** ¿La ruta es de perfil/legales y por lo tanto no depende del rol? */
export function esRutaUniversal(pathname: string): boolean {
  const ruta = normalizarRuta(pathname);
  return RUTAS_UNIVERSALES.some(
    (base) => ruta === base || ruta.startsWith(`${base}/`),
  );
}

/** ¿La ruta pertenece al panel de soporte? */
export function esRutaSuperadmin(pathname: string): boolean {
  const ruta = normalizarRuta(pathname);
  return ruta === RUTA_SUPERADMIN || ruta.startsWith(`${RUTA_SUPERADMIN}/`);
}

/** ¿La ruta coincide con el destino o con alguna subruta suya? */
function coincideConDestino(ruta: string, href: string): boolean {
  if (href === "/") return ruta === "/";
  return ruta === href || ruta.startsWith(`${href}/`);
}

/**
 * Destinos visibles para un rol, en el orden canónico.
 * Sin rol devuelve una lista vacía: nunca se asume admin.
 */
export function navPermitida(rol: RolEfectivo | null): string[] {
  return destinosNavPara(rol).map((destino) => destino.href);
}

/** Alias de `navPermitida`: los hrefs visibles para el rol. */
export function itemsNavPara(rol: RolEfectivo | null): string[] {
  return navPermitida(rol);
}

/** Igual que `navPermitida`, pero con la etiqueta y los roles del destino. */
export function destinosNavPara(rol: RolEfectivo | null): DestinoNav[] {
  if (!rol) return [];
  return DESTINOS_NAV.filter((destino) => destino.roles.includes(rol));
}

/**
 * ¿El rol puede abrir esta ruta? Es la regla de los guards.
 *
 * Incluye subrutas (`/clientes/<id>`, `/ventas/nueva`, `/superadmin/x`).
 * Perfil y legales quedan siempre habilitados para cualquier cuenta.
 */
export function rutaPermitida(
  rol: RolEfectivo | null,
  pathname: string,
): boolean {
  const ruta = normalizarRuta(pathname);

  if (esRutaUniversal(ruta)) return true;
  if (!rol) return false;
  if (ruta === "/soporte") return rol === "admin";

  if (rol === "superadmin") return esRutaSuperadmin(ruta);

  const guardPropio = RUTAS_CON_GUARD_PROPIO[ruta];
  if (guardPropio) return guardPropio.includes(rol);

  return navPermitida(rol).some((href) => coincideConDestino(ruta, href));
}

/**
 * ¿`RutaPorRol` debe mostrar `SinPermiso` antes de montar la pantalla?
 * El superadmin tiene su propio redirect, no este bloqueo.
 */
export function rutaBloqueadaParaRol(
  rol: RolEfectivo | null,
  pathname: string,
): boolean {
  if (!rol || rol === "superadmin") return false;
  return !rutaPermitida(rol, pathname);
}

/** Inicio natural de cada rol. Se usa en `SinPermiso` y en los redirects. */
export function rutaInicioPara(rol: RolEfectivo | null): string {
  if (rol === "gestor_catalogo") return "/productos";
  return rol === "superadmin" ? RUTA_SUPERADMIN : "/";
}

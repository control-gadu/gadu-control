/**
 * Reglas puras del modo offline controlado (F2).
 *
 * Sin red, con sesión/cookie y acceso cacheado, sólo se abren rutas de lectura
 * y operación local. Contabilidad, administración, planes y soporte quedan
 * fuera para no aceptar acciones sensibles con una sesión sin revalidar.
 *
 * La autoridad final sigue siendo RLS: este módulo sólo decide qué shell
 * cliente se muestra y qué rutas no se bloquean en el middleware.
 */

const RUTAS_OFFLINE: readonly string[] = [
  "/",
  "/clientes",
  "/ventas",
  "/productos",
  "/rendimiento",
  "/cuenta",
  "/perfil",
];

function normalizarRuta(pathname: string): string {
  const crudo = (pathname ?? "").split("#")[0].split("?")[0].trim();
  if (!crudo) return "/";
  const conBarra = crudo.startsWith("/") ? crudo : `/${crudo}`;
  return conBarra.length > 1 ? conBarra.replace(/\/+$/, "") : conBarra;
}

/** ¿La ruta puede abrirse en modo offline controlado? */
export function esRutaOfflinePermitida(pathname: string): boolean {
  const ruta = normalizarRuta(pathname);
  return RUTAS_OFFLINE.some(
    (base) => ruta === base || ruta.startsWith(`${base}/`),
  );
}

/** ¿La ruta es sensible y debe exigir conexión/revalidación? */
export function esRutaOfflineBloqueada(pathname: string): boolean {
  return !esRutaOfflinePermitida(pathname);
}

export type ArranqueOffline = "online" | "offline" | "login";

export interface ContextoArranqueOffline {
  haySesionLocal: boolean;
  hayAccesoCache: boolean;
  falloRed: boolean;
  pathname: string;
}

/**
 * Decide qué hacer cuando `getUser()` no pudo validar:
 * - sesión + acceso + ruta permitida => offline;
 * - sesión sin acceso => login;
 * - fallo de red en ruta sensible => login (no se abre shell sensible);
 * - sin sesión => login.
 */
export function decidirArranqueOffline(
  contexto: ContextoArranqueOffline,
): Exclude<ArranqueOffline, "online"> {
  if (!contexto.falloRed) return "login";
  if (!contexto.haySesionLocal) return "login";
  if (!contexto.hayAccesoCache) return "login";
  if (!esRutaOfflinePermitida(contexto.pathname)) return "login";
  return "offline";
}

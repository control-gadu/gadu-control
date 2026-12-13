/**
 * Contexto de origen entre GADU Control y GADU Turnos.
 *
 * `?origen=` es una etiqueta de navegación, nunca un redirect: sólo se aceptan
 * los valores de la allowlist. Los helpers de URL validan protocolo y preservan
 * el query/hash existente.
 *
 * Módulo puro para poder testearlo con `node --test`.
 */

export type OrigenGadu = "turnos" | "control";

const ORIGENES: readonly OrigenGadu[] = ["turnos", "control"];

/** ETIQUETA VISIBLE del origen; `null` si no hay contexto. */
export function etiquetaOrigen(origen: OrigenGadu | null): string | null {
  if (origen === "turnos") return "Llegaste desde GADU Turnos";
  if (origen === "control") return "Llegaste desde GADU Control";
  return null;
}

/** Normaliza `?origen=` con allowlist estricta. */
export function normalizarOrigenGadu(valor: unknown): OrigenGadu | null {
  const limpio = String(valor ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 20);
  return ORIGENES.includes(limpio as OrigenGadu)
    ? (limpio as OrigenGadu)
    : null;
}

/** Origen desde un `URLSearchParams`/query string, sin aceptar texto libre. */
export function origenDeBusqueda(
  busqueda: string | URLSearchParams | null | undefined,
): OrigenGadu | null {
  if (!busqueda) return null;
  try {
    const params =
      typeof busqueda === "string"
        ? new URLSearchParams(busqueda.replace(/^\?/, ""))
        : busqueda;
    return normalizarOrigenGadu(params.get("origen"));
  } catch {
    return null;
  }
}

/**
 * Agrega `origen` y `utm_source` a una URL http(s).
 *
 * Devuelve `null` para URLs inválidas o protocolos peligrosos. No pisa el
 * query existente ni el hash.
 */
export function urlConOrigen(
  url: string | null | undefined,
  origen: OrigenGadu,
  utmSource: string | null = "gadu-control",
): string | null {
  const limpia = String(url ?? "").trim();
  if (!limpia || !ORIGENES.includes(origen)) return null;

  try {
    const destino = new URL(limpia);
    if (destino.protocol !== "https:" && destino.protocol !== "http:") {
      return null;
    }
    // Nunca propagamos credenciales embebidas a un salto entre apps.
    if (destino.username || destino.password) return null;
    destino.searchParams.set("origen", origen);
    if (utmSource) {
      destino.searchParams.set("utm_source", utmSource);
      destino.searchParams.set("utm_medium", "referral");
    }
    return destino.toString();
  } catch {
    return null;
  }
}

/** URL de GADU Turnos marcada como salida desde GADU Control. */
export function urlTurnosDesdeControl(
  url: string | null | undefined,
): string | null {
  return urlConOrigen(url, "control", "gadu-control");
}

/**
 * Agrega un origen a una ruta interna (`/...`). Sólo acepta paths relativos:
 * nunca una URL absoluta ni `//`.
 */
export function rutaConOrigen(
  ruta: string,
  origen: OrigenGadu,
): string | null {
  const limpia = String(ruta ?? "").trim();
  if (!limpia.startsWith("/") || limpia.startsWith("//")) return null;
  try {
    const base = new URL(limpia, "https://gadu.local");
    base.searchParams.set("origen", origen);
    return `${base.pathname}${base.search}${base.hash}`;
  } catch {
    return null;
  }
}

/**
 * Destino interno después del login cuando la persona llegó desde GADU Turnos.
 *
 * Conserva `origen=turnos` en `/mi-pagina` (editor de landing) y en
 * `/superadmin` (banner y navegación del panel), que son las rutas donde el
 * contexto aporta. En el resto no agrega query: no hay banner y no queremos
 * ensuciar la URL ni arrastrar datos del puente.
 * El helper no acepta URLs absolutas ni agrega PII: solo reutiliza
 * `rutaConOrigen`, que valida paths internos.
 */
export function destinoConOrigenTurnos(
  destino: string,
  origen: OrigenGadu | null,
): string {
  const ruta = String(destino ?? "").trim();
  if (origen !== "turnos" || !ruta) return destino;

  // Solo paths internos: nunca devolvemos una URL absoluta como destino.
  if (!ruta.startsWith("/") || ruta.startsWith("//")) return "/";

  const path = ruta.split("?")[0]?.split("#")[0] ?? "";
  const conservaContexto =
    path === "/mi-pagina" ||
    path.startsWith("/mi-pagina/") ||
    path === "/superadmin" ||
    path.startsWith("/superadmin/");

  if (!conservaContexto) return destino;

  return rutaConOrigen(ruta, "turnos") ?? "/";
}

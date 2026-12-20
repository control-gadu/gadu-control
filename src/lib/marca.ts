/**
 * Identidad de marca de la aplicación (GADU Control).
 *
 * Fuente única del nombre visible y de las rutas de los logos. El isotipo es
 * un solo PNG 1:1; el contraste en modo noche se resuelve en `LogoGadu` con un
 * chip claro, no duplicando archivos.
 */

/**
 * Normaliza una URL pública https. Devuelve `null` si falta, no es https o no
 * es una URL válida. No inventa dominios ni acepta protocolos peligrosos.
 */
export function urlHttpsSegura(valor: string | null | undefined): string | null {
  const limpio = String(valor ?? "").trim();
  if (!limpio) return null;

  try {
    const url = new URL(limpio);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return limpio.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export const MARCA = {
  /** Nombre comercial visible. */
  nombre: "GADU Control",
  /** Nombre corto (manifest, badges). */
  nombreCorto: "GADU",
  /** Bajada comercial. */
  descripcion:
    "Catálogo, landing page y control de ventas para tu comercio.",
  /** Dominio público de producción (se puede pisar con NEXT_PUBLIC_SITE_URL). */
  siteUrl:
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") ||
    "https://gaducontrol.vercel.app",
  /**
   * URL pública del ecosistema GADU Turnos.
   * Sin variable configurada queda null: no se inventa un dominio.
   */
  turnosUrl: urlHttpsSegura(process.env.NEXT_PUBLIC_GADU_TURNOS_URL),
  /**
   * SuperAdmin de GADU Turnos. Se usa solo para el salto entre paneles; si no
   * está configurada, el enlace se oculta (nunca se deriva una ruta).
   */
  turnosSuperadminUrl: urlHttpsSegura(
    process.env.NEXT_PUBLIC_GADU_TURNOS_SUPERADMIN_URL,
  ),
  /** Isotipo maestro 1:1, transparente. */
  logo: "/marca/gadu-control-mark.png",
  /** Tarjeta comercial 1200×630 (JPG < 300 KB) para Open Graph y Twitter. */
  logoCompartir: "/marca/og-gadu-control.jpg",
} as const;

/** URL absoluta de una ruta interna sobre el dominio público. */
export function urlPublica(ruta: string): string {
  const limpia = ruta.startsWith("/") ? ruta : `/${ruta}`;
  return `${MARCA.siteUrl}${limpia}`;
}

/**
 * URL pública de la landing del comercio: `https://gaducontrol.vercel.app/<slug>`.
 * El slug se normaliza igual que en el catálogo (minúsculas, sin barras).
 */
export function urlLandingComercio(slug: string | null | undefined): string | null {
  const limpio = String(slug ?? "")
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, "");
  if (!limpio) return null;
  return urlPublica(`/${encodeURIComponent(limpio)}`);
}

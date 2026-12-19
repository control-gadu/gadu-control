/**
 * TTL de la landing pública.
 *
 * Valores puros para poder testearlos sin importar `next/cache` en Node.
 * Planes: 5 min (precio comercial). Videos: 10 min. Flag de prueba Pro: 1 min.
 */
export const PLANES_LANDING_REVALIDATE_SECONDS = 5 * 60;
export const VIDEOS_LANDING_REVALIDATE_SECONDS = 10 * 60;
export const PRUEBA_PRO_LANDING_REVALIDATE_SECONDS = 60;

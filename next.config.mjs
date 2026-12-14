import sentryConfig from "@sentry/nextjs/config";

const { withSentryConfig } = sentryConfig;

/** @type {import('next').NextConfig} */
const esDesarrollo = process.env.NODE_ENV !== "production";

// En `next dev` React Refresh usa eval; sin `unsafe-eval` la hidratación se
// rompe (la página queda estática). En producción la CSP sigue estricta.
const scriptSrc = `'self' 'unsafe-inline'${esDesarrollo ? " 'unsafe-eval'" : ""}`;

const nextConfig = {
  reactStrictMode: true,
  // Navegación en desarrollo: no limitamos la compilación a un solo worker.
  // `experimental.cpus: 1` era un freno pensado para máquinas de 8 GB, pero en
  // `next dev` hacía que al tocar un destino del menú la URL y el estado activo
  // cambiaran mientras la pantalla nueva esperaba a que compilara la ruta.
  // Dejamos el valor por defecto de Next y mostramos el indicador de desarrollo
  // para que, si una ruta tarda, se vea que está compilando (no parece colgada).
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      // Fotos curadas del catálogo (las de prueba ya son locales en /public).
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/**",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/manifest.json",
        headers: [{ key: "Content-Type", value: "application/manifest+json" }],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value:
              `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; frame-src https://www.youtube-nocookie.com https://www.youtube.com https://www.google.com https://maps.google.com; script-src ${scriptSrc}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://nominatim.openstreetmap.org https://api.qrserver.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io; form-action 'self'`,
          },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  // Sin SENTRY_AUTH_TOKEN no se intenta subir source maps. El runtime de
  // Sentry funciona igual; los mapas se pueden subir luego desde CI.
  sourcemaps: { upload: false },
});

import * as Sentry from "@sentry/nextjs";

/**
 * Next.js 15.5: el registro server/edge se carga desde el runtime real.
 * El cliente se inicializa en `instrumentation-client.ts`.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;

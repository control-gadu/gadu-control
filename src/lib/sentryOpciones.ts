import {
  beforeBreadcrumbSentry,
  beforeSendSentry,
  sentryDsnParaScope,
  type SentryScope,
} from "./sentrySanitize.ts";

/**
 * Opciones comunes de Sentry. Devuelve null si no hay DSN: la app sigue
 * funcionando sin inicializar el SDK y sin hacer pedidos a Sentry.
 */
export function opcionesSentry(
  scope: SentryScope = "client",
  env: Record<string, string | undefined> = process.env,
) {
  const dsn = sentryDsnParaScope(scope, env);
  if (!dsn) return null;

  return {
    dsn,
    environment:
      String(env.VERCEL_ENV ?? "").trim() ||
      String(env.NODE_ENV ?? "").trim() ||
      "development",
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend: beforeSendSentry,
    beforeBreadcrumb: beforeBreadcrumbSentry,
  };
}

import * as Sentry from "@sentry/nextjs";

import { opcionesSentry } from "./sentryOpciones.ts";
import type { SentryScope } from "./sentrySanitize.ts";

/**
 * Inicializa Sentry sólo si el DSN correspondiente está configurado.
 * No lanza errores por ausencia de variables: en desarrollo y en deploys sin
 * observabilidad la aplicación funciona igual.
 */
export function initSentry(scope: SentryScope = "client"): boolean {
  const opciones = opcionesSentry(scope);
  if (!opciones) return false;
  Sentry.init(opciones);
  return true;
}

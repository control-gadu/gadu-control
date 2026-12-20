/**
 * Sanitización de eventos de Sentry.
 *
 * Se aplica en `beforeSend` y `beforeBreadcrumb` para que ningún token,
 * cookie, credencial, código de soporte o dato personal salga del navegador
 * o del servidor hacia Sentry. Módulo puro para poder testearlo sin SDK.
 */

export const VALOR_FILTRADO = "[Filtered]";

const CLAVES_SENSIBLES = new Set([
  "authorization",
  "cookie",
  "cookies",
  "setcookie",
  "apikey",
  "xapikey",
  "xgadusecret",
  "xgadusignature",
  "token",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "session",
  "sessionid",
  "jwt",
  "password",
  "passwd",
  "pin",
  "pinseguridad",
  "pincontabilidad",
  "codigo",
  "codigo6digitos",
  "codigosoporte",
  "code",
  "secret",
  "clientsecret",
  "servicerolekey",
  "privatekey",
  "xforwardedfor",
  "forwarded",
  "xrealip",
  "cfconnectingip",
  "webhook",
  "webhookurl",
  "impersonacion",
  "impersonacionid",
  "soporte",
  "soporteid",
  "email",
  "correo",
  "telefono",
  "phone",
  "direccion",
  "address",
  "dni",
  "cuil",
  "cuit",
  "documento",
  "ip",
  "ipaddress",
]);

const PREFIJOS_SENSIBLES = [
  "authorization",
  "cookie",
  "setcookie",
  "apikey",
  "xapikey",
  "xgadusecret",
  "xgadusignature",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "password",
  "passwd",
  "pinseguridad",
  "pincontabilidad",
  "codigo",
  "codigosoporte",
  "secret",
  "clientsecret",
  "servicerole",
  "privatekey",
  "webhook",
  "impersonacion",
  "soporte",
];

const SUFIJOS_SENSIBLES = [
  "authorization",
  "cookie",
  "apikey",
  "token",
  "password",
  "passwd",
  "pin",
  "codigo",
  "secret",
  "servicerole",
  "privatekey",
  "webhook",
  "impersonacion",
  "soporte",
];

function normalizarClave(clave: string): string {
  return clave.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** ¿La clave puede contener una credencial, token o dato sensible? */
export function esClaveSensible(clave: unknown): boolean {
  const normalizada = normalizarClave(String(clave ?? ""));
  if (!normalizada) return false;
  if (CLAVES_SENSIBLES.has(normalizada)) return true;
  return (
    PREFIJOS_SENSIBLES.some((prefijo) => normalizada.startsWith(prefijo)) ||
    SUFIJOS_SENSIBLES.some((sufijo) => normalizada.endsWith(sufijo))
  );
}

function sanitizarTexto(valor: string): string {
  return valor
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${VALOR_FILTRADO}`)
    .replace(
      /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
      VALOR_FILTRADO,
    )
    .replace(
      /\b(authorization|access_token|refresh_token|id_token|token|apikey|api_key|password|passwd|secret|code|codigo|pin)\s*=\s*[^\s&]+/gi,
      `$1=${VALOR_FILTRADO}`,
    )
    .replace(
      /(["']?)(authorization|cookie|apikey|api_key|access_token|refresh_token|id_token|token|password|passwd|secret|service_role|p_pin|pin|codigo_6_digitos|codigo|email|telefono|impersonacion|soporte)\1\s*:\s*("(?:\\.|[^"\\])*"|[^,}\]]+)/gi,
      (_coincidencia, comilla: string, clave: string) =>
        `${comilla}${clave}${comilla}:${JSON.stringify(VALOR_FILTRADO)}`,
    )
    .replace(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      VALOR_FILTRADO,
    )
    .replace(
      /(\+?54[-\s]?9[1-9][-\s]?[0-9]{3}[-\s]?[0-9]{4})|(\+?[0-9]{3}[-\s]?[0-9]{3}[-\s]?[0-9]{4})|(\+?[0-9]{2}[-\s]?[0-9]{3}[-\s]?[0-9]{3})/gi,
      VALOR_FILTRADO,
    );
}

/**
 * Intenta parsear un string JSON y sanitizarlo recursivamente. Si no es JSON
 * completo (por ejemplo, un body truncado), devuelve null y el llamador aplica
 * la regex clave:valor de `sanitizarTexto`.
 */
function sanitizarJsonEnTexto(valor: string): string | null {
  const limpio = valor.trim();
  if (
    !(
      (limpio.startsWith("{") && limpio.endsWith("}")) ||
      (limpio.startsWith("[") && limpio.endsWith("]"))
    )
  ) {
    return null;
  }

  try {
    const parseado: unknown = JSON.parse(limpio);
    if (parseado && typeof parseado === "object") {
      return JSON.stringify(sanitizarValor(parseado));
    }
    if (typeof parseado === "string") {
      const anidado = sanitizarJsonEnTexto(parseado);
      if (anidado !== null) return anidado;
    }
  } catch {
    /* JSON truncado o inválido: cae a la regex de clave:valor */
  }
  return null;
}

function sanitizarUrl(valor: string): string {
  const esRelativa = valor.startsWith("/");
  try {
    const url = new URL(valor, esRelativa ? "https://gadu.local" : undefined);
    for (const clave of [...url.searchParams.keys()]) {
      if (esClaveSensible(clave)) {
        url.searchParams.set(clave, VALOR_FILTRADO);
      }
    }
    return esRelativa
      ? `${url.pathname}${url.search}${url.hash}`
      : url.toString();
  } catch {
    return sanitizarTexto(valor);
  }
}

function sanitizarValor(valor: unknown, clave?: string): unknown {
  if (clave && esClaveSensible(clave)) return VALOR_FILTRADO;
  if (Array.isArray(valor)) {
    return valor.map((item) => sanitizarValor(item));
  }
  if (typeof valor === "string") {
    if (valor.startsWith("/")) return sanitizarUrl(valor);
    return sanitizarJsonEnTexto(valor) ?? sanitizarTexto(valor);
  }
  if (valor && typeof valor === "object") {
    const salida: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor)) {
      salida[k] = esClaveSensible(k)
        ? VALOR_FILTRADO
        : sanitizarValor(v, k);
    }
    return salida;
  }
  return valor;
}

/**
 * `beforeSend` de Sentry.
 *
 * No modifica el evento original: devuelve una copia saneada. Elimina por
 * completo `request.env` y `user`, que pueden contener `service_role`, IP o
 * email. Las cabeceras y query params sensibles se filtran por clave.
 */
export function beforeSendSentry(event: any): any {
  if (!event || typeof event !== "object") return event;

  const saneado = sanitizarValor(event) as Record<string, any>;

  if (saneado.request && typeof saneado.request === "object") {
    const request = saneado.request as Record<string, unknown>;
    // Un evento de servidor no debe exponer process.env ni secretos de Vercel.
    delete request.env;
    if (typeof request.url === "string") {
      request.url = sanitizarUrl(request.url);
    }
    if (typeof request.query_string === "string") {
      request.query_string = sanitizarTexto(request.query_string);
    }
  }

  // Identidad y PII: no se envían a Sentry.
  delete saneado.user;

  if (Array.isArray(saneado.breadcrumbs)) {
    saneado.breadcrumbs = saneado.breadcrumbs.map(
      (breadcrumb: unknown) => beforeBreadcrumbSentry(breadcrumb),
    );
  }

  return saneado;
}

/** `beforeBreadcrumb` de Sentry. */
export function beforeBreadcrumbSentry(breadcrumb: any): any {
  if (!breadcrumb || typeof breadcrumb !== "object") return breadcrumb;
  return sanitizarValor(breadcrumb);
}

export type SentryScope = "client" | "server" | "edge";

/**
 * DSN por ámbito. El cliente sólo puede usar la variable pública; servidor y
 * edge prefieren SENTRY_DSN y caen a NEXT_PUBLIC_SENTRY_DSN si está definida.
 * Devuelve undefined cuando no hay configuración: el SDK no se inicializa.
 */
export function sentryDsnParaScope(
  scope: SentryScope,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const publico = String(env.NEXT_PUBLIC_SENTRY_DSN ?? "").trim();
  if (scope === "client") return publico || undefined;

  const privado = String(env.SENTRY_DSN ?? "").trim();
  return privado || publico || undefined;
}

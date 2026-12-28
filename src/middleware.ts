import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

import {
  esApiMaquina,
  esRutaPublica,
  rutaDeIngreso,
} from "@/lib/authRoutes";
import { esRutaOfflinePermitida } from "@/lib/offline";
import { crearLimitador } from "@/lib/rateLimit";
import { conTimeout } from "@/lib/conTimeout";

/**
 * Puerta de entrada de la app.
 *
 * Sin una cookie de sesión de Supabase no se sirve ninguna pantalla de la
 * libreta: todo va a `/login`. La comprobación es local (solo lee la cookie),
 * así que funciona sin red y no ralentiza cada navegación.
 *
 * F1 (anti-ráfagas): `auth.getUser()` cuesta una llamada remota en **cada**
 * request —incluidos los prefetch de Next—. Por eso sólo se valida contra Auth
 * cuando la cookie no se puede leer o está por vencer (< 5 min). En prefetch y
 * navegaciones RSC se deja pasar sólo si la cookie todavía no venció; si venció
 * se valida contra Auth. AuthGate valida la firma en el cliente y RLS sigue
 * siendo la autoridad sobre los datos. Las APIs nunca usan el atajo.
 *
 * Si el proyecto no tiene Supabase configurado, en producción se cierra la app
 * igual (login muestra el error de configuración). En desarrollo se deja pasar
 * para poder trabajar con la base local.
 */

const PLACEHOLDER =
  /placeholder|tu[-_]?proyecto|your[-_]?project|example|changeme|xxx+/i;

/**
 * Rate limiting básico por IP.
 *
 * - 5 mutaciones cada 15 minutos para login/registro. Las vistas, recargas,
 *   prefetch y peticiones RSC hacia esas páginas no consumen este cupo.
 * - 60 peticiones por minuto para APIs.
 * - 600 peticiones por minuto para los endpoints máquina (Turnos/Cron), que se
 *   autentican con secreto/HMAC y no deben compartir el bucket de navegación.
 *
 * Es memoria local: sirve para una instancia y para desarrollo. En producción
 * distribuida hay que reemplazarlo por un store compartido.
 */
const limitadorAuth = crearLimitador({
  limite: 5,
  ventanaMs: 15 * 60 * 1000,
});
const limitadorApi = crearLimitador({
  limite: 60,
  ventanaMs: 60 * 1000,
});
const limitadorMaquina = crearLimitador({
  limite: 600,
  ventanaMs: 60 * 1000,
});

function ipDe(request: NextRequest): string {
  const reenviada = request.headers.get("x-forwarded-for");
  if (reenviada) {
    const primera = reenviada.split(",")[0]?.trim();
    if (primera) return primera;
  }
  return request.headers.get("x-real-ip")?.trim() || "sin-ip";
}

function respuesta429(reintentarEnSegundos: number, mensaje: string) {
  return NextResponse.json(
    {
      error: mensaje,
      retry_after: reintentarEnSegundos,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(reintentarEnSegundos),
        "Cache-Control": "no-store",
      },
    },
  );
}

/**
 * ¿Esta petición a /login o /registro es una vista/navegación y no un intento
 * de ingreso? Next pide estas páginas con GET (documento, RSC o prefetch), y
 * una recarga o un link interno no deben gastar el cupo de autenticación.
 *
 * Devuelve `false` para mutaciones reales (por ejemplo una server action):
 * esas sí pueden seguir limitadas por `limitadorAuth`.
 */
function esVistaOmitidaDelLimiteAuth(request: NextRequest): boolean {
  const metodo = request.method.toUpperCase();
  if (metodo === "GET" || metodo === "HEAD") return true;

  const headers = request.headers;
  if (headers.get("next-router-prefetch") === "1") return true;
  if (headers.has("next-router-segment-prefetch")) return true;
  if (headers.get("RSC") === "1") return true;

  const proposito =
    `${headers.get("sec-purpose") ?? ""} ${headers.get("purpose") ?? ""}`.toLowerCase();
  if (proposito.includes("prefetch")) return true;

  const destino = (headers.get("sec-fetch-dest") ?? "").toLowerCase();
  if (destino === "document" || destino === "iframe" || destino === "frame") {
    return true;
  }
  if ((headers.get("sec-fetch-mode") ?? "").toLowerCase() === "navigate") {
    return true;
  }

  // Navegación HTML de un cliente que no manda las cabeceras Sec-Fetch-*.
  return (headers.get("accept") ?? "").toLowerCase().includes("text/html");
}

/** Aplica el límite antes de tocar sesión, Supabase o cualquier dato. */
function limitarPeticion(request: NextRequest): NextResponse | null {
  const { pathname } = request.nextUrl;
  const esAuth = pathname === "/login" || pathname === "/registro";
  const esApi = pathname.startsWith("/api/");
  if (!esAuth && !esApi) return null;

  if (esAuth && esVistaOmitidaDelLimiteAuth(request)) return null;

  // Los endpoints máquina (Turnos/Cron) usan su propio bucket: 600/min en vez
  // del límite global de 60/min del navegador. Mantienen su auth propia.
  const esMaquina = esApi && esApiMaquina(pathname);
  const ip = ipDe(request);
  const alcance = esAuth ? "auth" : esMaquina ? "maquina" : "api";
  const clave = `${alcance}:${ip}`;
  const limitador = esAuth
    ? limitadorAuth
    : esMaquina
      ? limitadorMaquina
      : limitadorApi;
  const resultado = limitador.consumir(clave);

  if (!resultado.permitido) {
    return respuesta429(
      resultado.reintentarEnSegundos,
      esAuth
        ? "Demasiados intentos de ingreso. Esperá unos minutos y volvé a probar."
        : "Demasiadas solicitudes. Esperá un momento y volvé a intentar.",
    );
  }

  return null;
}

interface ConfigSupabase {
  url: string;
  anonKey: string;
}

function leerConfiguracion(): ConfigSupabase | null {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

  if (!url || !anonKey) return null;
  if (PLACEHOLDER.test(url) || PLACEHOLDER.test(anonKey)) return null;
  if (anonKey.length < 20) return null;

  try {
    const parseada = new URL(url);
    if (parseada.protocol !== "https:" && parseada.protocol !== "http:") {
      return null;
    }
  } catch {
    return null;
  }

  return { url, anonKey };
}

/** Project ref del Supabase configurado (`https://<ref>.supabase.co`). */
function refProyectoActual(): string | null {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    return host.split(".")[0] || null;
  } catch {
    return null;
  }
}

/** ¿La cookie pertenece al proyecto Supabase actual? Ignora restos de otros. */
function esCookieDeSesionActual(name: string): boolean {
  if (!name.startsWith("sb-")) return false;
  const ref = refProyectoActual();
  if (!ref) {
    return name.endsWith("-auth-token") || name.includes("-auth-token.");
  }
  return (
    name === `sb-${ref}-auth-token` ||
    name.startsWith(`sb-${ref}-auth-token.`)
  );
}

/** ¿Hay una cookie de sesión de Supabase? (incluye cookies trozadas `.0`, `.1`).
 *  Es una pista barata: con JWT vigente alcanza para no ir a la red; cuando
 *  está por vencer (o no se puede leer) se valida con `auth.getUser()`. */
function hayCookieDeSesion(request: NextRequest): boolean {
  return request.cookies.getAll().some(({ name }) =>
    esCookieDeSesionActual(name),
  );
}

/* -------------------------------------------------------------------------- */
/* F1: no llamar a Auth en cada navegación                                    */
/* -------------------------------------------------------------------------- */

/** Margen con el que confiamos en la cookie sin validarla contra Auth. */
const MARGEN_SESION_MS = 5 * 60 * 1000;

/** Valor de la cookie de sesión, uniendo los trozos si está partida. */
function valorCookieSesion(request: NextRequest): string | null {
  const cookies = request.cookies
    .getAll()
    .filter(({ name }) => esCookieDeSesionActual(name));
  if (cookies.length === 0) return null;

  const entera = cookies.find(({ name }) => name.endsWith("-auth-token"));
  if (entera) return entera.value;

  const trozos = cookies
    .map(({ name, value }) => ({
      indice: Number(name.split(".").pop()),
      value,
    }))
    .filter(({ indice }) => Number.isFinite(indice))
    .sort((a, b) => a.indice - b.indice);

  if (trozos.length === 0) return null;
  return trozos.map(({ value }) => value).join("");
}

function decodificarBase64Url(texto: string): string | null {
  try {
    const limpio = texto.replace(/-/g, "+").replace(/_/g, "/");
    const relleno = limpio + "=".repeat((4 - (limpio.length % 4)) % 4);
    const binario = atob(relleno);
    const bytes = Uint8Array.from(binario, (caracter) => caracter.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** Instante de vencimiento de la sesión (ms) leído de la cookie, o `null`. */
function expiracionSesion(request: NextRequest): number | null {
  const crudo = valorCookieSesion(request);
  if (!crudo) return null;

  let texto = crudo;
  try {
    texto = decodeURIComponent(crudo);
  } catch {
    /* se usa tal cual */
  }

  if (texto.startsWith("base64-")) {
    texto = decodificarBase64Url(texto.slice("base64-".length)) ?? "";
  }

  try {
    const datos = JSON.parse(texto) as {
      expires_at?: unknown;
      access_token?: unknown;
    };

    if (typeof datos.expires_at === "number") return datos.expires_at * 1000;

    if (typeof datos.access_token === "string") {
      const partes = datos.access_token.split(".");
      if (partes.length >= 2) {
        const payload = JSON.parse(
          decodificarBase64Url(partes[1]) ?? "{}",
        ) as { exp?: unknown };
        if (typeof payload.exp === "number") return payload.exp * 1000;
      }
    }
  } catch {
    /* formato desconocido: se valida contra Auth */
  }

  return null;
}

/** ¿La cookie trae una sesión con más de `margenMs` de vida? */
function sesionConMargen(
  request: NextRequest,
  margenMs: number = MARGEN_SESION_MS,
): boolean {
  const expira = expiracionSesion(request);
  if (!expira) return false;
  return expira - Date.now() > margenMs;
}

/**
 * Tope de la validación remota de sesión.
 *
 * Si Supabase Auth está lento, el middleware no puede quedarse esperando hasta
 * que Vercel lo mate con `MIDDLEWARE_INVOCATION_TIMEOUT`. Con cookie presente,
 * las rutas offline permitidas pasan a AuthGate (con su propio timeout) + RLS;
 * las APIs y rutas sensibles siguen fallando cerradas.
 *
 * Ajustado a 4s para tolerar demoras cortas de Supabase sin redirecciones falsas.
 */
const TIMEOUT_VALIDACION_SESION_MS = 4_000;

/**
 * Tope de la RPC de soporte. Corre antes del atajo RSC y de `validarSesion()`;
 * sin este límite, una RPC colgada dejaba la navegación (y los RSC) esperando.
 */
const TIMEOUT_SESION_SOPORTE_MS = 1_500;

/**
 * Valida la firma de la sesión contra Supabase, no solo la existencia de una
 * cookie. Devuelve la respuesta con las cookies que Supabase haya refrescado.
 */
/**
 * ¿El error de Auth es de red/timeout? Un JWT inválido no habilita offline.
 */
function esErrorDeRed(error: {
  name?: string;
  message?: string;
  status?: number | null;
} | null): boolean {
  if (!error) return false;
  const mensaje = (error.message ?? "").toLowerCase();
  return (
    error.status === 0 ||
    error.name === "AuthRetryableFetchError" ||
    mensaje.includes("failed to fetch") ||
    mensaje.includes("fetch failed") ||
    mensaje.includes("network") ||
    mensaje.includes("internet") ||
    mensaje.includes("offline")
  );
}

async function validarSesion(request: NextRequest): Promise<{
  autenticado: boolean;
  respuesta: NextResponse;
  /** `true` si la validación remota no respondió dentro del tope. */
  demoro: boolean;
  /** `true` si falló por red/timeout, no por rechazo explícito de sesión. */
  falloRed: boolean;
}> {
  const config = leerConfiguracion();
  const respuesta = NextResponse.next({ request });

  if (!config) {
    return { autenticado: false, respuesta, demoro: false, falloRed: false };
  }

  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (
        cookies: Array<{
          name: string;
          value: string;
          options: CookieOptions;
        }>,
      ) => {
        cookies.forEach(({ name, value, options }) => {
          respuesta.cookies.set(name, value, options);
        });
      },
    },
  });

  let temporizador: ReturnType<typeof setTimeout> | undefined;

  try {
    const resultado = await Promise.race([
      supabase.auth.getUser().then(({ data, error }) => ({
        autenticado: Boolean(data.user) && !error,
        demoro: false,
        falloRed: !data.user && esErrorDeRed(error),
      })),
      new Promise<{
        autenticado: boolean;
        demoro: boolean;
        falloRed: boolean;
      }>((resolver) => {
        temporizador = setTimeout(
          () =>
            resolver({
              autenticado: false,
              demoro: true,
              falloRed: true,
            }),
          TIMEOUT_VALIDACION_SESION_MS,
        );
      }),
    ]);

    return {
      autenticado: resultado.autenticado,
      respuesta,
      demoro: resultado.demoro,
      falloRed: resultado.falloRed,
    };
  } catch {
    return {
      autenticado: false,
      respuesta,
      demoro: false,
      falloRed: true,
    };
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }
}

/**
 * F-02: verifica que una sesión asistida siga vigente.
 *
 * Sólo las sesiones vinculadas a una fila de `impersonaciones` tienen
 * `session_id` coincidente. La función SQL expira y audita la fila vencida;
 * una sesión normal del dueño no se ve afectada.
 *
 * Si la función no está disponible (migración aún no aplicada), se deja pasar
 * para no tumbar la app; el despliegue debe incluir la migración.
 */
async function verificarSesionSoporte(
  request: NextRequest,
): Promise<NextResponse | null> {
  if (!hayCookieDeSesion(request)) return null;
  const config = leerConfiguracion();
  if (!config) return null;

  try {
    const supabase = createServerClient(config.url, config.anonKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: () => {
          /* La validación de soporte no necesita refrescar cookies. */
        },
      },
    });
    const { data, error } = await conTimeout(
      supabase.rpc("validar_sesion_soporte"),
      TIMEOUT_SESION_SOPORTE_MS,
    );
    if (error || !data || typeof data !== "object") return null;

    const resultado = data as { ok?: boolean; soporte?: boolean };
    if (resultado.ok === false && resultado.soporte === true) {
      if (request.nextUrl.pathname.startsWith("/api/")) {
        return NextResponse.json(
          {
            error:
              "La sesión de soporte venció. Pedí una nueva autorización a la dueña.",
            motivo: "soporte_vencido",
          },
          { status: 401, headers: { "Cache-Control": "no-store" } },
        );
      }
      return NextResponse.redirect(new URL("/login?salida=1", request.url));
    }
  } catch {
    /* Si falla la consulta de soporte, la sesión normal sigue su curso. */
  }
  return null;
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const limitado = limitarPeticion(request);
  if (limitado) return limitado;

  // Las rutas públicas no necesitan sesión ni red.
  if (esRutaPublica(pathname)) {
    return NextResponse.next();
  }

  const config = leerConfiguracion();
  const hayCookie = hayCookieDeSesion(request);

  // Raíz sin cookie: landing pública, sin ir a Supabase.
  if (pathname === "/" && !hayCookie) {
    return NextResponse.redirect(new URL("/inicio", request.url));
  }

  if (!config) {
    // En desarrollo se permite el modo local para poder trabajar.
    if (process.env.NODE_ENV !== "production") {
      return NextResponse.next();
    }

    const login = new URL("/login", request.url);
    login.searchParams.set("config", "falta");
    return NextResponse.redirect(login);
  }

  // Sin cookie no puede haber sesión válida: evitamos una llamada de red.
  if (!hayCookie) {
    return NextResponse.redirect(
      new URL(rutaDeIngreso(pathname, search), request.url),
    );
  }

  // F-02: una sesión de soporte vencida no llega a ninguna pantalla ni API.
  const bloqueoSoporte = await verificarSesionSoporte(request);
  if (bloqueoSoporte) return bloqueoSoporte;

  // F1: no pagamos Auth en cada navegación.
  //  - JWT con más de 5 min de vida: alcanza con la cookie; la autoridad sobre
  //    los datos sigue siendo RLS y AuthGate valida la firma en el cliente.
  //  - Prefetch / RSC: sólo se saltean si la sesión todavía no venció. Un token
  //    vencido se valida igual (y redirige) para no servir un cascarón vacío.
  // Las APIs conservan siempre la validación remota.
  if (!pathname.startsWith("/api/")) {
    const esPrefetch = request.headers.get("next-router-prefetch") === "1";
    const esRsc = request.headers.get("RSC") === "1";
    const esDocumento =
      !esRsc &&
      (request.headers.get("sec-fetch-dest") ?? "document") !== "empty";
    const margen = sesionConMargen(request);

    // Navegación interna de la app (RSC/prefetch): no esperamos a Supabase,
    // pero sólo si la cookie todavía no venció. Si está vencida o no se puede
    // leer, se valida contra Auth y, si falla, no se sirve el shell privado.
    if (esPrefetch || esRsc || !esDocumento) {
      const vencimiento = expiracionSesion(request);
      const cookieVigente =
        vencimiento !== null && vencimiento > Date.now();
      if (cookieVigente) {
        return NextResponse.next();
      }
    }

    if (margen) {
      return NextResponse.next();
    }
  }

  // La cookie puede ser falsa o estar por vencer: se valida contra Supabase.
  const { autenticado, respuesta, demoro, falloRed } =
    await validarSesion(request);

  // F2: si falla la red y hay cookie vigente, dejamos abrir sólo rutas de
  // lectura/operación local. AuthGate exige además acceso cacheado y sesión
  // local no vencida. Las rutas sensibles siguen yendo a login.
  if ((demoro || falloRed) && !pathname.startsWith("/api/")) {
    const vencimiento = expiracionSesion(request);
    const cookieVigente =
      vencimiento !== null && vencimiento > Date.now();
    if (cookieVigente && esRutaOfflinePermitida(pathname)) {
      return respuesta;
    }
  }

  // Supabase Auth no respondió o rechazó la sesión.
  // En APIs devolvemos un error explícito y en pantallas mandamos al login.
  if (demoro || (falloRed && pathname.startsWith("/api/"))) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "No pudimos verificar la sesión. Reintentá en unos segundos." },
        {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    if (pathname === "/") {
      return NextResponse.redirect(new URL("/inicio", request.url));
    }

    return NextResponse.redirect(
      new URL(rutaDeIngreso(pathname, search), request.url),
    );
  }

  if (!autenticado) {
    // La raíz vuelve a la landing; el resto, al login.
    if (pathname === "/") {
      return NextResponse.redirect(new URL("/inicio", request.url));
    }
    return NextResponse.redirect(
      new URL(rutaDeIngreso(pathname, search), request.url),
    );
  }

  // `/` con sesión válida sigue siendo el dashboard.
  return respuesta;
}

export const config = {
  matcher: [
    /*
     * Todas las rutas excepto assets estáticos. Lo público se decide en
     * `esRutaPublica` para tener una única fuente de verdad.
     */
    "/((?!_next/static|_next/image|favicon\\.ico|icons/|sw\\.js|manifest\\.json|offline\\.html|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|map|woff|woff2|ttf|otf)$).*)",
  ],
};

import { createBrowserClient } from "@supabase/ssr";
import type {
  AuthError,
  Session,
  SupabaseClient,
  User,
} from "@supabase/supabase-js";

/**
 * Cliente de Supabase de CrediControl.
 *
 * Supabase es OPCIONAL: sin configuración la app funciona 100% local. Pero si
 * las variables están vacías o con placeholders NO se crea un cliente falso:
 * `isSupabaseConfigured()` devuelve `false` y `getSupabaseClient()` devuelve
 * `null`, para que la UI muestre el modo local en vez de fallar en silencio.
 */

const PLACEHOLDER = /placeholder|tu[-_]?proyecto|your[-_]?project|example|changeme|xxx+/i;

interface ConfiguracionSupabase {
  url: string;
  anonKey: string;
}

let clienteMemo: SupabaseClient | null = null;
let configMemo: ConfiguracionSupabase | null | undefined;

function leerConfiguracion(): ConfiguracionSupabase | null {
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

/** ¿Hay credenciales reales de Supabase en el entorno? */
export function isSupabaseConfigured(): boolean {
  if (configMemo === undefined) configMemo = leerConfiguracion();
  return configMemo !== null;
}

/**
 * Cliente compartido (memoizado) o `null` si Supabase no está configurado.
 * Devolver `null` es explícito: quien llame decide mostrar el modo local.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!clienteMemo) {
    const config = leerConfiguracion();
    if (!config) return null;
    configMemo = config;
    clienteMemo = createBrowserClient(config.url, config.anonKey);
  }
  return clienteMemo;
}

/**
 * Compatibilidad con código anterior: devuelve el cliente o lanza un error
 * claro. Para código nuevo, preferí `getSupabaseClient()` y manejá el `null`.
 */
export function createClient(): SupabaseClient {
  const cliente = getSupabaseClient();
  if (!cliente) {
    throw new Error(
      "Supabase no está configurado. Completá NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }
  return cliente;
}

/** Sesión activa, o `null` si no hay Supabase o no hay sesión. */
export async function getSupabaseSession(): Promise<Session | null> {
  const cliente = getSupabaseClient();
  if (!cliente) return null;

  try {
    const { data, error } = await cliente.auth.getSession();
    if (error) return null;
    return data.session;
  } catch {
    return null;
  }
}

/**
 * Igual que `getSupabaseSession` pero con un límite de tiempo.
 *
 * Si el navegador está sin red o Supabase no responde, la UI no puede quedar
 * colgada en "Revisando la sesión…": devolvemos `null` y que decida el llamador.
 */
export async function getSupabaseSessionConTiempo(
  ms = 5000,
): Promise<Session | null> {
  const cliente = getSupabaseClient();
  if (!cliente) return null;

  let temporizador: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      getSupabaseSession(),
      new Promise<null>((resolver) => {
        temporizador = setTimeout(() => resolver(null), ms);
      }),
    ]);
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }
}

/**
 * ¿El navegador tiene la cookie de sesión de Supabase?
 *
 * Sirve como señal rápida y offline: el middleware usa la misma regla del lado
 * del servidor. No valida el token (eso lo hace RLS); solo evita expulsar a
 * alguien que ya inició sesión cuando la red todavía no respondió.
 *
 * Incluye las cookies trozadas que usa @supabase/ssr (`...-auth-token.0`, etc.).
 */
/**
 * Usuario validado por Supabase (firma del JWT), con límite de tiempo.
 *
 * A diferencia de `getSession`, `getUser` consulta al servidor y no acepta una
 * cookie/localStorage falsos. Es la comprobación que usa AuthGate.
 *
 * F2: además del usuario, se distingue `red`/`timeout` de una sesión
 * explícitamente inexistente. Sólo esos dos casos habilitan el fallback local.
 */
export type EstadoUsuarioSesion = "ok" | "sin_sesion" | "red" | "timeout";

export interface ResultadoUsuarioSesion {
  usuario: User | null;
  estado: EstadoUsuarioSesion;
}

function esErrorDeRed(error: AuthError | null): boolean {
  if (!error) return false;
  const estado = (error as { status?: number | null }).status;
  const mensaje = (error.message ?? "").toLowerCase();
  return (
    estado === 0 ||
    error.name === "AuthRetryableFetchError" ||
    mensaje.includes("failed to fetch") ||
    mensaje.includes("fetch failed") ||
    mensaje.includes("network") ||
    mensaje.includes("internet") ||
    mensaje.includes("offline") ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  );
}

export async function getSupabaseUserConEstado(
  ms = 5000,
): Promise<ResultadoUsuarioSesion> {
  const cliente = getSupabaseClient();
  if (!cliente) return { usuario: null, estado: "sin_sesion" };

  let temporizador: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      cliente.auth.getUser().then(({ data, error }) => {
        if (data.user && !error) {
          return { usuario: data.user, estado: "ok" as const };
        }
        if (error && esErrorDeRed(error)) {
          return { usuario: null, estado: "red" as const };
        }
        return { usuario: null, estado: "sin_sesion" as const };
      }),
      new Promise<ResultadoUsuarioSesion>((resolver) => {
        temporizador = setTimeout(
          () => resolver({ usuario: null, estado: "timeout" }),
          ms,
        );
      }),
    ]);
  } catch {
    return { usuario: null, estado: "red" };
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }
}

export async function getSupabaseUserConTiempo(
  ms = 5000,
): Promise<User | null> {
  return (await getSupabaseUserConEstado(ms)).usuario;
}

function mensajeDeError(error: AuthError): string {
  const codigo = (error.code ?? "").toLowerCase();
  const mensaje = error.message.toLowerCase();

  if (
    codigo.includes("invalid_credentials") ||
    mensaje.includes("invalid login credentials")
  ) {
    return "Email o contraseña incorrectos.";
  }
  if (
    codigo.includes("email_not_confirmed") ||
    mensaje.includes("email not confirmed")
  ) {
    return "Confirmá tu correo antes de entrar.";
  }
  if (
    codigo.includes("user_already_exists") ||
    mensaje.includes("already registered") ||
    mensaje.includes("already been registered")
  ) {
    return "Esa cuenta ya existe. Probá iniciar sesión.";
  }
  if (
    codigo.includes("weak_password") ||
    mensaje.includes("password should be at least")
  ) {
    return "La contraseña es muy corta (mínimo 6 caracteres).";
  }
  if (codigo.includes("signup_disabled")) {
    return "El registro está desactivado en este proyecto de Supabase.";
  }
  return "No pudimos conectar con Supabase. Revisá la configuración.";
}

export interface ResultadoAuth {
  ok: boolean;
  error?: string;
  /** Para registro: true si Supabase pide confirmar el correo. */
  requiereConfirmacion?: boolean;
}

/** Inicia sesión con email y contraseña. */
export async function iniciarSesion(
  email: string,
  password: string,
): Promise<ResultadoAuth> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return {
      ok: false,
      error:
        "Supabase no está configurado. La app sigue funcionando en modo local.",
    };
  }

  try {
    const { error } = await cliente.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: mensajeDeError(error) };
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "No pudimos conectar con Supabase. Revisá la configuración.",
    };
  }
}

/** Crea una cuenta nueva (el nombre queda en los metadatos del perfil). */
export async function registrarCuenta(
  email: string,
  password: string,
  nombre?: string,
): Promise<ResultadoAuth> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return {
      ok: false,
      error:
        "Supabase no está configurado. La app sigue funcionando en modo local.",
    };
  }

  try {
    const { data, error } = await cliente.auth.signUp({
      email,
      password,
      options: { data: { nombre: nombre ?? "" } },
    });
    if (error) return { ok: false, error: mensajeDeError(error) };
    return { ok: true, requiereConfirmacion: !data.session };
  } catch {
    return {
      ok: false,
      error: "No pudimos conectar con Supabase. Revisá la configuración.",
    };
  }
}

/** Cierra la sesión de Supabase (los datos locales no se tocan). */
export async function cerrarSesion(): Promise<void> {
  const cliente = getSupabaseClient();
  if (!cliente) return;
  try {
    await cliente.auth.signOut();
  } catch {
    // Sin red no hay nada que cerrar en el servidor; la sesión local se limpia igual.
  }
}

export interface ResultadoOAuth {
  ok: boolean;
  error?: string;
}

/**
 * Inicia sesión con Google y vuelve a `destino` (ruta interna).
 *
 * Si Supabase no está configurado devuelve un error legible en vez de redirigir
 * a una pantalla rota. Cuando funciona, el navegador se va a Google y esta
 * promesa no vuelve a resolver.
 */
export async function iniciarSesionConGoogle(
  destino = "/",
): Promise<ResultadoOAuth> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return {
      ok: false,
      error:
        "Supabase no está configurado en esta instalación. No se puede iniciar sesión.",
    };
  }

  try {
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(
      destino,
    )}`;

    const { error } = await cliente.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, queryParams: { prompt: "select_account" } },
    });

    if (error) {
      const mensaje = error.message.toLowerCase();
      if (mensaje.includes("provider is not enabled")) {
        return {
          ok: false,
          error:
            "El ingreso con Google no está habilitado en Supabase (Authentication → Providers → Google).",
        };
      }
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No pudimos conectar con Google.",
    };
  }
}

"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cloud,
  HardDrive,
  LockKeyhole,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
} from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { sincronizarUnaVez } from "@/lib/backgroundSync";
import { destinoDeIngreso, moduloDe, moduloDeNext } from "@/lib/authRoutes";
import { MARCA } from "@/lib/marca";
import { normalizarCodigoReferidoNegocio } from "@/lib/referidoNegocio";
import {
  guardarPuente,
  leerPuenteDesdeBusqueda,
  limpiarAvisoTurnos,
  limpiarPuenteTodo,
} from "@/lib/puenteTurnos";
import {
  destinoConOrigenTurnos,
  origenDeBusqueda,
  urlTurnosDesdeControl,
} from "@/lib/turnosContexto";
import { cerrarSesionCompleta } from "@/lib/sesionSalida";
import { redirigirUnaVez } from "@/lib/ingreso";
import {
  getSupabaseClient,
  getSupabaseSessionConTiempo,
  isSupabaseConfigured,
} from "@/lib/supabase/client";

const BENEFICIOS = [
  {
    icon: Cloud,
    titulo: "Se guarda en tu cuenta",
    detalle:
      "Cada cliente, venta, cuota y cobro se sincroniza con tu cuenta de Google.",
  },
  {
    icon: Smartphone,
    titulo: "Abrila desde cualquier equipo",
    detalle:
      "Entrá desde tu teléfono o computadora con la misma cuenta y seguí donde quedaste.",
  },
  {
    icon: LockKeyhole,
    titulo: "Solo vos la ves",
    detalle:
      "Tu libreta está separada de las demás cuentas. Nadie más ve tus datos.",
  },
  {
    icon: HardDrive,
    titulo: "También funciona sin internet",
    detalle:
      "Los cambios se guardan en el dispositivo y se suben cuando vuelve la conexión.",
  },
];

const TARJETA_ACCESO =
  "rounded-[26px] border border-line bg-surface shadow-[8px_8px_0_rgb(var(--accent)/0.18)]";

function LogoGoogle({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/** Traduce los errores de OAuth a algo que se entienda sin saber qué es OAuth. */
function mensajeHumano(
  codigo: string | null | undefined,
  detalle?: string | null,
): string {
  const texto = `${codigo ?? ""} ${detalle ?? ""}`.toLowerCase();

  if (texto.includes("access_denied")) {
    return "Cancelaste el ingreso con Google. Podés intentar de nuevo cuando quieras.";
  }
  if (
    texto.includes("provider is not enabled") ||
    texto.includes("provider_not_enabled") ||
    texto.includes("unsupported provider")
  ) {
    return "El ingreso con Google no está habilitado en Supabase. Revisá Authentication → Providers → Google.";
  }
  if (texto.includes("redirect_uri_mismatch")) {
    return "Google rechazó la URL de regreso. Revisá la URL autorizada en Google Cloud y en Supabase.";
  }
  if (
    texto.includes("code verifier") ||
    texto.includes("invalid flow state") ||
    texto.includes("exchange") ||
    texto.includes("bad_code_verifier")
  ) {
    return "El ingreso se interrumpió. Probá de nuevo desde este mismo navegador.";
  }
  if (texto.includes("rate limit") || texto.includes("too many")) {
    return "Hubo demasiados intentos seguidos. Esperá un minuto y probá otra vez.";
  }
  if (texto.includes("network") || texto.includes("fetch")) {
    return "No pudimos conectar con Google. Revisá tu conexión a internet.";
  }
  return "No pudimos completar el ingreso con Google. Probá de nuevo en unos segundos.";
}

export default function LoginPage() {
  const { toast } = useToast();
  const configurado = isSupabaseConfigured();

  const [destino, setDestino] = useState("/");
  const [emailSesion, setEmailSesion] = useState<string | null | undefined>(
    configurado ? undefined : null,
  );
  const [procesando, setProcesando] = useState(false);
  const [website, setWebsite] = useState("");
  const [error, setError] = useState("");
  const [detalleTecnico, setDetalleTecnico] = useState("");
  /**
   * `?salida=1` lo pone el cierre de sesión. Sirve para que este login NO
   * rebote a la app si quedó una cookie vieja de la PWA: la persona ve el
   * formulario y elige con qué cuenta entrar.
   */
  const [salidaForzada, setSalidaForzada] = useState(false);
  /** `true` si la URL trae un puente válido de GADU Turnos. */
  const [desdeTurnos, setDesdeTurnos] = useState(false);
  /** `true` solo si el puente trae datos concretos para prellenar el alta. */
  const [prellenadoTurnos, setPrellenadoTurnos] = useState(false);
  /** Enlace a registro con el destino, el origen y el referido de esta visita. */
  const [registroHref, setRegistroHref] = useState("/registro");

  // Lee el destino y los errores que devuelve el callback de OAuth.
  useEffect(() => {
    const parametros = new URLSearchParams(window.location.search);
    const next = parametros.get("next");

    // Puente con GADU Turnos: `modulo=landing|catalogo` (también embebido en
    // `next`, cuando el middleware movió un deep link privado).
    const modulo = moduloDe(parametros.get("modulo")) ?? moduloDeNext(next);
    const origen =
      origenDeBusqueda(window.location.search) ?? origenDeBusqueda(next);
    const puente = leerPuenteDesdeBusqueda(window.location.search, next);
    const esTurnos = origen === "turnos" || Boolean(puente);
    const destinoBase = destinoDeIngreso(next, modulo);

    // El destino conserva `origen=turnos` solo para la landing (/mi-pagina).
    // Nunca agrega negocio/tel: el puente sigue viviendo en sessionStorage.
    setDestino(
      destinoConOrigenTurnos(
        destinoBase,
        esTurnos ? "turnos" : null,
      ),
    );
    const registroParams = new URLSearchParams();
    const origenRegistro = origen ?? (esTurnos ? "turnos" : null);
    if (origenRegistro) registroParams.set("origen", origenRegistro);
    if (destinoBase !== "/") registroParams.set("next", destinoBase);
    const ref = normalizarCodigoReferidoNegocio(parametros.get("ref"));
    if (ref) registroParams.set("ref", ref);
    const registroQuery = registroParams.toString();
    setRegistroHref(registroQuery ? `/registro?${registroQuery}` : "/registro");
    setSalidaForzada(parametros.get("salida") === "1");

    // El prellenado se guarda ANTES de ir a Google: el redirect es una
    // navegación completa. Por `next` sólo viaja el destino; `negocio`/`tel`
    // quedan en este dispositivo (nunca en la URL del callback).
    //
    // Limpiamos restos viejos antes de guardar el nuevo puente. No se limpia
    // al iniciar OAuth: eso borraría justo el prellenado que acabamos de leer.
    limpiarPuenteTodo();
    if (puente) {
      guardarPuente({ ...puente, modulo: puente.modulo ?? modulo });
    }
    setPrellenadoTurnos(Boolean(puente?.negocio || puente?.tel));
    setDesdeTurnos(esTurnos);

    const codigo = parametros.get("error");
    const detalle =
      parametros.get("error_description") ?? parametros.get("detalle");
    const configFalta = parametros.get("config");

    if (codigo) {
      setError(mensajeHumano(codigo, detalle));
      if (detalle) setDetalleTecnico(detalle);
    } else if (configFalta === "falta") {
      setError(
        "Esta instalación no tiene configuradas las claves de Supabase, así que no se puede iniciar sesión.",
      );
    }
  }, []);

  // Si ya hay sesión, entra directo a la libreta.
  useEffect(() => {
    if (!configurado) return;

    let activo = true;

    const cliente = getSupabaseClient();

    getSupabaseSessionConTiempo(5000).then((sesion) => {
      if (!activo) return;
      if (sesion?.user) {
        setEmailSesion(sesion.user.email ?? "");
        return;
      }
      setEmailSesion(null);
    });

    const suscripcion = cliente?.auth.onAuthStateChange((_evento, sesion) => {
      if (activo) setEmailSesion(sesion?.user?.email ?? null);
    });

    return () => {
      activo = false;
      suscripcion?.data.subscription.unsubscribe();
    };
  }, [configurado]);

  useEffect(() => {
    // Con `?salida=1` no rebotamos: venimos de cerrar sesión a propósito.
    // Se revisa la URL además del estado para que no haya carrera con la
    // lectura asíncrona de la sesión en la PWA.
    const esSalida =
      salidaForzada ||
      (typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).get("salida") === "1");
    if (!emailSesion || esSalida) return;
    redirigirUnaVez(destino);
  }, [emailSesion, destino, salidaForzada]);

  const iniciarConGoogle = useCallback(async () => {
    // Honeypot: una persona real nunca completa este campo oculto. Un bot que
    // lo completa recibe un error genérico y no inicia el flujo.
    if (website.trim()) {
      setError("No pudimos completar el ingreso. Probá de nuevo en unos segundos.");
      return;
    }

    const cliente = getSupabaseClient();
    if (!cliente) {
      setError(
        "Supabase no está configurado en esta instalación. No se puede iniciar sesión.",
      );
      return;
    }

    setProcesando(true);
    setError("");

    // Calcular el destino síncronamente desde la URL actual para evitar race conditions
    // con el estado `destino` (que se llena en un useEffect posterior).
    const parametros = new URLSearchParams(window.location.search);
    const next = parametros.get("next");
    const modulo = moduloDe(parametros.get("modulo")) ?? moduloDeNext(next);
    const origen =
      origenDeBusqueda(window.location.search) ?? origenDeBusqueda(next);
    const puente = leerPuenteDesdeBusqueda(window.location.search, next);
    const esTurnos = origen === "turnos" || Boolean(puente);
    const destinoSync = destinoConOrigenTurnos(
      destinoDeIngreso(next, modulo),
      esTurnos ? "turnos" : null,
    );

    try {
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(
        destinoSync,
      )}`;

      const { error: fallo } = await cliente.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: { prompt: "select_account" },
        },
      });

      if (fallo) {
        setProcesando(false);
        setError(mensajeHumano(fallo.code, fallo.message));
        setDetalleTecnico(fallo.message);
      }
      // Si no hubo error, Supabase redirige a Google y esta página se va.
    } catch (excepcion) {
      setProcesando(false);
      const mensaje =
        excepcion instanceof Error ? excepcion.message : "Error desconocido";
      setError(mensajeHumano(null, mensaje));
      setDetalleTecnico(mensaje);
    }
  }, [website]);

  const sincronizar = useCallback(async () => {
    setProcesando(true);
    try {
      const resultado = await sincronizarUnaVez({ force: true });
      const conError = resultado.failedCount > 0 || !resultado.pullOk;
      const subida = `${resultado.successCount} ${
        resultado.successCount === 1 ? "cambio subido" : "cambios subidos"
      }${resultado.failedCount > 0 ? ` · ${resultado.failedCount} con error` : ""}`;
      toast({
        title: conError ? "Sincronización incompleta" : "Sincronización terminada",
        description: conError
          ? `${subida} · no se pudieron bajar los últimos datos de la nube.`
          : `${subida}.`,
        tone: conError ? "error" : "success",
      });
    } catch {
      toast({
        title: "No pudimos sincronizar",
        description: "Revisá tu conexión e intentá de nuevo.",
        tone: "error",
      });
    } finally {
      setProcesando(false);
    }
  }, [toast]);

  const salir = useCallback(async () => {
    setProcesando(true);
    // Cambio de cuenta: la intención del puente de Turnos no debe heredarse.
    limpiarPuenteTodo();
    limpiarAvisoTurnos();
    // signOut remoto con tope + limpieza local + recarga en /login?salida=1.
    await cerrarSesionCompleta();
  }, []);

  const sesionActiva = Boolean(emailSesion) && !salidaForzada;

  return (
    <div className="relative isolate mx-auto w-full max-w-[1180px] pb-4 pt-2 sm:pt-4">
      {/* Fondo editorial: arco de marca, estático y sin capturar eventos. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-10 -z-10 hidden h-[420px] w-[420px] rounded-full border-[44px] border-accent/10 lg:block"
      />

      <header className="border-b border-line pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/inicio"
            className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-md px-1"
          >
            <LogoGadu alt="" className="h-9 w-auto" />
            <span className="font-display text-lg font-semibold tracking-tight text-ink">
              GADU Control
            </span>
          </Link>
          <span className="inline-flex items-center gap-1.5 text-[0.68rem] font-bold uppercase tracking-[0.16em] text-ink-3">
            <ShieldCheck aria-hidden="true" className="h-4 w-4 text-accent" />
            Acceso seguro con Google
          </span>
        </div>
      </header>

      <section className="mt-9 lg:mt-14">
        <p className="flex items-center gap-2.5 text-[0.7rem] font-bold uppercase tracking-[0.18em] text-accent">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
          Tu libreta de cobros
        </p>
        <h1 className="mt-4 max-w-[820px] font-display text-[clamp(2.8rem,5.8vw,4.9rem)] font-semibold leading-[0.94] tracking-[-0.045em] text-ink">
          Tu libreta,{" "}
          <span className="block text-accent">siempre con vos.</span>
        </h1>
        <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-end lg:gap-12">
          <p className="max-w-[620px] text-[1.03rem] leading-[1.65] text-ink-2 sm:text-[1.12rem]">
            Para usarla, entrá con tu cuenta de Google. Es la única forma de
            acceder: así tus clientes, ventas y cobros quedan guardados en tu
            cuenta y no en el navegador de turno.
          </p>
          <p className="text-sm text-ink-2 lg:justify-self-end">
            ¿Es tu primera vez?{" "}
            <Link
              href={registroHref}
              className="font-bold text-accent underline decoration-accent/35 underline-offset-4 transition-colors hover:decoration-accent"
            >
              Creá tu cuenta gratis
            </Link>
          </p>
        </div>
      </section>

      {desdeTurnos ? (
        <p
          role="status"
          className="mt-6 max-w-prose rounded-[14px] border border-accent/25 bg-accent-soft/60 px-4 py-3 text-sm leading-relaxed text-ink-2"
        >
          {prellenadoTurnos
            ? "Llegaste desde GADU Turnos. Vamos a prellenar los datos de tu comercio para que no tengas que escribirlos de nuevo."
            : "Llegaste desde GADU Turnos. Entrá con tu cuenta de Google para seguir en GADU Control."}
          {MARCA.turnosUrl ? (
            <>
              {" "}
              <a
                href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
                className="font-semibold underline underline-offset-4"
              >
                Volver a GADU Turnos
              </a>
            </>
          ) : null}
        </p>
      ) : null}

      {salidaForzada ? (
        <p
          role="status"
          className="mt-6 max-w-prose rounded-[14px] border border-accent/25 bg-accent-soft/60 px-4 py-3 text-sm leading-relaxed text-ink-2"
        >
          Cerraste sesión en este dispositivo. Si querés, entrá con otra cuenta
          de Google.
        </p>
      ) : null}

      <div className="mt-9 grid gap-6 lg:mt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,430px)] lg:items-start lg:gap-12">
        <Card className="order-2 rounded-[24px] border-line bg-surface/80 lg:order-1">
          <div className="space-y-5 p-5 sm:p-7">
            <div className="flex items-center gap-3">
              <h2 className="font-display text-[1.9rem] font-semibold leading-none tracking-[-0.025em] text-ink">
                Qué te da la cuenta
              </h2>
              <span aria-hidden="true" className="h-px flex-1 bg-line" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {BENEFICIOS.map(({ icon: Icono, titulo, detalle }) => (
                <div key={titulo} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-accent-soft text-accent">
                    <Icono
                      className="h-4 w-4"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </span>
                  <div>
                    <p className="font-semibold text-ink">{titulo}</p>
                    <p className="text-sm text-ink-2">{detalle}</p>
                  </div>
                </div>
              ))}
            </div>

            <hr className="rule" />

            <div className="flex items-start gap-3 rounded-[16px] border border-accent/25 bg-accent-soft/60 p-4">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                strokeWidth={2}
                aria-hidden="true"
              />
              <p className="text-sm text-ink-2">
                <span className="font-semibold text-ink">
                  ¿Ya cargaste datos de prueba sin cuenta?
                </span>{" "}
                No se pierden: en tu primer ingreso se importan solos a tu
                cuenta y se suben a la nube. Entrá con la cuenta de Google que
                querés usar siempre: la importación se hace una sola vez.
              </p>
            </div>
          </div>
        </Card>

        <div className="order-1 space-y-4 lg:sticky lg:top-6 lg:order-2">
          {!configurado ? (
            <Card className={TARJETA_ACCESO}>
              <div className="space-y-5 p-5 sm:p-7">
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className="h-5 w-5 text-amber"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <h2 className="font-display text-[1.75rem] font-semibold leading-tight tracking-[-0.025em] text-ink">
                    Falta configurar Supabase
                  </h2>
                </div>

                <p className="text-sm text-ink-2">
                  Esta copia de la app no tiene las claves de Supabase, por eso
                  no puede iniciar sesión con Google y queda cerrada.
                </p>
                <p className="text-sm text-ink-2">
                  Configurá <code>NEXT_PUBLIC_SUPABASE_URL</code> y{" "}
                  <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> en el entorno y
                  volvé a desplegar. Los pasos están en el archivo{" "}
                  <code>AUTENTICACION-GOOGLE.md</code> del proyecto.
                </p>

                <Button
                  type="button"
                  fullWidth
                  disabled
                  iconLeft={<LogoGoogle />}
                >
                  Continuar con Google
                </Button>
              </div>
            </Card>
          ) : sesionActiva ? (
            <Card className={TARJETA_ACCESO}>
              <div className="space-y-5 p-5 sm:p-7">
                <div className="flex items-center gap-2">
                  <CheckCircle2
                    className="h-5 w-5 text-accent"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <h2 className="font-display text-[1.75rem] font-semibold leading-tight tracking-[-0.025em] text-ink">
                    Ya iniciaste sesión
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="accent">Sesión de Google</Badge>
                  <span className="break-words text-sm text-ink-2">
                    {emailSesion}
                  </span>
                </div>

                <div
                  role="status"
                  aria-label="Abriendo tu libreta"
                  className="flex flex-col items-center gap-2 py-1"
                >
                  <LogoGadu alt="" className="h-9 w-auto animate-pulse-subtle" />
                  <span className="font-display text-base font-semibold tracking-tight text-ink">
                    GADU Control
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    onClick={() => redirigirUnaVez(destino)}
                    className="gap-2"
                  >
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    Abrir mi libreta
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={sincronizar}
                    loading={procesando}
                    className="gap-2"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Sincronizar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={salir}
                    disabled={procesando}
                    className="gap-2 text-danger"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Cerrar sesión
                  </Button>
                </div>
              </div>
            </Card>
          ) : (
            <Card className={TARJETA_ACCESO}>
              <div className="space-y-5 p-5 sm:p-7">
                <div className="space-y-2">
                  <p className="text-[0.68rem] font-bold uppercase tracking-[0.18em] text-accent">
                    Acceso a tu libreta
                  </p>
                  <h2 className="font-display text-[2.05rem] font-semibold leading-none tracking-[-0.03em] text-ink">
                    Entrá con Google
                  </h2>
                  <p className="text-sm text-ink-2">
                    Sin contraseñas. Tu cuenta de Google es la llave de tu
                    libreta.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  fullWidth
                  loading={procesando}
                  onClick={iniciarConGoogle}
                  className="gap-3 border-line-strong bg-paper text-ink hover:border-accent hover:bg-accent-soft/45"
                  iconLeft={
                    procesando ? undefined : <LogoGoogle className="h-5 w-5" />
                  }
                >
                  Continuar con Google
                </Button>

                {/* Honeypot anti-bots: display:none, sin foco y sin autocompletado. */}
                <div
                  aria-hidden="true"
                  style={{ display: "none" }}
                  className="hidden"
                >
                  <label htmlFor="login-website">No completar este campo</label>
                  <input
                    id="login-website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(evento) => setWebsite(evento.target.value)}
                  />
                </div>

                {error ? (
                  <div
                    role="alert"
                    className="space-y-2 rounded-md border border-danger/40 bg-danger-soft/50 px-3 py-2 text-sm text-danger"
                  >
                    <p className="flex items-start gap-2">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      <span>{error}</span>
                    </p>
                    {detalleTecnico ? (
                      <details className="pl-6 text-xs text-danger/80">
                        <summary className="cursor-pointer">
                          Ver detalle técnico
                        </summary>
                        <p className="mt-1 break-words">{detalleTecnico}</p>
                      </details>
                    ) : null}
                  </div>
                ) : null}

                <div className="space-y-3 border-t border-line pt-4">
                  <p className="flex items-start gap-2 text-sm text-ink-3">
                    <ShieldCheck
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    Solo pedimos tu nombre y correo para identificar tu libreta.
                    No publicamos nada en tu cuenta.
                  </p>
                  <p className="flex items-start gap-2 text-sm text-ink-3">
                    <Users
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    Si trabajás con otra persona, cada una entra con su propia
                    cuenta de Google y ve solo su libreta.
                  </p>
                </div>
              </div>
            </Card>
          )}

          <p className="text-center text-xs text-ink-3">
            Al continuar aceptás los{" "}
            <Link
              href="/terminos"
              className="font-semibold text-accent underline-offset-4 hover:underline"
            >
              Términos y condiciones
            </Link>
            , el{" "}
            <Link
              href="/privacidad"
              className="font-semibold text-accent underline-offset-4 hover:underline"
            >
              Aviso de privacidad
            </Link>{" "}
            y la{" "}
            <Link
              href="/cookies"
              className="font-semibold text-accent underline-offset-4 hover:underline"
            >
              Política de cookies
            </Link>
            .{" "}
            <Link
              href="/aviso-legal"
              className="underline-offset-4 hover:underline"
            >
              Aviso legal
            </Link>
            .
          </p>
        </div>
      </div>
    </div>
  );
}

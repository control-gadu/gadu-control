"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Check, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { destinoDeIngreso } from "@/lib/authRoutes";
import { PLAN_FREEMIUM } from "@/lib/planesComerciales";
import {
  EQUIPOS,
  RUBROS,
  SOLICITUD_TRABAJOS_MAX,
  SOLICITUD_RUBRO_OTRO_MAX,
  SOLICITUD_VACIA,
  TRABAJOS,
  guardarBorrador,
  leerBorrador,
  limpiarBorrador,
  normalizarWhatsapp,
  validarSolicitud,
  type CampoSolicitud,
  type DatosSolicitud,
  type TrabajoSolicitud,
} from "@/lib/solicitudAcceso";
import { registrarSolicitudNube } from "@/lib/solicitudAccesoNube";
import {
  guardarCodigoReferidoNegocio,
  normalizarCodigoReferidoNegocio,
} from "@/lib/referidoNegocio";
import { rutaConOrigen, type OrigenGadu } from "@/lib/turnosContexto";
import {
  getSupabaseSession,
  iniciarSesionConGoogle,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const TARJETA_FORM =
  "rounded-[26px] border border-line bg-surface shadow-[8px_8px_0_rgb(var(--accent)/0.16)]";

/**
 * Formulario previo al registro con Google (filtro de interesados).
 *
 * - Pide lo mínimo para filtrar y preparar la cuenta; el botón de continuar
 *   queda deshabilitado hasta que la solicitud sea válida y la persona acepte
 *   el Plan Freemium y sus topes.
 * - Guarda un borrador en `localStorage` (sin el consentimiento) y lo intenta
 *   registrar en Supabase por RPC. Si la Fase 75 no está aplicada, el flujo
 *   sigue igual y el onboarding prellena nombre y teléfono.
 * - No toca el login de cuentas existentes ni el flujo de invitaciones.
 */
export function SolicitudAccesoForm({
  origen = null,
  next = null,
  referido = null,
}: {
  origen?: OrigenGadu | null;
  next?: string | null;
  referido?: string | null;
} = {}) {
  const [datos, setDatos] = React.useState<DatosSolicitud>(SOLICITUD_VACIA);
  const [tocado, setTocado] = React.useState<
    Partial<Record<CampoSolicitud, boolean>>
  >({});
  const [intento, setIntento] = React.useState(false);
  const [hidratado, setHidratado] = React.useState(false);
  const [enviando, setEnviando] = React.useState(false);
  const [errorGeneral, setErrorGeneral] = React.useState<string | null>(null);
  const [sesionActiva, setSesionActiva] = React.useState(false);
  const [referidoActivo, setReferidoActivo] = React.useState<string | null>(
    referido,
  );
  /** Honeypot: si un bot lo completa, no registramos el lead. */
  const [trampa, setTrampa] = React.useState("");
  const formRef = React.useRef<HTMLFormElement>(null);

  const configurado = isSupabaseConfigured();
  const validacion = React.useMemo(() => validarSolicitud(datos), [datos]);
  const nextSeguro = React.useMemo(() => {
    const destino = destinoDeIngreso(next);
    return destino === "/" ? null : destino;
  }, [next]);
  const destinoIngreso = React.useMemo(() => {
    const base = nextSeguro ?? "/";
    return origen ? (rutaConOrigen(base, origen) ?? base) : base;
  }, [nextSeguro, origen]);
  const loginHref = React.useMemo(() => {
    const parametros = new URLSearchParams();
    if (origen) parametros.set("origen", origen);
    if (nextSeguro) parametros.set("next", nextSeguro);
    if (referidoActivo) parametros.set("ref", referidoActivo);
    const busqueda = parametros.toString();
    return busqueda ? `/login?${busqueda}` : "/login";
  }, [origen, nextSeguro, referidoActivo]);

  // 1. Recuperar borrador (nunca el consentimiento).
  React.useEffect(() => {
    const borrador = leerBorrador();
    if (borrador) {
      setDatos({
        nombre: borrador.nombre,
        whatsapp: borrador.whatsapp,
        negocioNombre: borrador.negocioNombre,
        rubro: borrador.rubro,
        rubroOtro: borrador.rubroOtro,
        equipo: borrador.equipo,
        trabajoActual: borrador.trabajoActual,
        aceptaPrueba: false,
      });
    }
    setHidratado(true);
  }, []);

  // Atribución de referido de negocio: primer toque, 60 días.
  React.useEffect(() => {
    const refUrl =
      typeof window === "undefined"
        ? null
        : new URLSearchParams(window.location.search).get("ref");
    const ref = normalizarCodigoReferidoNegocio(referido ?? refUrl);
    guardarCodigoReferidoNegocio(ref);
    setReferidoActivo(ref);
  }, [referido]);

  // 2. Persistir el borrador mientras se completa.
  React.useEffect(() => {
    if (!hidratado) return;
    const hayAlgo = Boolean(
      datos.nombre ||
        datos.whatsapp ||
        datos.negocioNombre ||
        datos.rubro ||
        datos.rubroOtro ||
        datos.equipo ||
        datos.trabajoActual.length > 0,
    );
    if (!hayAlgo) {
      limpiarBorrador();
      return;
    }
    guardarBorrador(datos);
  }, [datos, hidratado]);

  // 3. Si ya hay sesión, no forzamos el formulario.
  React.useEffect(() => {
    let activo = true;
    void getSupabaseSession().then((sesion) => {
      if (activo) setSesionActiva(Boolean(sesion?.user));
    });
    return () => {
      activo = false;
    };
  }, []);

  function marcar(campo: CampoSolicitud) {
    setTocado((actual) =>
      actual[campo] ? actual : { ...actual, [campo]: true },
    );
  }

  function cambiar<K extends keyof DatosSolicitud>(
    campo: K,
    valor: DatosSolicitud[K],
  ) {
    setDatos((actual) => ({ ...actual, [campo]: valor }));
    setErrorGeneral(null);
  }

  function errorDe(campo: CampoSolicitud): string | undefined {
    if (!tocado[campo] && !intento) return undefined;
    return validacion.errores[campo];
  }

  function alternarTrabajo(id: TrabajoSolicitud) {
    setDatos((actual) => {
      const activo = actual.trabajoActual.includes(id);
      const siguiente = activo
        ? actual.trabajoActual.filter((item) => item !== id)
        : [...actual.trabajoActual, id].slice(0, SOLICITUD_TRABAJOS_MAX);
      return { ...actual, trabajoActual: siguiente };
    });
    marcar("trabajoActual");
  }

  async function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;

    setIntento(true);
    setErrorGeneral(null);

    if (!validacion.ok) {
      requestAnimationFrame(() => {
        formRef.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus();
      });
      return;
    }

    setEnviando(true);
    guardarBorrador(datos);

    // Best-effort: si la Fase 75 no está aplicada, seguimos igual. Tope de 4 s
    // para que un Supabase lento no frene el ingreso con Google.
    if (trampa.trim().length === 0) {
      const enNube = await Promise.race([
        registrarSolicitudNube(datos),
        new Promise<Awaited<ReturnType<typeof registrarSolicitudNube>>>(
          (resolver) =>
            setTimeout(() => resolver({ ok: false, motivo: "timeout" }), 4000),
        ),
      ]);
      if (enNube.ok && enNube.id) guardarBorrador(datos, enNube.id);
    }

    const auth = await iniciarSesionConGoogle(destinoIngreso);
    if (!auth.ok) {
      setErrorGeneral(
        auth.error ??
          "No pudimos abrir el ingreso con Google. Probá de nuevo en unos segundos.",
      );
      setEnviando(false);
    }
  }

  if (!configurado) {
    return (
      <Card className={TARJETA_FORM}>
        <div className="space-y-4 p-5 sm:p-8">
          <h2 className="font-display text-title text-ink">
            Falta configurar Supabase
          </h2>
          <p className="text-sm text-ink-2">
            Esta copia de la app no tiene las claves de Supabase, así que no
            puede crear cuentas ni iniciar sesión con Google. Configurá
            <code className="mx-1">NEXT_PUBLIC_SUPABASE_URL</code> y
            <code className="mx-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
          </p>
        </div>
      </Card>
    );
  }

  if (sesionActiva) {
    return (
      <Card className={TARJETA_FORM}>
        <div className="space-y-4 p-5 sm:p-8">
          <h2 className="font-display text-title text-ink">
            Ya iniciaste sesión
          </h2>
          <p className="text-sm text-ink-2">
            Esta cuenta ya está abierta en el dispositivo. Podés entrar directo
            a tu libreta; si querés usar otra cuenta, cerrá sesión primero.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Link
              href={destinoIngreso}
              className="focus-ring inline-flex min-h-[44px] items-center rounded-md bg-accent px-4 text-sm font-semibold text-surface hover:bg-accent-ink"
            >
              Ir a mi libreta
            </Link>
            <Link
              href={loginHref}
              className="focus-ring inline-flex min-h-[44px] items-center rounded-md border border-line-strong px-4 text-sm font-semibold text-ink hover:bg-surface-2"
            >
              Ir al ingreso
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className={TARJETA_FORM}>
      <form
        ref={formRef}
        noValidate
        onSubmit={enviar}
        aria-busy={enviando || undefined}
        className="space-y-6 p-5 sm:p-8"
      >
        <header className="space-y-2">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.18em] text-accent">
            Contanos lo básico
          </p>
          <h2 className="font-display text-[2.15rem] font-semibold leading-none tracking-[-0.03em] text-ink">
            Tus datos
          </h2>
          <p className="text-sm text-ink-2">
            Cinco datos para preparar tu cuenta y entender tu negocio antes de
            entrar con Google.
          </p>
        </header>

        <div className="hidden" aria-hidden="true">
          <label htmlFor="solicitud-web">No completar</label>
          <input
            id="solicitud-web"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={trampa}
            onChange={(evento) => setTrampa(evento.target.value)}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Nombre y apellido"
            htmlFor="solicitud-nombre"
            required
            error={errorDe("nombre")}
          >
            <Input
              id="solicitud-nombre"
              aria-label="Nombre y apellido"
              value={datos.nombre}
              onChange={(evento) => cambiar("nombre", evento.target.value)}
              onBlur={() => marcar("nombre")}
              placeholder="Ej. Lucía Gómez"
              autoComplete="name"
              maxLength={80}
              disabled={enviando}
            />
          </Field>

          <Field
            label="WhatsApp"
            htmlFor="solicitud-whatsapp"
            required
            hint="Solo números, con código de área. No lo publicamos."
            error={errorDe("whatsapp")}
          >
            <Input
              id="solicitud-whatsapp"
              aria-label="WhatsApp"
              type="tel"
              inputMode="tel"
              value={datos.whatsapp}
              onChange={(evento) =>
                cambiar("whatsapp", normalizarWhatsapp(evento.target.value))
              }
              onBlur={() => marcar("whatsapp")}
              placeholder="11 5555-4444"
              autoComplete="tel"
              maxLength={15}
              disabled={enviando}
            />
          </Field>
        </div>

        <Field
          label="Nombre del negocio"
          htmlFor="solicitud-negocio"
          required
          hint="Después podés cambiarlo desde tu perfil."
          error={errorDe("negocioNombre")}
        >
          <Input
            id="solicitud-negocio"
            aria-label="Nombre del negocio"
            value={datos.negocioNombre}
            onChange={(evento) => cambiar("negocioNombre", evento.target.value)}
            onBlur={() => marcar("negocioNombre")}
            placeholder="Ej. Couture Boutique"
            autoComplete="organization"
            maxLength={80}
            disabled={enviando}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Rubro"
            htmlFor="solicitud-rubro"
            required
            error={errorDe("rubro")}
          >
            <Select
              id="solicitud-rubro"
              aria-label="Rubro"
              value={datos.rubro}
              onChange={(evento) => {
                const rubro = evento.target
                  .value as DatosSolicitud["rubro"];
                setDatos((actual) => ({
                  ...actual,
                  rubro,
                  rubroOtro: rubro === "otro" ? actual.rubroOtro : "",
                }));
                setErrorGeneral(null);
              }}
              onBlur={() => marcar("rubro")}
              disabled={enviando}
            >
              <option value="">Elegí una opción</option>
              {RUBROS.map((rubro) => (
                <option key={rubro.id} value={rubro.id}>
                  {rubro.etiqueta}
                </option>
              ))}
            </Select>
          </Field>

          {datos.rubro === "otro" ? (
            <Field
              label="¿Qué rubro es?"
              htmlFor="solicitud-rubro-otro"
              required
              error={errorDe("rubroOtro")}
              hint="Ej. kiosco, bebidas, ferretería, regalería."
              className="sm:col-span-2"
            >
              <Input
                id="solicitud-rubro-otro"
                aria-label="Detalle del rubro"
                value={datos.rubroOtro}
                onChange={(evento) =>
                  cambiar("rubroOtro", evento.target.value)
                }
                onBlur={() => marcar("rubroOtro")}
                placeholder="Ej. Kiosco y bebidas"
                maxLength={SOLICITUD_RUBRO_OTRO_MAX}
                autoComplete="off"
                disabled={enviando}
              />
            </Field>
          ) : null}

          <Field
            label="Equipo"
            htmlFor="solicitud-equipo"
            required
            error={errorDe("equipo")}
          >
            <Select
              id="solicitud-equipo"
              aria-label="Equipo"
              value={datos.equipo}
              onChange={(evento) =>
                cambiar(
                  "equipo",
                  evento.target.value as DatosSolicitud["equipo"],
                )
              }
              onBlur={() => marcar("equipo")}
              disabled={enviando}
            >
              <option value="">Elegí una opción</option>
              {EQUIPOS.map((equipo) => (
                <option key={equipo.id} value={equipo.id}>
                  {equipo.etiqueta}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="space-y-2">
          <p
            id="solicitud-trabajo-label"
            className="text-sm font-medium text-ink-2"
          >
            ¿Cómo trabajás hoy?
            <span aria-hidden="true" className="ml-0.5 text-danger">
              *
            </span>
          </p>
          <div
            role="group"
            aria-labelledby="solicitud-trabajo-label"
            className="flex flex-wrap gap-2"
          >
            {TRABAJOS.map((trabajo) => {
              const activo = datos.trabajoActual.includes(trabajo.id);
              return (
                <button
                  key={trabajo.id}
                  type="button"
                  aria-pressed={activo}
                  onClick={() => alternarTrabajo(trabajo.id)}
                  disabled={enviando}
                  className={cn(
                    "focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors duration-[var(--dur)] ease-paper",
                    activo
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
                  )}
                >
                  {activo ? (
                    <Check
                      aria-hidden="true"
                      className="h-4 w-4"
                      strokeWidth={2}
                    />
                  ) : null}
                  {trabajo.etiqueta}
                </button>
              );
            })}
          </div>
          {errorDe("trabajoActual") ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {errorDe("trabajoActual")}
            </p>
          ) : null}
        </div>

        <div className="rounded-[16px] border border-line bg-paper p-4">
          <label
            htmlFor="solicitud-acepta"
            className="flex cursor-pointer items-start gap-3 text-sm text-ink-2"
          >
            <input
              id="solicitud-acepta"
              type="checkbox"
              checked={datos.aceptaPrueba}
              onChange={(evento) => {
                cambiar("aceptaPrueba", evento.target.checked);
                marcar("aceptaPrueba");
              }}
              disabled={enviando}
              aria-describedby="solicitud-acepta-hint"
              className="mt-0.5 h-4 w-4 shrink-0 rounded-xs [accent-color:rgb(var(--accent))]"
            />
            <span>
              Quiero empezar con el{" "}
              <strong className="font-semibold text-ink">Plan Freemium</strong>{" "}
              ({PLAN_FREEMIUM.limiteProductos} productos,{" "}
              {PLAN_FREEMIUM.limiteEmpleados} empleado y{" "}
              {PLAN_FREEMIUM.limiteRevendedores} revendedor). Entiendo que no tiene
              vencimiento ni modo lectura por falta de pago: solo aplican sus
              topes, y puedo pasar a Pro o Premium cuando quiera. Acepto los{" "}
              <Link
                href="/terminos"
                className="font-semibold text-accent underline underline-offset-4"
                onClick={(evento) => evento.stopPropagation()}
              >
                términos
              </Link>{" "}
              y la{" "}
              <Link
                href="/privacidad"
                className="font-semibold text-accent underline underline-offset-4"
                onClick={(evento) => evento.stopPropagation()}
              >
                política de privacidad
              </Link>
              .
            </span>
          </label>
          <p id="solicitud-acepta-hint" className="sr-only">
            Obligatorio para habilitar el ingreso con Google.
          </p>
          {errorDe("aceptaPrueba") ? (
            <p role="alert" className="mt-2 text-sm font-medium text-danger">
              {errorDe("aceptaPrueba")}
            </p>
          ) : null}
        </div>

        {errorGeneral ? (
          <p
            role="alert"
            className="rounded-md border border-danger/40 bg-danger-soft/40 px-3 py-2 text-sm text-danger"
          >
            {errorGeneral}
          </p>
        ) : null}

        <div className="space-y-2">
          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={enviando}
            disabled={!validacion.ok || enviando}
            iconLeft={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          >
            Continuar con Google
            {!enviando ? (
              <ArrowRight
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.9}
              />
            ) : null}
          </Button>

          <p className="text-center text-xs text-ink-2">
            {validacion.ok
              ? "Te vamos a pedir tu cuenta de Google para guardar todo en la nube."
              : "Completá tus datos y aceptá el Plan Freemium para continuar."}
          </p>
        </div>

        <p className="border-t border-line pt-4 text-center text-sm text-ink-2">
          ¿Ya tenés cuenta?{" "}
          <Link
            href={loginHref}
            className="font-semibold text-accent underline underline-offset-4"
          >
            Iniciar sesión
          </Link>
        </p>
      </form>
    </Card>
  );
}

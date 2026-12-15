"use client";

import * as React from "react";
import { AlertTriangle, Building2, LogOut } from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { urlCatalogo } from "@/lib/catalogo";
import {
  limpiarSlug,
  SLUG_MAX,
  slugValido,
  sugerirSlug,
} from "@/lib/negocio";
import { crearMiNegocio } from "@/lib/negocioNube";
import {
  errorSlugFormulario,
  mensajeErrorAlta,
  mensajeExitoAlta,
} from "@/lib/onboarding";
import { cerrarSesionCompleta } from "@/lib/sesionSalida";
import {
  guardarPuente,
  leerPuente,
  limpiarPuenteTodo,
} from "@/lib/puenteTurnos";
import { leerBorrador, limpiarBorrador } from "@/lib/solicitudAcceso";
import { vincularSolicitudNube } from "@/lib/solicitudAccesoNube";
import { useAcceso } from "./AccesoProvider";

/**
 * Onboarding de la Fase 3-A.
 *
 * Se muestra SOLO cuando `AccesoProvider` resuelve `estado === "sin-negocio"`:
 * la cuenta está logueada pero todavía no pertenece a ningún negocio. Crea el
 * negocio de la dueña con `crearMiNegocio` (que a su vez dispara la membresía
 * admin por trigger), refresca el acceso y recarga en el dashboard.
 *
 * No habla con Supabase directamente: toda la operación pasa por
 * `lib/negocioNube.ts`, que devuelve resultados tipados y nunca lanza.
 */
export function OnboardingNegocio() {
  const { refrescar } = useAcceso();
  const { toast } = useToast();

  const [nombre, setNombre] = React.useState("");
  const [telefono, setTelefono] = React.useState("");
  const [slug, setSlug] = React.useState("");
  /** Mientras sea `false`, el slug sigue automáticamente al nombre. */
  const [slugEditado, setSlugEditado] = React.useState(false);
  const [slugTocado, setSlugTocado] = React.useState(false);
  const [mostrarErrores, setMostrarErrores] = React.useState(false);
  const [errorNombre, setErrorNombre] = React.useState<string | null>(null);
  const [errorGeneral, setErrorGeneral] = React.useState<string | null>(null);
  const [enviando, setEnviando] = React.useState(false);
  const [saliendo, setSaliendo] = React.useState(false);
  /** Fase 109: la persona llegó desde GADU Turnos con datos prellenados. */
  const [desdeTurnos, setDesdeTurnos] = React.useState(false);

  const inputNombre = React.useRef<HTMLInputElement>(null);
  const inputSlug = React.useRef<HTMLInputElement>(null);

  const errorSlug =
    mostrarErrores || slugTocado ? errorSlugFormulario(slug) : null;
  const linkPublico = slug ? urlCatalogo(slug) : "/catalogo/…";
  const slugDescribedBy = errorSlug
    ? "onboarding-slug-error"
    : "onboarding-slug-hint";

  // Prellena con lo que la persona cargó en /registro o con lo que trajo desde
  // GADU Turnos (Fase 109). El puente manda; el borrador queda de respaldo.
  // El nombre del negocio se puede ajustar antes de crear.
  React.useEffect(() => {
    const puente = leerPuente();
    const borrador = leerBorrador();
    if (!puente && !borrador) return;

    const nombreSugerido = puente?.negocio || borrador?.negocioNombre || "";
    const telefonoSugerido = puente?.tel || borrador?.whatsapp || "";

    setNombre((actual) => actual || nombreSugerido);
    setTelefono((actual) => actual || telefonoSugerido);
    setSlug((actual) =>
      actual || (nombreSugerido ? sugerirSlug(nombreSugerido) : ""),
    );
    if (puente?.negocio || puente?.tel) setDesdeTurnos(true);
  }, []);

  function cambiarNombre(valor: string) {
    setNombre(valor);
    setErrorNombre(null);
    setErrorGeneral(null);
    // El slug acompaña al nombre hasta que la persona lo edita a mano.
    if (!slugEditado) setSlug(valor.trim() ? sugerirSlug(valor) : "");
  }

  function cambiarTelefono(valor: string) {
    setTelefono(valor);
    setErrorGeneral(null);
  }

  function cambiarSlug(valor: string) {
    setSlug(valor);
    setSlugEditado(true);
    setErrorGeneral(null);
  }

  function normalizarSlugCampo() {
    setSlugTocado(true);
    // Al salir del campo se limpia: sin acentos, minúsculas y guiones simples.
    setSlug((valor) => limpiarSlug(valor));
  }

  async function salir() {
    if (saliendo) return;
    setSaliendo(true);
    try {
      await cerrarSesionCompleta();
    } finally {
      setSaliendo(false);
    }
  }

  async function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;

    setMostrarErrores(true);
    setErrorGeneral(null);

    const nombreLimpio = nombre.trim();
    if (!nombreLimpio) {
      setErrorNombre("Poné el nombre del negocio.");
      inputNombre.current?.focus();
      return;
    }

    const slugLimpio = limpiarSlug(slug);
    if (slugLimpio !== slug) setSlug(slugLimpio);

    if (!slugValido(slugLimpio)) {
      inputSlug.current?.focus();
      return;
    }

    setEnviando(true);

    try {
      const resultado = await crearMiNegocio({
        nombre: nombreLimpio,
        telefono: telefono.trim() || undefined,
        slug: slugLimpio,
      });

      if (!resultado.ok) {
        setErrorGeneral(mensajeErrorAlta(resultado));
        setEnviando(false);

        if (resultado.motivo === "slug_duplicado") {
          inputSlug.current?.focus();
          inputSlug.current?.select();
        }
        return;
      }

      toast({
        title: "¡Bienvenida a tu negocio!",
        description: mensajeExitoAlta(
          Boolean(resultado.sinCatalogo),
          resultado.slug ?? slugLimpio,
        ),
        tone: "success",
      });

      // La solicitud ya cumplió su función: se ata a la cuenta y se limpia.
      const puente = leerPuente();
      const borrador = leerBorrador();
      limpiarBorrador();
      if (borrador?.idNube) void vincularSolicitudNube(borrador.idNube);

      // Puente de Turnos: el prellenado ya se usó, así que se descarta la PII.
      // Si venía a conectar la landing, se conserva sólo esa intención para el
      // aviso de /mi-pagina (sin nombre ni teléfono).
      if (puente?.modulo === "landing") {
        limpiarPuenteTodo();
        guardarPuente({
          origen: "turnos",
          negocio: "",
          tel: "",
          modulo: "landing",
        });
      } else {
        limpiarPuenteTodo();
      }

      // Relee el acceso (el trigger ya creó la membresía admin) y recién ahí
      // recarga para abrir el dashboard con el negocio nuevo. Si la recarga
      // tarda, el formulario queda bloqueado para no crear dos negocios.
      await refrescar();
      window.location.href =
        window.location.pathname + window.location.search || "/";
    } catch (fallo) {
      setErrorGeneral(
        fallo instanceof Error && fallo.message.trim()
          ? fallo.message
          : "No pudimos crear tu negocio. Probá de nuevo en unos segundos.",
      );
      setEnviando(false);
    }
  }

  return (
    <section
      aria-labelledby="onboarding-titulo"
      className="mx-auto w-full max-w-md py-4 sm:py-8"
    >
      <div className="mb-5 flex items-center justify-center gap-2 text-accent">
        <LogoGadu alt="" className="h-8 w-auto" />
        <span className="font-display text-[1.0625rem] font-semibold tracking-tight text-ink">
          GADU Control
        </span>
      </div>

      <Card>
        <div className="space-y-5 p-5 sm:p-6">
          <header className="space-y-2">
            <span className="mb-1 flex h-11 w-11 items-center justify-center rounded-md border border-line bg-accent-soft/60 text-accent">
              <Building2
                aria-hidden="true"
                className="h-5 w-5"
                strokeWidth={1.75}
              />
            </span>
            <p className="eyebrow">Tu espacio de trabajo</p>
            <h1
              id="onboarding-titulo"
              className="font-display text-title text-ink"
            >
              Crear mi negocio
            </h1>
            <p className="text-sm text-ink-2">
              Tu cuenta todavía no tiene un negocio. Este va a ser el espacio
              de la dueña: clientes, ventas y cobros. A tus empleadas y
              revendedoras las invitás después desde el panel de equipo.
            </p>
          </header>

          <hr className="rule" />

          {desdeTurnos ? (
            <p
              role="status"
              className="rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2 text-sm text-accent"
            >
              Vinimos de GADU Turnos: revisá el nombre y el teléfono antes de
              crear tu negocio.
            </p>
          ) : null}

          <form
            noValidate
            onSubmit={enviar}
            aria-busy={enviando || undefined}
            className="space-y-4"
          >
            <Field
              label="Nombre del negocio"
              htmlFor="onboarding-nombre"
              required
              error={errorNombre}
            >
              <Input
                ref={inputNombre}
                id="onboarding-nombre"
                value={nombre}
                onChange={(evento) => cambiarNombre(evento.target.value)}
                placeholder="Ej. Couture Boutique"
                autoComplete="organization"
                autoFocus
                maxLength={80}
                disabled={enviando}
              />
            </Field>

            <Field
              label="Teléfono público (opcional)"
              htmlFor="onboarding-telefono"
              hint="Lo usan los botones de WhatsApp del catálogo; podés cambiarlo después."
            >
              <Input
                id="onboarding-telefono"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={telefono}
                onChange={(evento) => cambiarTelefono(evento.target.value)}
                placeholder="11 5555-0101"
                maxLength={30}
                disabled={enviando}
              />
            </Field>

            <div className="flex w-full flex-col gap-1.5">
              <label
                htmlFor="onboarding-slug"
                className="text-sm font-medium text-ink-2"
              >
                Link público
              </label>

              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-3"
                >
                  /catalogo/
                </span>
                <Input
                  ref={inputSlug}
                  id="onboarding-slug"
                  type="text"
                  value={slug}
                  onChange={(evento) => cambiarSlug(evento.target.value)}
                  onBlur={normalizarSlugCampo}
                  placeholder="mi-negocio"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={SLUG_MAX}
                  aria-required="true"
                  aria-describedby={slugDescribedBy}
                  aria-invalid={errorSlug ? true : undefined}
                  className="pl-[4.9rem]"
                  disabled={enviando}
                />
              </div>

              {errorSlug ? (
                <p
                  id="onboarding-slug-error"
                  role="alert"
                  className="text-sm font-medium text-danger"
                >
                  {errorSlug}
                </p>
              ) : (
                <p id="onboarding-slug-hint" className="text-sm text-ink-2">
                  Tu vidriera pública va a quedar en{" "}
                  <span className="font-medium text-ink">{linkPublico}</span>.
                  Podés cambiarlo después.
                </p>
              )}
            </div>

            {errorGeneral ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-danger/40 bg-danger-soft/40 px-3 py-2.5 text-sm text-danger"
              >
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={2}
                />
                <p className="min-w-0">{errorGeneral}</p>
              </div>
            ) : null}

            <Button
              type="submit"
              size="lg"
              fullWidth
              loading={enviando}
              disabled={enviando}
              iconLeft={<Building2 className="h-4 w-4" aria-hidden="true" />}
              className="gap-2"
            >
              {enviando ? "Creando tu negocio…" : "Crear mi negocio"}
            </Button>

            <div className="flex flex-col items-center gap-1 border-t border-line pt-4">
              <p className="text-xs text-ink-3">
                ¿Entraste con la cuenta equivocada?
              </p>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void salir()}
                loading={saliendo}
                disabled={saliendo || enviando}
                iconLeft={<LogOut className="h-4 w-4" aria-hidden="true" />}
                className="gap-2 text-ink-2"
              >
                Cerrar sesión
              </Button>
            </div>
          </form>
        </div>
      </Card>
    </section>
  );
}

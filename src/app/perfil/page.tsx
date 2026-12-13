"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import Link from "next/link";
import { Camera, Check, Instagram, Mail, MapPin, Phone, ShieldCheck, Store, UserRound } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/toast";
import {
  ThemeColorPicker,
  useTheme,
  type TemaPreferencia,
} from "@/components/ui/theme-toggle";
import { useSettings } from "@/hooks/useData";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { NegociosAsociados } from "@/components/auth/negocios-asociados";
import { actualizarNegocio, cambiarMonedaNegocio } from "@/lib/negocioNube";
import { ENVIOS_TEXTO_DEFAULT } from "@/lib/catalogo";
import { MONEDAS, etiquetaMonedaConCodigo, type Moneda } from "@/lib/monedas";
import { RegistroAccesos } from "@/components/cuenta/registro-accesos";
import { BiometriaConfig } from "@/components/perfil/biometria-config";
import { comprimirFoto } from "@/lib/imagen";
import {
  esLogoPublico,
  subirLogoNegocio,
  subirLogoNegocioDesdeDataUrl,
} from "@/lib/storageNegocio";
import { initials } from "@/lib/format";
import { useGeneroRol } from "@/hooks/useGeneroRol";
import { OPCIONES_GENERO, type GeneroRol } from "@/lib/rolGenero";
import {
  MODOS_CATALOGO,
  MODO_CATALOGO_DEFAULT,
  TEMA_CATALOGO_DEFAULT,
  type ModoCatalogo,
  type TemaCatalogo,
} from "@/lib/temaCatalogo";
import { SelectorTemaCatalogo } from "@/components/perfil/selector-tema-catalogo";
import {
  estadoPuenteCatalogo,
  listaPaletasCatalogo,
} from "@/lib/puenteCatalogo";

const MODOS_APARIENCIA: Array<{ value: string; label: string }> = [
  { value: "light", label: "Día" },
  { value: "dark", label: "Noche" },
  { value: "system", label: "Sistema" },
];

interface FormularioPerfil {
  perfilNombre: string;
  perfilEmail: string;
  perfilDireccion: string;
  perfilTelefono: string;
  negocioNombre: string;
  negocioTelefono: string;
  instagramUrl: string;
  enviosTexto: string;
  perfilFoto: string;
  logoNegocio: string;
  temaCatalogo: TemaCatalogo;
  modoCatalogo: ModoCatalogo;
  moneda: Moneda;
}

const VACIO: FormularioPerfil = {
  perfilNombre: "",
  perfilEmail: "",
  perfilDireccion: "",
  perfilTelefono: "",
  negocioNombre: "",
  negocioTelefono: "",
  instagramUrl: "",
  enviosTexto: ENVIOS_TEXTO_DEFAULT,
  perfilFoto: "",
  logoNegocio: "",
  temaCatalogo: TEMA_CATALOGO_DEFAULT,
  modoCatalogo: MODO_CATALOGO_DEFAULT,
  moneda: "ARS",
};

export default function PerfilPage() {
  const { toast } = useToast();
  const { settings, updateSettings, isLoading } = useSettings();
  const { theme, setTheme, colorTheme } = useTheme();
  const { esAdmin, negocio, refrescar } = useAcceso();
  const { genero, setGenero } = useGeneroRol();
  const [form, setForm] = useState<FormularioPerfil>(VACIO);
  const [guardando, setGuardando] = useState(false);
  const [aplicandoCatalogo, setAplicandoCatalogo] = useState(false);
  const [error, setError] = useState("");
  const inputFoto = useRef<HTMLInputElement>(null);
  const inputLogo = useRef<HTMLInputElement>(null);
  const inicializado = useRef(false);
  const inicializadoNegocio = useRef(false);

  // Carga inicial única: no pisa lo que la persona está escribiendo.
  useEffect(() => {
    if (isLoading || inicializado.current) return;
    inicializado.current = true;
    setForm({
      perfilNombre: settings.perfilNombre,
      perfilEmail: settings.perfilEmail,
      perfilDireccion: settings.perfilDireccion,
      perfilTelefono: settings.perfilTelefono,
      negocioNombre: settings.negocioNombre,
      negocioTelefono: settings.negocioTelefono,
      instagramUrl: negocio.instagramUrl ?? "",
      enviosTexto: negocio.enviosTexto ?? ENVIOS_TEXTO_DEFAULT,
      perfilFoto: settings.perfilFoto,
      logoNegocio: "",
      temaCatalogo: negocio.temaCatalogo,
      modoCatalogo: negocio.modoCatalogo,
      moneda: negocio.moneda,
    });
  }, [isLoading, settings]);

  // Identidad del negocio: manda lo que vino de la nube (Fase 5), no el cache
  // local, para que la empleada vea el nombre/logo reales del negocio.
  useEffect(() => {
    if (inicializadoNegocio.current) return;
    if (
      !negocio.nombre &&
      !negocio.logoUrl &&
      !negocio.telefono &&
      !negocio.instagramUrl &&
      !negocio.enviosTexto
    ) {
      return;
    }
    inicializadoNegocio.current = true;
    setForm((actual) => ({
      ...actual,
      negocioNombre: negocio.nombre ?? actual.negocioNombre,
      negocioTelefono: negocio.telefono ?? actual.negocioTelefono,
      instagramUrl: negocio.instagramUrl ?? actual.instagramUrl,
      enviosTexto: negocio.enviosTexto ?? actual.enviosTexto,
      logoNegocio: negocio.logoUrl ?? "",
      temaCatalogo: negocio.temaCatalogo,
      modoCatalogo: negocio.modoCatalogo,
      moneda: negocio.moneda,
    }));
  }, [
    negocio.nombre,
    negocio.telefono,
    negocio.logoUrl,
    negocio.instagramUrl,
    negocio.enviosTexto,
    negocio.temaCatalogo,
    negocio.modoCatalogo,
    negocio.moneda,
  ]);

  const cambiar = (campo: keyof FormularioPerfil, valor: string) => {
    setForm((actual) => ({ ...actual, [campo]: valor }));
  };

  const elegirFoto = async (evento: ChangeEvent<HTMLInputElement>) => {
    const archivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!archivo) return;

    if (!archivo.type.startsWith("image/")) {
      setError("Elegí un archivo de imagen (JPG, PNG o WebP).");
      return;
    }
    if (archivo.size > 8 * 1024 * 1024) {
      setError("La foto es muy grande: usá una imagen de hasta 8 MB.");
      return;
    }

    try {
      setError("");
      const dataUrl = await comprimirFoto(archivo);
      cambiar("perfilFoto", dataUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos procesar la foto.");
    }
  };

  const elegirLogo = async (evento: ChangeEvent<HTMLInputElement>) => {
    const archivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!archivo) return;

    if (!archivo.type.startsWith("image/")) {
      setError("Elegí un archivo de imagen (JPG, PNG o WebP).");
      return;
    }
    if (archivo.size > 8 * 1024 * 1024) {
      setError("El logo es muy grande: usá una imagen de hasta 8 MB.");
      return;
    }

    try {
      setError("");
      const subida = await subirLogoNegocio(archivo, negocio.id);
      if (!subida.ok || !subida.url) {
        setError(subida.error ?? "No pudimos subir el logo.");
        return;
      }
      cambiar("logoNegocio", subida.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos procesar el logo.");
    }
  };

  const guardar = async () => {
    setError("");
    if (form.perfilEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.perfilEmail.trim())) {
      setError("Revisá el email: no parece válido.");
      return;
    }

    setGuardando(true);
    try {
      // El logo debe terminar en `negocios.logo_url` como URL HTTPS pública.
      // Los logos viejos se guardaron como data URL y no sirven para OG.
      let logoUrl = form.logoNegocio.trim();
      if (esAdmin) {
        if (logoUrl.startsWith("data:image/")) {
          const subida = await subirLogoNegocioDesdeDataUrl(logoUrl, negocio.id);
          if (!subida.ok || !subida.url) {
            setError(
              subida.error ??
                "No pudimos subir el logo. Para compartir la landing necesitamos una URL pública HTTPS.",
            );
            return;
          }
          logoUrl = subida.url;
          setForm((actual) => ({ ...actual, logoNegocio: logoUrl }));
        } else if (logoUrl && !esLogoPublico(logoUrl)) {
          setError("El logo debe ser una URL HTTPS pública.");
          return;
        }
      }

      // El negocio solo lo edita la dueña. La identidad se guarda en Supabase
      // (`negocios`) porque la usan cabecera y comprobantes de TODOS los roles.
      let negocioOk = !esAdmin;
      if (esAdmin) {
        const resultado = await actualizarNegocio({
          nombre: form.negocioNombre.trim() || "GADU Control",
          telefono: form.negocioTelefono.trim(),
          logoUrl,
          temaCatalogo: form.temaCatalogo,
          modoCatalogo: form.modoCatalogo,
          // F1: el Instagram estaba en el formulario pero no se guardaba.
          instagramUrl: form.instagramUrl.trim(),
          enviosTexto: form.enviosTexto.trim(),
        });
        negocioOk = resultado.ok;
        if (!resultado.ok) {
          setError(
            resultado.error?.includes("Fase 93")
              ? resultado.error
              : resultado.motivo === "sin_sql"
                ? "Falta aplicar la Fase 5 en Supabase (supabase/sql/fase5-identidad-negocio.sql). El perfil personal se guardó igual."
                : resultado.error ?? "No pudimos guardar los datos del negocio.",
          );
          // Igual guardamos lo personal (abajo) para no perder el resto.
        } else {
          // Fase 85: la moneda va por su propio camino porque se bloquea si ya
          // hay ventas (evita etiquetar importes históricos con otra moneda).
          if (form.moneda !== negocio.moneda) {
            const monedaRes = await cambiarMonedaNegocio(form.moneda);
            if (!monedaRes.ok) {
              setError(
                monedaRes.motivo === "con_ventas"
                  ? monedaRes.error ?? "No se puede cambiar la moneda: ya hay ventas."
                  : monedaRes.motivo === "sin_sql"
                    ? "Falta aplicar la Fase 85 (moneda del negocio) en Supabase."
                    : monedaRes.error ?? "No pudimos cambiar la moneda.",
              );
            }
          }
          await refrescar();
        }
      }

      await updateSettings({
        perfilNombre: form.perfilNombre.trim(),
        perfilEmail: form.perfilEmail.trim(),
        perfilTelefono: form.perfilTelefono.trim(),
        perfilDireccion: form.perfilDireccion.trim(),
        // Solo pisamos el cache local del negocio si la nube lo confirmó: así
        // la cabecera nunca muestra un nombre que no quedó guardado.
        ...(esAdmin && negocioOk
          ? {
              negocioNombre: form.negocioNombre.trim() || "GADU Control",
              negocioTelefono: form.negocioTelefono.trim(),
            }
          : {}),
        perfilFoto: form.perfilFoto,
      });

      toast({
        title: esAdmin && negocioOk ? "Perfil y negocio guardados" : "Perfil guardado",
        description:
          esAdmin && negocioOk
            ? "El nombre, teléfono y logo del negocio ya se usan en cabecera y comprobantes."
            : "Tus datos personales se guardaron. La identidad del negocio es de la dueña.",
        tone: "success",
      });
    } catch {
      setError("No pudimos guardar el perfil. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  };

  const nombreVisible = form.perfilNombre || form.negocioNombre || "Tu perfil";
  const nombreNegocioVisible = negocio.nombre?.trim() || form.negocioNombre || "Mi negocio";

  // Puente apariencia → catálogo (Opción A): sólo clasifica; no escribe solo.
  const puente = estadoPuenteCatalogo(colorTheme, form.temaCatalogo);

  const aplicarAlCatalogo = async () => {
    if (puente.estado !== "disponible") return;

    setAplicandoCatalogo(true);
    try {
      const resultado = await actualizarNegocio({
        nombre: form.negocioNombre.trim() || "GADU Control",
        temaCatalogo: puente.tema,
      });

      if (!resultado.ok) {
        toast({
          title: "No pudimos cambiar el catálogo",
          description: resultado.error ?? "Intentá de nuevo.",
          tone: "error",
        });
        return;
      }

      setForm((actual) => ({ ...actual, temaCatalogo: puente.tema }));
      await refrescar();
      toast({
        title: "Catálogo actualizado",
        description: `El catálogo público ahora usa «${puente.label}». Se ve al recargar el link.`,
        tone: "success",
      });
    } catch {
      toast({
        title: "No pudimos cambiar el catálogo",
        description: "Revisá la conexión e intentá de nuevo.",
        tone: "error",
      });
    } finally {
      setAplicandoCatalogo(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 pb-8">
      <PageHeader
        eyebrow="Cuenta"
        title="Mi perfil"
        subtitle="Tus datos personales y la identidad del negocio que se imprime en los comprobantes."
        backHref="/"
      />

      <NegociosAsociados />

      <Card tone="flat">
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div>
            <p className="eyebrow">Titularidad</p>
            <p className="mt-1 font-semibold text-ink">Transferir negocio</p>
            <p className="mt-1 text-sm text-ink-2">
              Solo para negocios con plan Pro o Premium. La oferta no cambia la
              titularidad hasta que el comprador acepte.
            </p>
          </div>
          <Link
            href="/perfil/transferencia"
            className="focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md border border-line-strong px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-2"
          >
            Ver elegibilidad
          </Link>
        </div>
      </Card>

      <Card>
        <div className="space-y-5 p-4 md:p-5">
          {/* Foto (sólo la dueña: la identidad pública es del negocio) */}
          {esAdmin ? (
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => inputFoto.current?.click()}
              className="focus-ring group relative h-24 w-24 shrink-0 overflow-hidden rounded-full border border-line bg-surface-2"
              aria-label="Cambiar foto de perfil"
            >
              {form.perfilFoto ? (
                <img
                  src={form.perfilFoto}
                  alt={`Foto de ${nombreVisible}`}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center font-display text-2xl font-semibold text-ink-2">
                  {initials(nombreVisible) || <UserRound className="h-8 w-8" />}
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-ink/60 py-1 text-[10px] font-semibold text-surface opacity-0 transition-opacity group-hover:opacity-100">
                <Camera className="h-3 w-3" aria-hidden="true" /> Cambiar
              </span>
            </button>

            <div className="min-w-0 flex-1 text-center sm:text-left">
              <p className="font-display text-title text-ink">{nombreVisible}</p>
              <p className="text-sm text-ink-3">
                Tu foto personal: la identidad de los comprobantes es la del negocio.
              </p>
              <div className="mt-2 flex flex-wrap justify-center gap-2 sm:justify-start">
                <Button variant="outline" size="sm" onClick={() => inputFoto.current?.click()}>
                  <Camera className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Subir foto
                </Button>
                {form.perfilFoto ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-danger"
                    onClick={() => cambiar("perfilFoto", "")}
                  >
                    Quitar
                  </Button>
                ) : null}
              </div>
              <input
                ref={inputFoto}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={elegirFoto}
              />
            </div>
          </div>
          ) : null}

          {esAdmin ? <hr className="rule" /> : null}

          {/* Datos personales */}
          <div className="space-y-4">
            <h2 className="text-h3 text-ink">Datos personales</h2>

            <Field label="Nombre y apellido" htmlFor="perfil-nombre">
              <div className="relative">
                <UserRound
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <Input
                  id="perfil-nombre"
                  className="pl-9"
                  autoComplete="name"
                  value={form.perfilNombre}
                  onChange={(e) => cambiar("perfilNombre", e.target.value)}
                  placeholder="Ej. Lucía Gómez"
                />
              </div>
            </Field>

            <div className="space-y-1.5">
              <p className="text-sm font-medium text-ink-2">
                Cómo llamarte en los roles
              </p>
              <Segmented
                value={genero}
                onChange={(valor) => setGenero(valor as GeneroRol)}
                options={[...OPCIONES_GENERO]}
                ariaLabel="Género para los rótulos de rol"
              />
              <p className="text-xs text-ink-3">
                Con “Automático” usamos tu nombre para elegir “Dueña/Dueño”,
                “Empleada/Empleado” o “Revendedora/Revendedor”. Si hay dudas,
                mostramos una forma neutra. Se guarda solo en este dispositivo.
              </p>
            </div>

            <Field label="Email de contacto (opcional)" htmlFor="perfil-email">
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <Input
                  id="perfil-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  className="pl-9"
                  value={form.perfilEmail}
                  onChange={(e) => cambiar("perfilEmail", e.target.value)}
                  placeholder="Ej. lucia@negocio.com"
                />
              </div>
            </Field>

            <Field
              label="Teléfono personal"
              htmlFor="perfil-telefono-personal"
              hint="Obligatorio para empleadas, empleados y personas revendedoras: lo usa la persona a cargo del negocio para contactarte. No es el teléfono del negocio."
            >
              <div className="relative">
                <Phone
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <Input
                  id="perfil-telefono-personal"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  className="pl-9"
                  value={form.perfilTelefono}
                  onChange={(e) => cambiar("perfilTelefono", e.target.value)}
                  placeholder="Ej. 351 555-4444"
                />
              </div>
            </Field>

            <Field label="Dirección (opcional)" htmlFor="perfil-direccion">
              <div className="relative">
                <MapPin
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <Input
                  id="perfil-direccion"
                  autoComplete="street-address"
                  className="pl-9"
                  value={form.perfilDireccion}
                  onChange={(e) => cambiar("perfilDireccion", e.target.value)}
                  placeholder="Ej. Av. San Martín 1240"
                />
              </div>
            </Field>
          </div>

          {/* Identidad del negocio: solo la dueña.
              Para empleado/revendedor el bloque NO se renderiza: no se muestra
              (ni siquiera deshabilitado) porque la identidad es del negocio. */}
          {esAdmin ? (
            <>
          <hr className="rule" />

          {/* Identidad del negocio (solo la dueña la edita) */}
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-h3 text-ink">Identidad del negocio</h2>
                <p className="mt-1 text-sm text-ink-2">
                  Nombre, teléfono y logo que se ven en la cabecera y en TODOS los
                  comprobantes (ventas, pagos y estados de cuenta).
                </p>
              </div>
            </div>

            <div className="flex flex-col items-center gap-3 sm:flex-row">
              <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-line bg-surface-2 font-display text-xl font-semibold text-ink-2">
                {form.logoNegocio ? (
                  <img
                    src={form.logoNegocio}
                    alt={`Logo de ${nombreNegocioVisible}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  initials(nombreNegocioVisible)
                )}
              </span>
              <div className="min-w-0 flex-1 text-center sm:text-left">
                <p className="font-display text-title text-ink">{nombreNegocioVisible}</p>
                <p className="text-sm text-ink-3">
                  {esAdmin
                    ? "Este logo reemplaza las iniciales en la cabecera y los tickets."
                    : "La identidad del negocio la administra la dueña."}
                </p>
                {esAdmin ? (
                  <div className="mt-2 flex flex-wrap justify-center gap-2 sm:justify-start">
                    <Button variant="outline" size="sm" onClick={() => inputLogo.current?.click()}>
                      <Camera className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      {form.logoNegocio ? "Cambiar logo" : "Subir logo"}
                    </Button>
                    {form.logoNegocio ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-danger"
                        onClick={() => cambiar("logoNegocio", "")}
                      >
                        Quitar
                      </Button>
                    ) : null}
                    <input
                      ref={inputLogo}
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={elegirLogo}
                    />
                  </div>
                ) : null}
              </div>
            </div>

            <Field label="Nombre del negocio" htmlFor="perfil-negocio">
              <div className="relative">
                <Store
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <Input
                  id="perfil-negocio"
                  className="pl-9"
                  value={form.negocioNombre}
                  onChange={(e) => cambiar("negocioNombre", e.target.value)}
                  placeholder="Ej. GADU Control"
                  disabled={!esAdmin}
                  readOnly={!esAdmin}
                />
              </div>
            </Field>

            <Field label="Teléfono del negocio" htmlFor="perfil-telefono">
              <div className="relative">
                <Phone
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <Input
                  id="perfil-telefono"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  className="pl-9"
                  value={form.negocioTelefono}
                  onChange={(e) => cambiar("negocioTelefono", e.target.value)}
                  placeholder="Ej. 11 5555-4444"
                  disabled={!esAdmin}
                  readOnly={!esAdmin}
                />
              </div>
            </Field>
            <Field
              label="Instagram del catálogo (opcional)"
              htmlFor="perfil-instagram"
              hint="Ej. https://www.instagram.com/tu-marca. Se muestra en el catálogo público."
            >
              <div className="relative">
                <Instagram
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <Input
                  id="perfil-instagram"
                  type="url"
                  className="pl-9"
                  value={form.instagramUrl}
                  onChange={(e) => cambiar("instagramUrl", e.target.value)}
                  placeholder="https://www.instagram.com/tu-marca"
                  disabled={!esAdmin}
                  readOnly={!esAdmin}
                />
              </div>
            </Field>

            {/* F1: texto de envíos que se muestra en la ficha pública. */}
            <Field
              label="Texto de envíos del catálogo"
              htmlFor="perfil-envios"
              hint="Se muestra en cada producto. Vacío = texto por defecto."
            >
              <Input
                id="perfil-envios"
                value={form.enviosTexto}
                onChange={(e) => cambiar("enviosTexto", e.target.value)}
                maxLength={120}
                autoComplete="off"
                placeholder={ENVIOS_TEXTO_DEFAULT}
                disabled={!esAdmin}
                readOnly={!esAdmin}
              />
            </Field>

            <Field
              label="Tema del Catálogo Público"
              hint="La clienta ve este tema siempre, aunque su teléfono esté en modo claro u oscuro. No cambia el tema privado de la libreta."
            >
              <SelectorTemaCatalogo
                value={form.temaCatalogo}
                onChange={(tema) => cambiar("temaCatalogo", tema)}
              />
            </Field>

            <Field
              label="Modo por defecto del catálogo"
              htmlFor="perfil-modo-catalogo"
              hint="El catálogo abre en este modo. El visitante puede cambiarlo en su navegador sin alterar la configuración del negocio."
            >
              <select
                id="perfil-modo-catalogo"
                value={form.modoCatalogo}
                onChange={(e) =>
                  cambiar("modoCatalogo", e.target.value as ModoCatalogo)
                }
                disabled={!esAdmin}
                aria-label="Modo por defecto del catálogo público"
                className="focus-ring h-11 w-full appearance-none rounded-md border border-line bg-surface px-3 text-body text-ink transition-colors hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-60"
              >
                {MODOS_CATALOGO.map((modo) => (
                  <option key={modo.id} value={modo.id}>
                    {modo.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label="Moneda del negocio"
              htmlFor="perfil-moneda"
              hint="Se usa para mostrar precios y totales. No convierte los importes ya cargados; si el negocio ya tiene ventas, queda fija."
            >
              <select
                id="perfil-moneda"
                value={form.moneda}
                onChange={(e) => cambiar("moneda", e.target.value as Moneda)}
                disabled={!esAdmin}
                aria-label="Moneda del negocio"
                className="focus-ring h-11 w-full appearance-none rounded-md border border-line bg-surface px-3 text-body text-ink transition-colors hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-60"
              >
                {MONEDAS.map((moneda) => (
                  <option key={moneda} value={moneda}>
                    {etiquetaMonedaConCodigo(moneda)}
                  </option>
                ))}
              </select>
            </Field>

            <p className="text-xs text-ink-3">
              Estos datos se guardan en tu negocio y los usan todas las personas del
              equipo.
            </p>
          </div>
            </>
          ) : null}

          {error ? (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}

          <hr className="rule" />

          <div id="apariencia" className="scroll-mt-24 space-y-4">
            <div>
              <h2 className="text-h3 text-ink">Apariencia</h2>
              <p className="mt-1 text-sm text-ink-2">
                Elegí el tema de la app y de los comprobantes. Es{" "}
                <strong className="text-ink">sólo para este dispositivo</strong>:
                el catálogo público tiene su propio tema, que se elige en «Tu
                negocio».
              </p>
            </div>

            <Segmented
              value={theme}
              onChange={(valor) => setTheme(valor as TemaPreferencia)}
              options={MODOS_APARIENCIA}
              ariaLabel="Modo día o noche"
            />

            <div className="space-y-2">
              <p className="text-sm font-medium text-ink">Tema de la libreta</p>
              <ThemeColorPicker />
            </div>

            <p className="text-xs text-ink-3">
              Los comprobantes nuevos usan el tema activo de la app.
            </p>

            {esAdmin ? (
              <div className="rounded-md border border-line bg-surface-2/40 p-3">
                <p className="flex items-center gap-2 text-sm font-medium text-ink">
                  <Store
                    className="h-4 w-4 shrink-0 text-accent"
                    aria-hidden="true"
                  />
                  Llevar el tema al catálogo público
                </p>

                {puente.estado === "disponible" ? (
                  <>
                    <p className="mt-1 text-xs leading-relaxed text-ink-2">
                      El catálogo hoy usa «{puente.actual}». Podés aplicar «{puente.label}» para que todas las clientas lo vean así.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      onClick={() => void aplicarAlCatalogo()}
                      loading={aplicandoCatalogo}
                      disabled={aplicandoCatalogo}
                    >
                      Usar «{puente.label}» en el catálogo
                    </Button>
                  </>
                ) : (
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    {puente.detalle}
                    {puente.estado === "no_habilitada" ? (
                      <>
                        {" "}
                        Por ahora el catálogo admite:{" "}
                        {listaPaletasCatalogo()}.
                      </>
                    ) : null}
                  </p>
                )}
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="primary"
              onClick={guardar}
              loading={guardando}
              disabled={guardando}
              iconLeft={<Check className="h-4 w-4" aria-hidden="true" />}
              className="min-h-12 sm:min-h-11"
            >
              {/* (D7) El botón dice exactamente qué se guarda según el rol. */}
              {esAdmin ? "Guardar perfil y negocio" : "Guardar mis datos"}
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <div className="space-y-3 p-4 md:p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <ShieldCheck aria-hidden="true" className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-h3 text-ink">Privacidad y Seguridad de Datos</h2>
              <p className="mt-1 text-sm leading-relaxed text-ink-2">
                Tus datos se transmiten por HTTPS y se separan por negocio
                mediante RLS. No usamos cifrado de extremo a extremo: la copia
                local del dispositivo no está cifrada. La Bóveda de Contabilidad
                agrega un PIN y, si lo activás, biometría local como control de
                acceso, no como cifrado de la base.
              </p>
            </div>
          </div>
          <p className="flex items-center gap-2 rounded-md border border-accent/20 bg-accent-soft/40 px-3 py-2 text-xs text-ink-2">
            <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" />
            El superadmin no accede de forma permanente a tu contabilidad. Solo
            puede abrir una sesión temporal de soporte con tu aprobación y un
            código de un solo uso; dura 15 minutos y queda auditada.
          </p>
        </div>
      </Card>

      <RegistroAccesos />

      <BiometriaConfig />

      <p className="text-center text-xs text-ink-3">
        La foto y los datos se guardan en este dispositivo, dentro de tu cuenta.{" "}
        <Link href="/terminos" className="underline">
          Términos
        </Link>{" "}
        ·{" "}
        <Link href="/privacidad" className="underline">
          Privacidad
        </Link>{" "}
        ·{" "}
        <Link href="/cookies" className="underline">
          Cookies
        </Link>{" "}
        ·{" "}
        <Link href="/aviso-legal" className="underline">
          Aviso legal
        </Link>
      </p>
    </div>
  );
}

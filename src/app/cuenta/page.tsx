"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  BookOpen,
  ChevronRight,
  Cloud,
  CreditCard,
  Globe2,
  HardDrive,
  Layers,
  LifeBuoy,
  LogOut,
  Mail,
  Palette,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Ticket,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Segmented } from "@/components/ui/segmented";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import { tonoEstadoSuscripcion } from "@/components/suscripcion/helpers";
import { CatalogoPublicoCard } from "@/components/cuenta/CatalogoPublicoCard";
import { TarjetaReferidos } from "@/components/cuenta/tarjeta-referidos";
import {
  ThemeColorPicker,
  useTheme,
  type TemaPreferencia,
} from "@/components/ui/theme-toggle";
import { useToast } from "@/components/ui/toast";
import { sincronizarUnaVez } from "@/lib/backgroundSync";
import { formatDateTime } from "@/lib/format";
import {
  etiquetaEstadoSuscripcion,
  formatearArs,
  textoVigenciaSuscripcion,
} from "@/lib/suscripcion";
import { getSupabaseSessionConTiempo } from "@/lib/supabase/client";
import {
  cerrarSesionCompleta,
  cerrarSesionYBorrarDatosLocales,
} from "@/lib/sesionSalida";
import { cn } from "@/lib/utils";
import { useSyncStatus } from "@/hooks/useData";

function fecha(valor: string | null | undefined): string {
  if (!valor) return "Todavía no sincronizaste";
  const fechaObj = new Date(valor);
  if (Number.isNaN(fechaObj.getTime())) return "Todavía no sincronizaste";
  return formatDateTime(fechaObj.toISOString());
}

const MODOS_APARIENCIA: Array<{ value: string; label: string }> = [
  { value: "light", label: "Día" },
  { value: "dark", label: "Noche" },
  { value: "system", label: "Sistema" },
];

/**
 * Datos de la cuenta con la que se abrió la libreta.
 *
 * Sirve para confirmar que la sesión de Google es la correcta, ver el estado de
 * sincronización y cerrar sesión sin tener que buscar la opción en Administración.
 */
export default function CuentaPage() {
  const { toast } = useToast();
  const { theme, setTheme } = useTheme();
  const { esAdmin } = useAcceso();
  const sync = useSyncStatus();
  const {
    suscripcion,
    cargando: cargandoSuscripcion,
    sinSql,
    diasRestantes,
    plan,
    saldo,
  } = useSuscripcion();

  const [email, setEmail] = useState<string | null>(null);
  const [nombre, setNombre] = useState<string | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);
  const [borrando, setBorrando] = useState(false);

  useEffect(() => {
    let activo = true;

    getSupabaseSessionConTiempo(5000).then((sesion) => {
      if (!activo || !sesion?.user) return;
      setEmail(sesion.user.email ?? null);
      const metadatos = (sesion.user.user_metadata ?? {}) as Record<
        string,
        unknown
      >;
      const nombreMeta =
        (typeof metadatos.full_name === "string" && metadatos.full_name) ||
        (typeof metadatos.name === "string" && metadatos.name) ||
        null;
      setNombre(nombreMeta);
    });

    return () => {
      activo = false;
    };
  }, []);

  const sincronizar = useCallback(async () => {
    setSincronizando(true);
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
      setSincronizando(false);
    }
  }, [toast]);

  const salir = useCallback(async () => {
    setSaliendo(true);
    // signOut con tope + limpieza de cache del rol/negocio + recarga completa.
    try {
      await cerrarSesionCompleta();
    } catch {
      setSaliendo(false);
      toast({
        title: "No pudimos cerrar sesión",
        description: "Probá de nuevo. Si sigue igual, recargá la página.",
        tone: "error",
      });
    }
  }, [toast]);

  const borrarDatosYSalir = useCallback(async () => {
    setBorrando(true);
    const resultado = await cerrarSesionYBorrarDatosLocales();
    setBorrando(false);
    setConfirmarBorrado(false);

    if (resultado.ok) return; // recarga a /login desde cerrarSesionCompleta

    if (resultado.motivo === "pendientes") {
      toast({
        title: "Sincronizá antes de borrar",
        description: `Tenés ${resultado.pendientes ?? 0} ${
          resultado.pendientes === 1 ? "cambio" : "cambios"
        } sin subir. La libreta no se borró.`,
        tone: "error",
      });
      return;
    }

    toast({
      title: "No pudimos borrar los datos locales",
      description: resultado.error ?? "Intentá de nuevo.",
      tone: "error",
    });
  }, [toast]);

  return (
    <div className="mx-auto max-w-[1100px] space-y-6 pb-4">
      <PageHeader
        backHref="/"
        eyebrow="Cuenta"
        title="Tu cuenta de Google"
        subtitle="La libreta está vinculada a esta cuenta. Con ella se respaldan los datos y se abren en otros equipos."
        size="lg"
      />

      <Card className="relative overflow-hidden rounded-[24px] border-line bg-surface shadow-[0_18px_45px_-34px_rgb(var(--ink)/0.5)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full border-[28px] border-accent/10"
        />
        <div className="relative space-y-5 p-5 md:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[15px] bg-accent-soft text-accent">
                <Mail className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-accent">
                  Cuenta vinculada
                </p>
                <p className="mt-1.5 break-words font-display text-[1.7rem] font-semibold leading-[1.05] tracking-[-0.025em] text-ink">
                  {email ?? "Cargando tu cuenta…"}
                </p>
                {nombre ? (
                  <p className="mt-1 text-sm text-ink-2">Hola, {nombre}.</p>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent">
                <BadgeCheck className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Sesión de Google
              </Badge>
              {sync.online ? (
                <Badge tone="accent">Con conexión</Badge>
              ) : (
                <Badge tone="neutral">Sin conexión</Badge>
              )}
            </div>
          </div>

          <div className="rounded-[14px] border border-line bg-paper/70 px-3.5 py-3">
            <p className="flex items-start gap-2.5 text-sm leading-relaxed text-ink-2">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Los datos de esta libreta son solo de esta cuenta. Si te equivocaste de
              cuenta, cerrá sesión y volvé a entrar con la correcta.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={sincronizar}
              loading={sincronizando}
              disabled={!sync.configured || !sync.authenticated}
              className="gap-2"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Sincronizar ahora
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={salir}
              loading={saliendo}
              className="gap-2 text-danger"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Cerrar sesión
            </Button>
          </div>
        </div>
      </Card>

      <CatalogoPublicoCard />

      <Link
        href="/cuenta/manual"
        className="focus-ring group block rounded-[22px] border border-line bg-surface p-5 transition-colors hover:border-accent/40 hover:bg-surface-2/70 md:p-6"
      >
        <div className="flex items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-accent-soft text-accent">
            <BookOpen className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-accent">
              Guía práctica
            </p>
            <h2 className="mt-1 font-display text-[1.65rem] font-semibold leading-tight tracking-[-0.025em] text-ink">
              Manual operativo
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-2">
              Qué hacer, qué evitar y atajos para cada rol. Con filtros por tema, perfil y búsqueda.
            </p>
          </div>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-ink-3" aria-hidden="true" />
      </Link>

      {esAdmin ? (
        <Card>
          <div className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Globe2 className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <h2 className="text-h2 text-ink">Mi Página Web</h2>
                <p className="mt-1 text-sm text-ink-2">
                  Editá la portada, los horarios, el contacto y los productos
                  destacados de tu landing. La vista previa es gratis;
                  publicarla requiere Pro, Premium o Founder.
                </p>
              </div>
            </div>
            <Link
              href="/mi-pagina"
              className={cn(
                buttonVariants({ variant: "primary", size: "sm" }),
                "shrink-0 gap-1.5",
              )}
            >
              Editar mi página
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="space-y-3 p-4 md:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <CreditCard
                className="h-5 w-5 text-accent"
                aria-hidden="true"
                strokeWidth={1.75}
              />
              <h2 className="text-h2 text-ink">Mi suscripción</h2>
            </div>
            <Badge
              tone={
                suscripcion
                  ? suscripcion.esPruebaPro
                    ? "accent"
                    : tonoEstadoSuscripcion(suscripcion.estadoEfectivo)
                  : "neutral"
              }
            >
              {suscripcion
                ? etiquetaEstadoSuscripcion(
                    suscripcion.estadoEfectivo,
                    suscripcion.esPruebaPro,
                  )
                : cargandoSuscripcion
                  ? "Cargando"
                  : "Sin datos"}
            </Badge>
          </div>

          {suscripcion ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-sm font-medium text-ink">
                  {textoVigenciaSuscripcion(suscripcion)}
                </p>
                <p className="text-sm text-ink-2">
                  Saldo{" "}
                  <span className="amount tabular text-h2 text-ink">
                    {formatearArs(saldo)}
                  </span>
                </p>
              </div>
              <p className="text-sm text-ink-3">
                Plan {plan?.nombre ?? suscripcion.plan.nombre} ·{" "}
                {suscripcion.esGratis || suscripcion.esPruebaPro
                  ? suscripcion.esPruebaPro
                    ? "Prueba gratis"
                    : "Gratis"
                  : `${formatearArs(plan?.precioUsd ?? suscripcion.plan.precioUsd)}/mes`}
              </p>
            </>
          ) : (
            <p className="text-sm text-ink-2">
              {cargandoSuscripcion
                ? "Cargando el estado de tu plan…"
                : "Todavía no pudimos leer tu plan. Entrá a Mi suscripción para ver el detalle y reintentar."}
            </p>
          )}

          {sinSql ? (
            <p className="rounded-md border border-amber/40 bg-amber-soft/60 px-3 py-2 text-sm text-amber">
              Falta aplicar el SQL de la Fase 4 (suscripciones) en Supabase.
            </p>
          ) : null}

          <Link
            href="/suscripcion"
            className="focus-ring inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
          >
            Ver mi suscripción
            <ChevronRight
              aria-hidden="true"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
          </Link>
        </div>
      </Card>

      {esAdmin ? <TarjetaReferidos /> : null}

      {esAdmin ? (
        <Card>
          <div className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <LifeBuoy className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <h2 className="text-h2 text-ink">Soporte y consultas</h2>
                <p className="mt-1 text-sm text-ink-2">
                  Abrí un ticket por una duda, una falla, un tema de plan/pago
                  o una carga de catálogo. Seguí la respuesta en la app.
                </p>
              </div>
            </div>
            <Link
              href="/soporte"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "shrink-0 gap-1.5",
              )}
            >
              Abrir soporte
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      ) : null}

      {esAdmin ? (
        <Card>
          <div className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Layers className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <h2 className="text-h2 text-ink">Productos pausados</h2>
                <p className="mt-1 text-sm text-ink-2">
                  Si la prueba Pro venció, los productos por encima de 30 quedan
                  pausados. Elegí cuáles 30 siguen activos sin perder ninguno.
                </p>
              </div>
            </div>
            <Link
              href="/cuenta/productos-pausados"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "shrink-0 gap-1.5",
              )}
            >
              Gestionar
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Ticket className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <h2 className="text-h2 text-ink">¿Tenés un código prepago?</h2>
              <p className="mt-1 text-sm text-ink-2">
                Canjealo en Mi suscripción para sumar días o saldo a tu plan.
              </p>
            </div>
          </div>
          <Link
            href="/suscripcion#codigo-prepago"
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "shrink-0 gap-1.5",
            )}
          >
            Canjear código
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </Card>

      <Card tone="flat" className="soft-raised">
        <div className="space-y-4 p-4 md:p-5">
          <div className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2 className="text-h2 text-ink">Apariencia</h2>
          </div>

          <p className="text-sm text-ink-2">
            Elegí el tema de toda la app. Los comprobantes que generes usan los
            mismos colores, papel y tipografía, tanto de día como de noche.
          </p>

          <Segmented
            value={theme}
            onChange={(valor) => setTheme(valor as TemaPreferencia)}
            options={MODOS_APARIENCIA}
            ariaLabel="Modo día o noche"
          />

          <div className="space-y-2 pt-1">
            <p className="text-sm font-medium text-ink">Tema de la libreta</p>
            <ThemeColorPicker />
            <p className="text-xs text-ink-2">
              Quince paletas en tres familias: clásicas, vivaces y gradiente.
              Cada una tiene su versión Día y Noche, con contraste verificado.
              Esta elección es <strong className="text-ink">sólo para este
              dispositivo</strong>: el catálogo público usa el tema del negocio,
              que se define en Mi perfil.
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <div className="space-y-3 p-4 md:p-5">
          <h2 className="text-h2 text-ink">Estado de la nube</h2>

          <dl className="space-y-2 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-3">Última sincronización</dt>
              <dd className="font-medium text-ink-2">
                {fecha(sync.lastSyncedAt)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-3">Cambios pendientes</dt>
              <dd className="font-medium text-ink-2 tabular">
                {sync.pendingCount}
                {sync.waitingCount > 0
                  ? ` · ${sync.waitingCount} esperando la venta`
                  : ""}
                {sync.failedCount > 0
                  ? ` · ${sync.failedCount} con error`
                  : ""}
              </dd>
            </div>
          </dl>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-start gap-2 text-sm text-ink-2">
              <Cloud
                className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                aria-hidden="true"
              />
              <p>La nube guarda una copia de tu libreta para abrirla en otro equipo.</p>
            </div>
            <div className="flex items-start gap-2 text-sm text-ink-2">
              <HardDrive
                className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                aria-hidden="true"
              />
              <p>En este dispositivo también queda una copia para trabajar sin internet.</p>
            </div>
            <div className="flex items-start gap-2 text-sm text-ink-2 sm:col-span-2">
              <Smartphone
                className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                aria-hidden="true"
              />
              <p>
                Para usar la libreta en otro teléfono, entrá con esta misma cuenta de
                Google.
              </p>
            </div>
          </div>

          <p className="text-sm text-ink-3">
            ¿Necesitás respaldar, restaurar o borrar los datos de este dispositivo?{" "}
            <Link
              href="/admin"
              className="font-semibold text-accent underline-offset-4 hover:underline"
            >
              Ir a Administración
            </Link>
            .
          </p>
        </div>
      </Card>

      <Card tone="flat" className="soft-raised border-danger/30">
        <div className="space-y-3 p-4 md:p-5">
          <div className="flex items-center gap-2">
            <HardDrive
              className="h-5 w-5 text-danger"
              aria-hidden="true"
              strokeWidth={1.75}
            />
            <h2 className="text-h2 text-ink">Datos locales de esta cuenta</h2>
          </div>
          <p className="text-sm text-ink-2">
            Esta libreta guarda una copia en el dispositivo para funcionar sin
            internet. Si el dispositivo es compartido, podés cerrar sesión y
            borrar esa copia local. <strong className="text-ink">La nube no se
            toca</strong>: al volver a entrar, se descarga de nuevo.
          </p>
          <p className="text-xs text-ink-3">
            Sólo se borra esta cuenta en este dispositivo. Si hay cambios sin
            sincronizar, la acción se bloquea para no perderlos.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => setConfirmarBorrado(true)}
            disabled={saliendo || borrando}
            className="gap-2 text-danger"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Cerrar sesión y borrar datos locales
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmarBorrado}
        onClose={() => setConfirmarBorrado(false)}
        onConfirm={() => void borrarDatosYSalir()}
        title="¿Borrar los datos locales de esta cuenta?"
        description="Se van a borrar de este dispositivo los clientes, ventas, pagos, cuotas y la cola local de esta cuenta. La copia en la nube no se toca. Esta acción no se puede deshacer."
        confirmLabel="Borrar y cerrar sesión"
        tone="danger"
        loading={borrando}
      />
    </div>
  );
}

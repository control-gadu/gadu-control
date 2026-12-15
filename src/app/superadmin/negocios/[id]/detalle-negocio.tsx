"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  Copy,
  Crown,
  ExternalLink,
  Globe2,
  Pencil,
  RefreshCw,
  Rocket,
  Users,
  Wallet,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/input";
import { ProgressBar } from "@/components/ui/progress";
import { ListSkeleton } from "@/components/ui/skeleton";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  CargarSaldoSheet,
} from "@/components/superadmin/suscripciones/cargar-saldo-sheet";
import { CodigoGaduCard } from "@/components/superadmin/codigo-gadu-card";
import { CatalogoAnaliticaNegocio } from "@/components/superadmin/catalogo-analitica-negocio";
import {
  ReciboSheet,
  type ReciboPago,
} from "@/components/superadmin/suscripciones/recibo-sheet";
import {
  textoMotivoBloqueo,
} from "@/components/superadmin/suscripciones/panelHelpers";
import { formatDateShort } from "@/lib/format";
import {
  etiquetaEstadoSuscripcion,
  formatearArs,
  type PlanSuscripcion,
} from "@/lib/suscripcion";
import {
  actualizarModulos,
  type ModulosNegocio,
} from "@/lib/modulosNube";
import {
  listarNegociosAdmin,
  marcarFounder,
  marcarPlan,
  type NegocioAdmin,
  type ResultadoCargarSaldo,
} from "@/lib/suscripcionNube";
import { linkActivacionSuperadmin, type PlanUpgrade } from "@/lib/planPro";
import { listarSaludNegocios } from "@/lib/saludNube";
import { cn } from "@/lib/utils";

function diasDesde(fecha: string | null | undefined): number | null {
  if (!fecha) return null;
  const instante = new Date(fecha).getTime();
  if (!Number.isFinite(instante)) return null;
  return Math.max(0, Math.floor((Date.now() - instante) / 86_400_000));
}

function tonoEstado(negocio: NegocioAdmin): BadgeTone {
  if (negocio.suscripcion.bloqueada) return "danger";
  if (negocio.suscripcion.estadoEfectivo === "trial") return "amber";
  if (negocio.suscripcion.estadoEfectivo === "activo") return "accent";
  return "neutral";
}

function textoLicencia(negocio: NegocioAdmin): string {
  const partes = ["Licencia Founder"];
  if (negocio.suscripcion.lifetimeOtorgadoEn) {
    partes.push(formatDateShort(negocio.suscripcion.lifetimeOtorgadoEn));
  }
  if (negocio.suscripcion.lifetimeMotivo) {
    partes.push(negocio.suscripcion.lifetimeMotivo);
  }
  return partes.join(" · ");
}

function textoPlan(plan: PlanSuscripcion | null): string {
  if (!plan) return "Sin plan";
  const partes = [plan.nombre, `${formatearArs(plan.precioUsd)}/mes`];
  if (plan.precioBaseUsd) partes.push(`USD ${plan.precioBaseUsd}`);
  return partes.join(" · ");
}

function limiteTexto(
  usados: number,
  limite: number | undefined,
  ilimitado: boolean,
): string {
  if (ilimitado) return `${usados} · sin tope`;
  if (limite === undefined) return `${usados}`;
  return `${usados} / ${limite}`;
}

function progreso(
  usados: number,
  limite: number | undefined,
  ilimitado: boolean,
): number {
  if (ilimitado || !limite || limite <= 0) return 0;
  return Math.min(1, usados / limite);
}

export interface DetalleNegocioProps {
  negocioId: string;
}

/**
 * Detalle administrativo de un negocio (superadmin).
 *
 * Lee los dos RPC que ya usa la lista (`admin_negocios` y
 * `admin_negocios_salud`) una sola vez al montar. No consulta clientes,
 * ventas ni la libreta del negocio.
 */
export function DetalleNegocio({ negocioId }: DetalleNegocioProps) {
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const planQuery = searchParams.get("plan");
  const origen = searchParams.get("origen");
  const planSugerido: PlanUpgrade | null =
    planQuery === "pro" || planQuery === "premium" ? planQuery : null;
  const [negocio, setNegocio] = useState<NegocioAdmin | null>(null);
  const [ultimaActividad, setUltimaActividad] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noEncontrado, setNoEncontrado] = useState(false);

  const [saldoPara, setSaldoPara] = useState<NegocioAdmin | null>(null);
  const [recibo, setRecibo] = useState<ReciboPago | null>(null);
  const [founderAbierto, setFounderAbierto] = useState(false);
  const [motivoFounder, setMotivoFounder] = useState("");
  const [founderBusy, setFounderBusy] = useState(false);
  const [modulosAbierto, setModulosAbierto] = useState(false);
  const [modulosEdit, setModulosEdit] = useState<ModulosNegocio | null>(null);
  const [guardandoModulos, setGuardandoModulos] = useState(false);
  /** Cambio de plan Freemium/Pro/Premium. */
  const [planBusy, setPlanBusy] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    setNoEncontrado(false);

    const [resultado, salud] = await Promise.all([
      listarNegociosAdmin(),
      listarSaludNegocios(),
    ]);
    setCargando(false);

    if (!resultado.ok) {
      setNegocio(null);
      setError(resultado.error ?? "No pudimos leer los negocios.");
      return;
    }

    const encontrado = resultado.negocios.find((fila) => fila.id === negocioId);
    if (!encontrado) {
      setNegocio(null);
      setNoEncontrado(true);
      return;
    }

    setNegocio(encontrado);
    setUltimaActividad(
      salud.ok
        ? salud.negocios.find((fila) => fila.negocioId === negocioId)
            ?.ultimaActividad ?? null
        : null,
    );
  }, [negocioId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const copiar = async (valor: string | null | undefined, etiqueta: string) => {
    const texto = valor?.trim();
    if (!texto) {
      toast({ title: `No hay ${etiqueta} para copiar`, tone: "info" });
      return;
    }
    try {
      await navigator.clipboard.writeText(texto);
      toast({ title: `${etiqueta} copiado`, tone: "success" });
    } catch {
      toast({
        title: "No pudimos copiar",
        description: "Copialo manualmente desde la ficha.",
        tone: "error",
      });
    }
  };

  const abrirSaldo = () => {
    if (!negocio) return;
    setSaldoPara(negocio);
  };

  const alCargarSaldo = async (
    resultado: ResultadoCargarSaldo,
    monto: number,
  ) => {
    if (!negocio) return;
    const saldo =
      resultado.saldoDisponible ?? negocio.suscripcion.saldoDisponible;

    setSaldoPara(null);
    setRecibo({
      negocio,
      monto,
      saldoDisponible: saldo,
      fechaVencimiento: resultado.fechaVencimiento ?? null,
      plan: resultado.plan ?? negocio.plan,
      fecha: new Date(),
    });
    toast({
      title: "Saldo cargado",
      description: `${formatearArs(monto)} acreditados · nuevo saldo ${formatearArs(
        saldo,
      )}.`,
      tone: "success",
    });
    await cargar();
  };

  const abrirFounder = () => {
    if (!negocio) return;
    setMotivoFounder("");
    setFounderAbierto(true);
  };

  const confirmarFounder = async () => {
    if (!negocio) return;
    const quitar = negocio.suscripcion.esLifetime;
    setFounderBusy(true);
    const resultado = await marcarFounder(
      negocio.id,
      !quitar,
      motivoFounder.trim() || null,
    );
    setFounderBusy(false);

    if (!resultado.ok) {
      toast({
        title: "No pudimos cambiar la licencia",
        description: resultado.error ?? "Intentá de nuevo.",
        tone: "error",
      });
      return;
    }

    setFounderAbierto(false);
    setMotivoFounder("");
    toast({
      title: quitar ? "Licencia Founder quitada" : "Negocio marcado como Founder",
      tone: "success",
    });
    await cargar();
  };

  const abrirModulos = () => {
    if (!negocio) return;
    setModulosEdit({ ...negocio.modulos });
    setModulosAbierto(true);
  };

  const guardarModulos = async () => {
    if (!negocio || !modulosEdit) return;
    setGuardandoModulos(true);
    const resultado = await actualizarModulos(negocio.id, modulosEdit);
    setGuardandoModulos(false);

    if (!resultado.ok) {
      toast({
        title: "No pudimos guardar los módulos",
        description: resultado.error ?? "Intentá de nuevo.",
        tone: "error",
      });
      return;
    }

    setModulosAbierto(false);
    toast({ title: "Módulos actualizados", tone: "success" });
    await cargar();
  };

  const cambiarPlan = async (planCodigo: "freemium" | "pro" | "premium") => {
    if (!negocio || planBusy) return;
    if (negocio.planCodigo === planCodigo) return;
    setPlanBusy(true);
    const resultado = await marcarPlan(negocio.id, planCodigo);
    setPlanBusy(false);

    if (!resultado.ok) {
      toast({
        title: "No pudimos cambiar el plan",
        description: resultado.error ?? "Intentá de nuevo.",
        tone: "error",
      });
      return;
    }

    toast({
      title: `Plan ${resultado.planNombre ?? planCodigo} activado`,
      description:
        resultado.saldoAcreditado && resultado.saldoAcreditado > 0
          ? `Se acreditaron ${formatearArs(resultado.saldoAcreditado)} de saldo para el período. Landing y topes actualizados.`
          : resultado.liberaLanding
            ? "Landing habilitada, topes actualizados y QR disponible."
            : "Topes de Freemium aplicados. La landing quedó en vista previa.",
      tone: "success",
    });
    await cargar();
  };

  const planParaLink: PlanUpgrade =
    planSugerido ?? (negocio?.planCodigo === "premium" ? "premium" : "pro");
  const linkActivacion = negocio
    ? linkActivacionSuperadmin(
        negocio.id,
        planParaLink,
        typeof window !== "undefined" ? window.location.origin : undefined,
      )
    : null;

  const salud = (() => {
    if (!negocio) return { tono: "neutral" as BadgeTone, etiqueta: "Sin datos" };
    if (
      negocio.suscripcion.bloqueada ||
      negocio.suscripcion.estadoEfectivo === "vencido" ||
      negocio.suscripcion.motivo === "sin_saldo"
    ) {
      return { tono: "danger" as BadgeTone, etiqueta: "Crítico" };
    }
    if (
      negocio.suscripcion.estadoEfectivo === "trial" &&
      negocio.suscripcion.diasRestantes <= 7
    ) {
      return { tono: "amber" as BadgeTone, etiqueta: "En riesgo" };
    }
    const dias = diasDesde(ultimaActividad);
    if (dias !== null && dias > 7) {
      return { tono: "amber" as BadgeTone, etiqueta: "En riesgo" };
    }
    return { tono: "accent" as BadgeTone, etiqueta: "Saludable" };
  })();

  const quitarFounder = Boolean(negocio?.suscripcion.esLifetime);
  const motivoBloqueo = negocio
    ? textoMotivoBloqueo(negocio.suscripcion.motivo)
    : null;

  const acciones = (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() => void cargar()}
        loading={cargando}
        iconLeft={<RefreshCw className="h-4 w-4" />}
      >
        Actualizar
      </Button>
      <Link
        href="/superadmin/ingresos"
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "gap-1.5")}
      >
        Ingresos
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        backHref="/superadmin/negocios"
        eyebrow="Superadmin / Negocios"
        title={negocio?.nombreNegocio ?? "Detalle del negocio"}
        subtitle={
          negocio
            ? negocio.slug
              ? `/catalogo/${negocio.slug}`
              : "Sin catálogo público"
            : "Información administrativa del negocio."
        }
        action={acciones}
      />

      {cargando && !negocio ? (
        <ListSkeleton rows={5} />
      ) : error ? (
        <Card className="p-5">
          <p className="text-sm text-danger">{error}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void cargar()}
            loading={cargando}
          >
            Reintentar
          </Button>
        </Card>
      ) : noEncontrado || !negocio ? (
        <Card className="p-8 text-center">
          <p className="font-semibold text-ink">Negocio no encontrado</p>
          <p className="mt-1 text-sm text-ink-2">
            El enlace no corresponde a un negocio visible para esta cuenta.
          </p>
          <Link
            href="/superadmin/negocios"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-4")}
          >
            Volver a Negocios
          </Link>
        </Card>
      ) : (
        <>
          <Card>
            <div className="space-y-4 p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-3">
                    Identidad
                  </p>
                  <h2 className="mt-1 font-display text-2xl text-ink">
                    {negocio.nombreNegocio}
                  </h2>
                  <p className="mt-1 text-sm text-ink-2">
                    {negocio.dueno.nombre ?? "Sin nombre"} ·{" "}
                    {negocio.dueno.email ?? "Sin email"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {negocio.suscripcion.esLifetime ? (
                    <Badge tone="amber" className="border border-amber/40">
                      FOUNDER
                    </Badge>
                  ) : null}
                  <Badge tone={tonoEstado(negocio)}>
                    {etiquetaEstadoSuscripcion(negocio.suscripcion.estadoEfectivo)}
                  </Badge>
                  <Badge tone={salud.tono}>{salud.etiqueta}</Badge>
                </div>
              </div>

              <dl className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-xs text-ink-3">Dueño</dt>
                  <dd className="mt-0.5 break-words text-sm text-ink-2">
                    {negocio.dueno.email ?? "Sin email"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-3">Teléfono</dt>
                  <dd className="mt-0.5 text-sm text-ink-2">
                    {negocio.dueno.telefono ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-3">Creado</dt>
                  <dd className="mt-0.5 text-sm text-ink-2">
                    {negocio.creadoEn ? formatDateShort(negocio.creadoEn) : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-3">Última actividad</dt>
                  <dd className="mt-0.5 text-sm text-ink-2">
                    {ultimaActividad ? formatDateShort(ultimaActividad) : "—"}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                {negocio.slug ? (
                  <Link
                    href={`/catalogo/${negocio.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className={cn(
                      buttonVariants({ variant: "outline", size: "sm" }),
                      "gap-1.5",
                    )}
                  >
                    Ver catálogo
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void copiar(negocio.id, "ID")}
                  iconLeft={<Copy className="h-3.5 w-3.5" />}
                >
                  Copiar ID
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void copiar(negocio.slug, "slug")}
                  iconLeft={<Copy className="h-3.5 w-3.5" />}
                >
                  Copiar slug
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            <div className="space-y-4 p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                    <Rocket className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-h2 text-ink">Plan del comercio</h2>
                      <Badge tone={negocio.planPro ? "accent" : "neutral"}>
                        {negocio.plan?.nombre ?? negocio.planCodigo ?? "Freemium"}
                      </Badge>
                    </div>
                    <p className="mt-1 max-w-2xl text-sm text-ink-2">
                      Elegí el plan del comercio. Pro y Premium habilitan la
                      landing pública <code>/{negocio.slug ?? "slug"}</code> con
                      QR; Freemium deja la landing en vista previa.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["freemium", "Freemium", "30 productos · 1/1"],
                      ["pro", "Pro", "300 productos · 2/2"],
                      ["premium", "Premium", "1.000 productos · 10/10"],
                    ] as const
                  ).map(([codigo, label, detalle]) => {
                    const activo = (negocio.planCodigo ?? "freemium") === codigo;
                    const sugerido = planSugerido === codigo;
                    return (
                      <button
                        key={codigo}
                        type="button"
                        onClick={() => void cambiarPlan(codigo)}
                        disabled={planBusy || activo}
                        data-plan-sugerido={sugerido ? "true" : undefined}
                        className={cn(
                          "focus-ring min-h-[44px] flex-1 rounded-md border px-3 py-2 text-left text-sm transition-colors disabled:opacity-80",
                          activo
                            ? "border-accent bg-accent-soft/60 text-accent"
                            : sugerido
                              ? "border-accent/60 bg-accent-soft/30 text-ink"
                              : "border-line bg-surface text-ink-2 hover:bg-surface-2",
                        )}
                      >
                        <span className="block font-semibold">{label}</span>
                        <span className="block text-[11px] text-ink-3">
                          {detalle}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {planSugerido ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2 text-sm text-ink-2">
                  <span>
                    Link de activación recibido para el Plan{" "}
                    <strong className="text-ink">
                      {planSugerido === "premium" ? "Premium" : "Pro"}
                    </strong>
                    {origen === "activacion" ? " · origen WhatsApp" : ""}.
                    No se cambió nada automáticamente.
                  </span>
                  {linkActivacion ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void copiar(linkActivacion, "Link de activación")
                      }
                      iconLeft={<Copy className="h-3.5 w-3.5" />}
                    >
                      Copiar link
                    </Button>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
                {negocio.slug ? (
                  <Link
                    href={`/${negocio.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className={cn(
                      buttonVariants({ variant: "outline", size: "sm" }),
                      "gap-1.5",
                      !negocio.landingPublicada && "pointer-events-none opacity-50",
                    )}
                  >
                    Ver landing
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                ) : null}
                {linkActivacion ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void copiar(linkActivacion, "Link de activación")
                    }
                    iconLeft={<Copy className="h-3.5 w-3.5" />}
                  >
                    Copiar link de activación
                  </Button>
                ) : null}
                <span className="flex items-center gap-1.5 text-xs text-ink-3">
                  <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {negocio.landingPublicada
                    ? "Landing publicada"
                    : "Landing sin publicar"}
                </span>
              </div>
            </div>
          </Card>

          <CodigoGaduCard
            negocioId={negocio.id}
            nombreNegocio={negocio.nombreNegocio}
            planCodigo={negocio.planCodigo}
            esFounder={negocio.suscripcion.esLifetime}
          />

          <CatalogoAnaliticaNegocio negocioId={negocio.id} />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <div className="space-y-4 p-4 md:p-5">
                <div className="flex items-center gap-2">
                  <Wallet className="h-5 w-5 text-accent" aria-hidden="true" />
                  <h2 className="text-h2 text-ink">Suscripción</h2>
                </div>

                <dl className="space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-ink-3">Plan</dt>
                    <dd className="text-right font-medium text-ink-2">
                      {textoPlan(negocio.plan)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-ink-3">Saldo</dt>
                    <dd className="tabular font-medium text-ink">
                      {negocio.suscripcion.esLifetime
                        ? "Sin cargo"
                        : formatearArs(negocio.suscripcion.saldoDisponible)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-ink-3">Vence</dt>
                    <dd className="font-medium text-ink-2">
                      {negocio.suscripcion.esLifetime
                        ? "Nunca"
                        : negocio.suscripcion.fechaVencimiento
                          ? formatDateShort(negocio.suscripcion.fechaVencimiento)
                          : "—"}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-ink-3">Días restantes</dt>
                    <dd className="tabular font-medium text-ink-2">
                      {negocio.suscripcion.esLifetime ||
                      negocio.suscripcion.esGratis
                        ? "Sin vencimiento"
                        : negocio.suscripcion.diasRestantes}
                    </dd>
                  </div>
                  {motivoBloqueo ? (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-ink-3">Bloqueo</dt>
                      <dd className="font-medium text-danger">{motivoBloqueo}</dd>
                    </div>
                  ) : null}
                  {negocio.suscripcion.esLifetime ? (
                    <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-xs text-amber">
                      {textoLicencia(negocio)}
                    </p>
                  ) : null}
                </dl>

                <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={abrirSaldo}
                    disabled={negocio.suscripcion.esLifetime}
                    iconLeft={<Wallet className="h-4 w-4" />}
                  >
                    Cargar saldo
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={abrirFounder}
                    iconLeft={<Crown className="h-4 w-4" />}
                  >
                    {quitarFounder ? "Quitar Founder" : "Hacer Founder"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={abrirModulos}
                    iconLeft={<Pencil className="h-4 w-4" />}
                  >
                    Editar módulos
                  </Button>
                </div>
              </div>
            </Card>

            <Card>
              <div className="space-y-4 p-4 md:p-5">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-accent" aria-hidden="true" />
                  <h2 className="text-h2 text-ink">Equipo</h2>
                </div>

                <p className="text-sm text-ink-2">
                  Uso actual del plan:{" "}
                  <strong className="text-ink">
                    {negocio.uso.administradores} admin ·{" "}
                    {negocio.uso.empleados} empleadas ·{" "}
                    {negocio.uso.revendedores} revendedoras
                  </strong>
                  .
                </p>

                <div className="space-y-3 border-t border-line pt-4">
                  <div>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-ink-2">Empleadas</span>
                      <span className="tabular text-ink">
                        {limiteTexto(
                          negocio.uso.empleados,
                          negocio.plan?.limiteEmpleados,
                          negocio.suscripcion.limitesIlimitados,
                        )}
                      </span>
                    </div>
                    <ProgressBar
                      value={progreso(
                        negocio.uso.empleados,
                        negocio.plan?.limiteEmpleados,
                        negocio.suscripcion.limitesIlimitados,
                      )}
                      ariaLabel="Uso de empleadas"
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-ink-2">Revendedoras</span>
                      <span className="tabular text-ink">
                        {limiteTexto(
                          negocio.uso.revendedores,
                          negocio.plan?.limiteRevendedores,
                          negocio.suscripcion.limitesIlimitados,
                        )}
                      </span>
                    </div>
                    <ProgressBar
                      value={progreso(
                        negocio.uso.revendedores,
                        negocio.plan?.limiteRevendedores,
                        negocio.suscripcion.limitesIlimitados,
                      )}
                      ariaLabel="Uso de revendedoras"
                      className="mt-1"
                    />
                  </div>
                </div>

                <p className="rounded-md border border-line bg-surface-2/50 px-3 py-2 text-xs text-ink-2">
                  El detalle nominal del equipo (nombres y roles) queda para una
                  etapa futura; esta vista sólo muestra conteos y topes.
                </p>
              </div>
            </Card>
          </div>
        </>
      )}

      <CargarSaldoSheet
        negocio={saldoPara}
        onClose={() => setSaldoPara(null)}
        onSuccess={alCargarSaldo}
      />
      <ReciboSheet recibo={recibo} onClose={() => setRecibo(null)} />

      <ConfirmDialog
        open={founderAbierto}
        onClose={() => {
          if (!founderBusy) setFounderAbierto(false);
        }}
        onConfirm={() => void confirmarFounder()}
        title={quitarFounder ? "Quitar licencia Founder" : "Marcar como Founder"}
        description={
          negocio
            ? `${negocio.nombreNegocio} · ${negocio.dueno.email ?? "sin email"}`
            : undefined
        }
        confirmLabel={quitarFounder ? "Quitar Founder" : "Marcar Founder"}
        tone={quitarFounder ? "danger" : "default"}
        loading={founderBusy}
      >
        <div className="space-y-4">
          <p className="rounded-md border border-line bg-surface-2/50 px-3 py-2.5 text-sm text-ink-2">
            {quitarFounder
              ? "El negocio vuelve al ciclo normal de facturación y puede bloquearse por saldo o vencimiento."
              : "Le damos licencia gratis de por vida: no vence, no se bloquea por saldo y no tiene tope de equipo."}
          </p>
          <Field
            label={quitarFounder ? "Motivo de la baja (opcional)" : "Motivo (opcional)"}
            htmlFor="detalle-founder-motivo"
            hint="Queda guardado en la auditoría de la plataforma."
          >
            <Input
              id="detalle-founder-motivo"
              value={motivoFounder}
              onChange={(evento) => setMotivoFounder(evento.target.value)}
              placeholder="Ej.: clienta fundadora 2027"
              maxLength={280}
              autoComplete="off"
              disabled={founderBusy}
            />
          </Field>
        </div>
      </ConfirmDialog>

      <Sheet
        open={modulosAbierto}
        onClose={() => {
          if (!guardandoModulos) setModulosAbierto(false);
        }}
        title="Módulos de la app"
        description={
          negocio
            ? `Feature flags de ${negocio.nombreNegocio}.`
            : "Feature flags del negocio."
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setModulosAbierto(false)}
              disabled={guardandoModulos}
            >
              Cancelar
            </Button>
            <Button onClick={() => void guardarModulos()} loading={guardandoModulos}>
              Guardar módulos
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {(
            [
              ["catalogo", "Catálogo", "Productos, stock y link público."],
              ["variantes", "Variantes", "Colores y selector de variantes."],
              ["pitchMode", "Pitch Mode", "Modo presentación para inversores."],
            ] as const
          ).map(([clave, label, hint]) => {
            const activo = modulosEdit?.[clave] === true;
            return (
              <button
                key={clave}
                type="button"
                role="switch"
                aria-checked={activo}
                onClick={() =>
                  setModulosEdit((actual) =>
                    actual ? { ...actual, [clave]: !activo } : actual,
                  )
                }
                className="flex w-full items-center justify-between gap-4 rounded-lg border border-line px-4 py-3 text-left transition hover:bg-surface-2"
              >
                <span>
                  <span className="block text-sm font-semibold text-ink">{label}</span>
                  <span className="mt-0.5 block text-xs text-ink-2">{hint}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={
                    activo
                      ? "relative h-6 w-11 shrink-0 rounded-full bg-accent"
                      : "relative h-6 w-11 shrink-0 rounded-full bg-line-strong"
                  }
                >
                  <span
                    className={
                      activo
                        ? "absolute left-6 top-1 h-4 w-4 rounded-full bg-white shadow-sm"
                        : "absolute left-1 top-1 h-4 w-4 rounded-full bg-white shadow-sm"
                    }
                  />
                </span>
              </button>
            );
          })}
        </div>
      </Sheet>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CalendarClock,
  Copy,
  CreditCard,
  Crown,
  Gift,
  MessageCircle,
  RefreshCw,
  Ticket,
  Wallet,
} from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import {
  porcentajeUso,
  textoUso,
  tonoEstadoSuscripcion,
  tonoUso,
} from "@/components/suscripcion/helpers";
import { TarjetaReferidos } from "@/components/cuenta/tarjeta-referidos";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { ContratarPlan } from "@/components/suscripcion/contratar-plan";
import { PlanProCard } from "@/components/suscripcion/PlanProCard";
import { TrialProCard } from "@/components/suscripcion/TrialProCard";
import { useConfiguracionCobro } from "@/hooks/useConfiguracionCobro";
import { useContadorPro } from "@/hooks/useContadorPro";
import { usePlanPro } from "@/hooks/usePlanPro";
import { canjearCupon, mensajeCanjeCupon } from "@/lib/cuponesNube";
import { formatDateShort } from "@/lib/format";
import { linkCobroPro } from "@/lib/mensajeCobro";
import { MARCA } from "@/lib/marca";
import { leerPuente } from "@/lib/puenteTurnos";
import {
  etiquetaOrigen,
  origenDeBusqueda,
  rutaConOrigen,
  urlTurnosDesdeControl,
  type OrigenGadu,
} from "@/lib/turnosContexto";
import {
  consultarPruebaProGlobal,
  iniciarPruebaPro,
  mensajeErrorPrueba,
} from "@/lib/pruebaProNube";
import {
  esLicenciaFounder,
  etiquetaEstadoSuscripcion,
  formatearArs,
  mensajeBloqueo,
  textoVigenciaSuscripcion,
} from "@/lib/suscripcion";
import { cn } from "@/lib/utils";

/**
 * Pantalla "Mi suscripción" (Fase 4).
 *
 * Es la cara visible del plan: estado, días restantes, saldo a favor, uso del
 * equipo y los datos para cargar saldo. Se puede abrir aunque la cuenta esté
 * bloqueada: es justamente donde se resuelve.
 *
 * Los datos de cobro se leen de la configuración de plataforma editable en
 * Superadmin; si la migración todavía no está aplicada, `pagosInfo.ts` usa las
 * variables de entorno como fallback.
 */

const SQL_FASE_4 = "supabase/sql/fase4-suscripciones.sql";

function copiarConSeleccion(texto: string): boolean {
  if (typeof document === "undefined") return false;

  try {
    const area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copiado = document.execCommand("copy");
    document.body.removeChild(area);
    return copiado;
  } catch {
    return false;
  }
}

async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    /* permiso denegado: probamos el fallback */
  }
  return copiarConSeleccion(texto);
}

export default function SuscripcionPage() {
  const {
    acceso,
    esAdmin,
    negocioId,
    nombreNegocio,
    slug,
    refrescar: refrescarAcceso,
  } = useAcceso();
  const email = acceso?.email ?? null;
  const searchParams = useSearchParams();
  const {
    suscripcion,
    cargando,
    error,
    sinSql,
    bloqueado,
    motivo,
    diasRestantes,
    diasVisiblesRestantes,
    enGracia,
    plan,
    saldo,
    uso,
    limites,
    refrescar,
  } = useSuscripcion();
  const { toast } = useToast();
  const cobro = useConfiguracionCobro();
  const planPro = usePlanPro(negocioId, suscripcion?.consultadoEn);
  const contadorPublico = useContadorPro();
  const [sheetAbierto, setSheetAbierto] = useState(false);
  const [codigoPrepago, setCodigoPrepago] = useState(
    () => searchParams.get("codigo")?.trim().toUpperCase() ?? "",
  );
  const origenQuery = origenDeBusqueda(searchParams);
  const [origenActivo, setOrigenActivo] = useState<OrigenGadu | null>(
    origenQuery,
  );
  const [canjeando, setCanjeando] = useState(false);
  const [iniciandoPrueba, setIniciandoPrueba] = useState(false);
  const [pruebaProHabilitada, setPruebaProHabilitada] = useState(false);

  const refrescarPruebaProGlobal = useCallback(async () => {
    const estado = await consultarPruebaProGlobal();
    setPruebaProHabilitada(estado.habilitada === true);
  }, []);

  // El flag global se relee al montar y cada vez que se actualiza la
  // suscripción (por ejemplo, tras iniciar la prueba o reintentar la carga).
  // Arranca en false: si la RPC falla o todavía no existe, la oferta no se muestra.
  useEffect(() => {
    void refrescarPruebaProGlobal();
  }, [suscripcion?.consultadoEn, refrescarPruebaProGlobal]);

  useEffect(() => {
    if (origenQuery) {
      setOrigenActivo(origenQuery);
      return;
    }

    // Si no vino en la URL, un puente activo de Turnos sigue siendo contexto
    // válido. No copiamos negocio/tel/email: solo el origen.
    const puente = leerPuente();
    setOrigenActivo(puente?.origen === "turnos" ? "turnos" : null);
  }, [origenQuery]);

  const hrefConOrigen = (ruta: string) =>
    (origenActivo && rutaConOrigen(ruta, origenActivo)) || ruta;
  const urlVolverTurnos = urlTurnosDesdeControl(MARCA.turnosUrl);

  async function iniciarPrueba() {
    setIniciandoPrueba(true);
    const resultado = await iniciarPruebaPro();
    setIniciandoPrueba(false);

    if (!resultado.ok) {
      toast({
        title: "No pudimos iniciar la prueba",
        description: mensajeErrorPrueba(resultado.motivo),
        tone: "error",
      });
      return;
    }

    toast({
      title: "Prueba Pro activada",
      description: resultado.proTrialHasta
        ? `Tenés Pro hasta el ${formatDateShort(resultado.proTrialHasta)}.`
        : "Tenés 15 días de Pro.",
      tone: "success",
    });

    await refrescar();
    await refrescarAcceso();
    await refrescarPruebaProGlobal();
  }

  const abrirCobro = () => setSheetAbierto(true);
  const cerrarCobro = () => setSheetAbierto(false);

  const canjear = async () => {
    if (!codigoPrepago.trim()) return;
    setCanjeando(true);
    const resultado = await canjearCupon(codigoPrepago);
    setCanjeando(false);
    if (!resultado.ok) {
      toast({
        title: "No pudimos canjear el código",
        description: mensajeCanjeCupon(resultado.motivo, resultado.error),
        tone: "error",
      });
      return;
    }
    setCodigoPrepago("");
    if (resultado.esLifetime) {
      toast({
        title: "Cuenta Founder",
        description:
          "Tu cuenta tiene licencia de por vida; no necesita canjear códigos.",
        tone: "info",
      });
      await Promise.all([refrescar(), refrescarAcceso()]);
      return;
    }
    const fechaVisible = resultado.fechaVisibleHasta
      ? formatDateShort(resultado.fechaVisibleHasta)
      : null;
    const detalle = [
      fechaVisible
        ? `Tu ciclo visible queda hasta el ${fechaVisible}`
        : `Sumamos ${resultado.diasAgregados ?? 0} días`,
      resultado.montoAgregado
        ? `y ${formatearArs(resultado.montoAgregado)} de saldo`
        : "",
      resultado.planNombre ? `· plan ${resultado.planNombre}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    toast({
      title: "Código canjeado",
      description: `${detalle}.`,
      tone: "success",
    });
    await refrescar();
    await refrescarAcceso();
  };

  const nombreDelNegocio = suscripcion?.nombreNegocio ?? nombreNegocio;
  const planActual = suscripcion?.plan ?? plan;
  const precioPlan =
    planPro.datos?.precioPactadoArs ?? planActual?.precioUsd ?? 0;
  const precioContratar =
    planPro.datos?.precioPactadoArs ??
    contadorPublico.contador?.precioArs ??
    null;
  const usoActual = uso ?? suscripcion?.uso ?? null;
  const limitesActuales = limites ?? suscripcion?.limites ?? null;
  const vencida = suscripcion?.vencida ?? motivo === "vencida";
  // Fase B: licencia Founder/Lifetime — no vence, no cobra y no tiene topes.
  const esFounder = esLicenciaFounder(suscripcion);
  const diasCicloVisible =
    suscripcion?.diasVisiblesRestantes ?? diasVisiblesRestantes ?? diasRestantes;
  const enGraciaCiclo = suscripcion?.enGracia === true || enGracia;
  const avisarCiclo =
    Boolean(suscripcion) &&
    !esFounder &&
    suscripcion?.esGratis !== true &&
    !suscripcion?.bloqueada &&
    (enGraciaCiclo || diasCicloVisible <= 5);
  const limitesIlimitados =
    esFounder || suscripcion?.limitesIlimitados === true;
  const whatsapp = !cobro.cargando && cobro.whatsapp?.trim()
    ? linkCobroPro(cobro.whatsapp, {
        comercio: nombreDelNegocio,
        slug,
        cuenta: email,
        plan: planActual?.nombre ?? "Pro",
        cupo: planPro.datos?.cupoNumero ?? null,
        tramo: planPro.datos?.tramo ?? null,
        monto:
          planPro.datos?.precioPactadoArs ??
          contadorPublico.contador?.precioArs ??
          precioPlan,
        alias: cobro.alias,
        cbu: cobro.cbu,
        vence: suscripcion?.fechaVisibleHasta
          ? formatDateShort(suscripcion.fechaVisibleHasta)
          : null,
        referencia: planPro.datos?.cupoNumero
          ? `CUPO-${planPro.datos.cupoNumero}`
          : slug
            ? `PRO-${slug}`
            : null,
        garantia: true,
        sinPermanencia: true,
      })
    : null;

  async function copiar(etiqueta: string, valor: string) {
    const ok = await copiarTexto(valor);
    toast({
      title: ok ? `${etiqueta} copiado` : "No pudimos copiar",
      description: ok
        ? "Ya lo tenés en el portapapeles."
        : "Seleccioná el dato y copialo a mano.",
      tone: ok ? "success" : "error",
    });
  }

  const header = (
    <PageHeader
      backHref={hrefConOrigen("/inicio")}
      eyebrow="Suscripción"
      title="Mi suscripción"
      subtitle={
        nombreDelNegocio
          ? `Plan, saldo y pagos de ${nombreDelNegocio}.`
          : "Plan, saldo y pagos de tu negocio."
      }
    />
  );

  if (cargando && !suscripcion) {
    return (
      <div className="space-y-5 pb-8" aria-busy="true">
        {header}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <div className="space-y-3 p-4 md:p-5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-8 w-44" />
              <Skeleton className="h-14 w-32" />
              <Skeleton className="h-20 w-full" />
            </div>
          </Card>
          <Card>
            <div className="space-y-3 p-4 md:p-5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-10 w-36" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-8">
      {header}

      {origenActivo === "turnos" ? (
        <p
          role="status"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2 text-sm text-accent"
        >
          <span>{etiquetaOrigen("turnos")}.</span>
          {urlVolverTurnos ? (
            <a
              href={urlVolverTurnos}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline underline-offset-4"
            >
              Volver a GADU Turnos
            </a>
          ) : null}
        </p>
      ) : null}

      {avisarCiclo ? (
        <Card tone="amber">
          <div className="flex items-start gap-3 p-4 text-sm text-ink-2">
            <CalendarClock
              aria-hidden="true"
              className="mt-0.5 h-5 w-5 shrink-0 text-amber"
            />
            <div>
              <p className="font-semibold text-ink">
                {enGraciaCiclo
                  ? "Tu ciclo de 30 días ya venció"
                  : "Tu ciclo de 30 días está por vencer"}
              </p>
              <p className="mt-1">
                {enGraciaCiclo
                  ? "Tenés 10 días de gracia para renovar. Pasado ese plazo se corta el servicio."
                  : `Te quedan ${diasCicloVisible} ${
                      diasCicloVisible === 1 ? "día" : "días"
                    } del ciclo visible. Renová con tu código GADU o pedile ayuda a la plataforma.`}
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {suscripcion && !esFounder ? (
        <TrialProCard
          suscripcion={suscripcion}
          iniciando={iniciandoPrueba}
          onIniciar={() => void iniciarPrueba()}
          esAdmin={esAdmin}
          origen={origenActivo}
          habilitada={pruebaProHabilitada}
        />
      ) : null}

      <div id="contratar-plan" className="scroll-mt-24">
        <ContratarPlan
          negocioNombre={nombreDelNegocio ?? null}
          cobro={cobro}
          cobroCargando={cobro.cargando}
          slug={slug}
          cuenta={email}
          precioPro={precioContratar}
          cupoPro={
            planPro.datos?.cupoNumero ??
            contadorPublico.contador?.siguienteCupo ??
            null
          }
          tramoPro={planPro.datos?.tramo ?? contadorPublico.contador?.tramo ?? null}
          cupoEsEstimado={
            !planPro.datos?.cupoNumero &&
            !planPro.datos?.precioPactadoArs &&
            !planPro.datos?.garantiaEstado &&
            !planPro.datos?.canceladoEn
          }
          precioUsdPro={contadorPublico.contador?.precioUsd ?? null}
          origen={origenActivo}
          esFounder={esFounder}
        />
      </div>

      <Card id="codigo-prepago" className="scroll-mt-24">
        <div className="space-y-4 p-4 md:p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Ticket aria-hidden="true" className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-h3 text-ink">Canjear Código Prepago</h2>
              <p className="mt-1 text-sm text-ink-2">
                Ingresá el código que te compartió la plataforma para sumar días
                o saldo a tu suscripción.
              </p>
            </div>
          </div>

          {sinSql ? (
            <p
              role="status"
              className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2"
            >
              El canje todavía no está disponible porque falta aplicar el SQL de
              suscripciones. El campo queda deshabilitado hasta regularizarlo.
            </p>
          ) : null}

          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(evento) => {
              evento.preventDefault();
              void canjear();
            }}
          >
            <div className="min-w-0 flex-1">
              <Field label="Código prepago" htmlFor="codigo-prepago">
                <Input
                  id="codigo-prepago"
                  value={codigoPrepago}
                  onChange={(evento) =>
                    setCodigoPrepago(evento.target.value.toUpperCase())
                  }
                  placeholder="GADU-XXXXXXX"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={20}
                  disabled={sinSql || canjeando}
                  className="font-mono uppercase"
                />
              </Field>
            </div>
            <Button
              type="submit"
              loading={canjeando}
              disabled={sinSql || !codigoPrepago.trim()}
              className="sm:mb-0"
            >
              Canjear
            </Button>
          </form>
        </div>
      </Card>

      {sinSql ? (
        <Card tone="amber">
          <div className="space-y-3 p-4 md:p-5">
            <div className="flex items-start gap-2">
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 shrink-0 text-amber"
                strokeWidth={1.75}
              />
              <div className="min-w-0 space-y-1">
                <h2 className="font-display text-h2 text-ink">
                  Falta aplicar el SQL de la suscripción
                </h2>
                <p className="text-sm text-ink-2">
                  Corré{" "}
                  <code className="rounded-xs bg-surface px-1 py-0.5 font-mono text-xs">
                    {SQL_FASE_4}
                  </code>{" "}
                  en el SQL Editor de Supabase y recargá esta pantalla. Mientras
                  tanto, el plan y el saldo todavía no se pueden leer.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void refrescar()}
                loading={cargando}
                iconLeft={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                className="gap-2"
              >
                Reintentar
              </Button>
              <Button
                type="button"
                onClick={abrirCobro}
                iconLeft={<CreditCard className="h-4 w-4" aria-hidden="true" />}
                className="gap-2"
              >
                Cargar Saldo
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {!sinSql && error ? (
        <Card tone="danger">
          <div className="space-y-3 p-4 md:p-5">
            <div className="flex items-start gap-2">
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 shrink-0 text-danger"
                strokeWidth={1.75}
              />
              <div className="min-w-0 space-y-1">
                <h2 className="font-display text-h2 text-ink">
                  No pudimos actualizar tu suscripción
                </h2>
                <p className="text-sm text-ink-2">{error}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void refrescar()}
                loading={cargando}
                iconLeft={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                className="gap-2"
              >
                Reintentar
              </Button>
              <Button type="button" onClick={abrirCobro} className="gap-2">
                Cargar Saldo
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {!suscripcion && !sinSql && !error ? (
        <Card>
          <div className="space-y-3 p-5 text-center sm:p-6">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-md border border-line bg-surface-2 text-ink-3">
              <Wallet
                aria-hidden="true"
                className="h-5 w-5"
                strokeWidth={1.75}
              />
            </span>
            <h2 className="font-display text-title text-ink">
              No tenés suscripción activa
            </h2>
            <p className="mx-auto max-w-sm text-sm text-ink-2">
              Tu negocio todavía no tiene un plan asignado. Elegí uno abajo o canjeá
              un código prepago.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                onClick={() => void refrescar()}
                loading={cargando}
                iconLeft={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                className="gap-2"
              >
                Reintentar
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={abrirCobro}
                className="gap-2"
              >
                Cargar Saldo
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {suscripcion && planActual ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-start">          <Card>
            <div className="space-y-4 p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="eyebrow">{esFounder ? "Licencia" : "Plan actual"}</p>
                  <h2 className="font-display text-title text-ink">
                    {esFounder ? "Founder" : planActual.nombre}
                  </h2>
                  {esFounder ? (
                    <p className="mt-1 text-sm font-semibold text-amber">
                      Gratis de por vida — sin vencimiento
                    </p>
                  ) : null}
                  {esFounder &&
                  (suscripcion.lifetimeOtorgadoEn || suscripcion.lifetimeMotivo) ? (
                    <p className="mt-1 text-xs text-ink-3">
                      {suscripcion.lifetimeOtorgadoEn
                        ? `Otorgada el ${formatDateShort(suscripcion.lifetimeOtorgadoEn)}`
                        : "Licencia activa"}
                      {suscripcion.lifetimeMotivo
                        ? ` · ${suscripcion.lifetimeMotivo}`
                        : ""}
                    </p>
                  ) : null}
                </div>
                <Badge
                  tone={
                    suscripcion.esPruebaPro
                      ? "accent"
                      : tonoEstadoSuscripcion(suscripcion.estadoEfectivo)
                  }
                >
                  {etiquetaEstadoSuscripcion(
                    suscripcion.estadoEfectivo,
                    suscripcion.esPruebaPro,
                  )}
                </Badge>
              </div>

              {/* El precio y el vencimiento no aplican a una licencia vitalicia. */}
              {!esFounder ? (
                <>
                  <div className="flex flex-wrap items-end gap-x-1.5 gap-y-0.5">
                    <span className="amount text-[2.5rem] text-ink">
                      {suscripcion.esPruebaPro
                        ? "Prueba gratis"
                        : suscripcion.esGratis
                          ? "Gratis"
                          : formatearArs(precioPlan)}
                    </span>
                    {suscripcion.esGratis || suscripcion.esPruebaPro ? null : (
                      <span className="pb-1 text-sm text-ink-3">/mes</span>
                    )}
                  </div>
                  {!suscripcion.esGratis &&
                  planPro.datos?.precioPactadoArs &&
                  planActual &&
                  planPro.datos.precioPactadoArs < planActual.precioUsd ? (
                    <p className="text-xs text-ink-3">
                      Precio de tu cupo · tarifa estándar{" "}
                      {formatearArs(planActual.precioUsd)}/mes
                    </p>
                  ) : null}

                  <div className="flex items-start gap-2 rounded-md border border-line bg-surface-2/50 px-3 py-2.5">
                    <CalendarClock
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                      strokeWidth={1.75}
                    />
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold text-ink">
                        {textoVigenciaSuscripcion(suscripcion)}
                      </p>
                      <p className="text-ink-3">
                        {suscripcion.esPruebaPro
                          ? suscripcion.proTrialHasta
                            ? `Prueba hasta el ${formatDateShort(suscripcion.proTrialHasta)}`
                            : "15 días de prueba"
                          : suscripcion.esGratis
                            ? "No vence"
                            : suscripcion.fechaVisibleHasta
                              ? `Vence el ${formatDateShort(suscripcion.fechaVisibleHasta)}`
                              : suscripcion.fechaVencimiento
                                ? `Vence el ${formatDateShort(suscripcion.fechaVencimiento)}`
                                : "Sin fecha de vencimiento"}
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2.5">
                  <Crown
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber"
                    strokeWidth={1.75}
                  />
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold text-ink">Licencia vitalicia</p>
                    <p className="text-ink-2">
                      No vence y no se bloquea por facturación ni por saldo.
                    </p>
                  </div>
                </div>
              )}

              <dl className="grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-ink-3">Productos</dt>
                  <dd className="font-semibold text-ink">
                    {limitesIlimitados
                      ? "Sin límite"
                      : `Hasta ${
                          limitesActuales?.productos ??
                          planActual.limiteProductos ??
                          30
                        }`}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-3">Empleadas</dt>
                  <dd className="font-semibold text-ink">
                    {limitesIlimitados
                      ? "Sin límite"
                      : `Hasta ${limitesActuales?.empleados ?? planActual.limiteEmpleados}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-3">Revendedoras</dt>
                  <dd className="font-semibold text-ink">
                    {limitesIlimitados
                      ? "Sin límite"
                      : `Hasta ${
                          limitesActuales?.revendedores ??
                          planActual.limiteRevendedores
                        }`}
                  </dd>
                </div>
              </dl>
            </div>
          </Card>

          <Card>
            <div className="space-y-4 p-4 md:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="eyebrow">{esFounder ? "Licencia" : "Saldo a favor"}</p>
                  <p className="amount mt-1 text-[2.5rem] text-ink">
                    {esFounder ? "Gratis" : formatearArs(saldo)}
                  </p>
                </div>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-line bg-surface-2 text-accent">
                  <Wallet
                    aria-hidden="true"
                    className="h-5 w-5"
                    strokeWidth={1.75}
                  />
                </span>
              </div>

              <p className="text-sm text-ink-2">
                {esFounder
                  ? "No aplica: tu licencia Founder es gratuita de por vida, sin vencimiento y sin recargas de saldo."
                  : "Se descuenta del próximo período. Cargá saldo cuando quieras y se extiende tu vencimiento 30 días."}
              </p>

              <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
                <UsoPlan
                  etiqueta="Empleadas"
                  usados={usoActual?.empleados}
                  limite={limitesActuales?.empleados}
                  ilimitado={limitesIlimitados}
                />
                <UsoPlan
                  etiqueta="Revendedoras"
                  usados={usoActual?.revendedores}
                  limite={limitesActuales?.revendedores}
                  ilimitado={limitesIlimitados}
                />
              </div>

              {bloqueado ? (
                <div
                  role="alert"
                  className="rounded-md border border-amber/40 bg-amber-soft/60 px-3 py-2.5"
                >
                  <p className="text-sm font-semibold text-ink">
                    {mensajeBloqueo(motivo)}
                  </p>
                  <p className="mt-0.5 text-sm text-amber">
                    {textoVigenciaSuscripcion(suscripcion)}
                  </p>
                </div>
              ) : null}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                {esFounder ? (
                  <Badge
                    tone="amber"
                    className="self-start border border-amber/40"
                  >
                    Licencia Founder activa
                  </Badge>
                ) : (
                  <Button
                    type="button"
                    onClick={abrirCobro}
                    iconLeft={
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                    }
                    className="w-full gap-2 sm:w-auto"
                  >
                    Cargar Saldo
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {planPro.datos || contadorPublico.contador ? (
        <PlanProCard
          datos={planPro.datos}
          nombreNegocio={nombreDelNegocio ?? ""}
          slug={slug}
          cuenta={email}
          cobro={cobro}
          cobroCargando={cobro.cargando}
          contador={contadorPublico.contador}
          precioLista={planActual?.precioUsd ?? null}
        />
      ) : null}

      {esAdmin ? <TarjetaReferidos /> : null}

      {!cobro.configurado ? (
        <Card tone="amber">
          <div className="flex items-start gap-2 p-4 md:p-5">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 h-5 w-5 shrink-0 text-amber"
              strokeWidth={1.75}
            />
            <div className="min-w-0 space-y-2">
              <h2 className="font-display text-h2 text-ink">
                Faltan configurar los datos de cobro
              </h2>
              <p className="text-sm text-ink-2">
                Definí estas variables en el entorno del deploy para que la
                pantalla muestre el alias, el CBU y el WhatsApp de la
                plataforma:
              </p>
              <ul className="grid gap-1 font-mono text-xs text-ink sm:grid-cols-3">
                <li className="rounded-xs border border-line bg-surface px-2 py-1">
                  NEXT_PUBLIC_ALIAS_COBRO
                </li>
                <li className="rounded-xs border border-line bg-surface px-2 py-1">
                  NEXT_PUBLIC_CBU_COBRO
                </li>
                <li className="rounded-xs border border-line bg-surface px-2 py-1">
                  NEXT_PUBLIC_WHATSAPP_COBRO
                </li>
              </ul>
              <p className="text-sm text-ink-2">
                Mientras tanto, coordiná el pago con la dueña por el canal de
                siempre. El botón “Cargar Saldo” te muestra la guía completa.
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      <Sheet
        open={sheetAbierto && !esFounder}
        onClose={cerrarCobro}
        title="Cargar saldo"
        description="Transferí el saldo y mandanos el comprobante. Lo acreditamos y tu plan se extiende 30 días."
        size="md"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={cerrarCobro}>
              Cerrar
            </Button>
            {whatsapp ? (
              <a
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ variant: "primary", size: "md" }),
                  "gap-2",
                )}
              >
                <MessageCircle
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.75}
                />
                Enviar comprobante por WhatsApp
              </a>
            ) : null}
          </>
        }
      >
        <div className="space-y-4">
          {planActual ? (
            <p className="text-sm text-ink-2">
              Plan {planActual.nombre} · {formatearArs(precioPlan)}
              /mes.
            </p>
          ) : null}

          {!cobro.configurado ? (
            <div className="rounded-md border border-amber/40 bg-amber-soft/60 p-3 text-sm">
              <p className="font-semibold text-ink">
                Falta configurar los datos de cobro
              </p>
              <p className="mt-1 text-ink-2">
                Definí estas variables en el entorno del deploy; no hacen falta
                en el repositorio:
              </p>
              <ul className="mt-2 space-y-1 font-mono text-xs text-ink">
                <li>NEXT_PUBLIC_ALIAS_COBRO</li>
                <li>NEXT_PUBLIC_CBU_COBRO</li>
                <li>NEXT_PUBLIC_WHATSAPP_COBRO</li>
              </ul>
              <p className="mt-2 text-ink-2">
                Mientras tanto, coordiná el pago con la dueña por el canal de
                siempre.
              </p>
            </div>
          ) : (
            <>
              {cobro.alias ? (
                <DatoCopiable
                  etiqueta="Alias"
                  valor={cobro.alias}
                  onCopiar={copiar}
                />
              ) : null}
              {cobro.cbu ? (
                <DatoCopiable
                  etiqueta="CBU/CVU"
                  valor={cobro.cbu}
                  onCopiar={copiar}
                />
              ) : null}

              {!cobro.alias && !cobro.cbu ? (
                <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2">
                  No hay alias ni CBU configurados. Coordiná el pago por
                  WhatsApp.
                </p>
              ) : null}

              <div className="space-y-2">
                <p className="eyebrow">Cómo cargar saldo</p>
                <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
                  <li>Transferí el saldo a los datos de arriba.</li>
                  <li>Mandanos el comprobante por WhatsApp.</li>
                  <li>
                    Lo acreditamos y se extiende tu vencimiento 30 días.
                  </li>
                </ol>
              </div>

              {!cobro.cargando && !whatsapp ? (
                <p className="text-sm text-amber">
                  No hay un WhatsApp de cobro configurado.
                </p>
              ) : null}
            </>
          )}
        </div>
      </Sheet>
    </div>
  );
}

function UsoPlan({
  etiqueta,
  usados,
  limite,
  ilimitado = false,
}: {
  etiqueta: string;
  usados: number | null | undefined;
  limite: number | null | undefined;
  /** Fase B: licencia Founder — no hay tope, no se dibuja la barra. */
  ilimitado?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm text-ink-2">{etiqueta}</p>
        <p className="tabular text-sm font-semibold text-ink">
          {ilimitado ? "Sin límite" : textoUso(usados, limite)}
        </p>
      </div>
      {ilimitado ? null : (
        <ProgressBar
          value={porcentajeUso(usados, limite)}
          tone={tonoUso(usados, limite)}
          ariaLabel={`Uso de ${etiqueta.toLowerCase()}`}
        />
      )}
    </div>
  );
}

function DatoCopiable({
  etiqueta,
  valor,
  onCopiar,
}: {
  etiqueta: string;
  valor: string;
  onCopiar: (etiqueta: string, valor: string) => void;
}) {
  return (
    <div className="rounded-md border border-line bg-surface-2/50 p-3">
      <p className="eyebrow">{etiqueta}</p>
      <div className="mt-1.5 flex items-center justify-between gap-3">
        <code className="min-w-0 break-all font-mono text-sm text-ink">
          {valor}
        </code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onCopiar(etiqueta, valor)}
          aria-label={`Copiar ${etiqueta.toLowerCase()}`}
          className="shrink-0 gap-1.5"
        >
          <Copy aria-hidden="true" className="h-4 w-4" />
          Copiar
        </Button>
      </div>
    </div>
  );
}

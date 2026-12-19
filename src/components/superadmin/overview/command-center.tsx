"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BadgePercent,
  Banknote,
  CircleAlert,
  CircleCheck,
  Crown,
  Store,
  TrendingUp,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatearArs } from "@/lib/suscripcion";
import {
  convertirDesdeArs,
  formatearMoneda,
  type TasasConversion,
} from "@/lib/monedas";
import { SelectorMonedaVista, useMonedaVista } from "@/components/superadmin/moneda-vista";
import { useCotizacionBlue } from "@/components/cotizacion/use-cotizacion-blue";
import { EstadoTasas } from "@/components/cotizacion/estado-tasas";
import { NovedadesSuperadmin } from "./novedades";
import { calcularUnitEconomics } from "@/lib/saasMetricas";
import { ActividadEnVivo } from "./actividad-en-vivo";
import { TraficoGlobal } from "./trafico-global";
import { DEMO_METRICAS, useSuperadminDemo } from "@/components/superadmin/demo";
import {
  obtenerMetricasSaas,
  type MetricasSaas,
} from "@/lib/metricasNube";
import {
  listarNegociosAdmin,
  type NegocioAdmin,
} from "@/lib/suscripcionNube";
import { cn } from "@/lib/utils";
import {
  construirSerieMrr,
  conversionTrial,
  importeCompacto,
  negociosPagosActivos,
  variacionSerie,
  type PuntoMrr,
} from "./serie";

type Tono = "danger" | "amber" | "accent" | "neutral";

interface Alerta {
  id: string;
  tono: Tono;
  titulo: string;
  detalle: string;
  href: string;
}

function construirAlertas(negocios: readonly NegocioAdmin[]): Alerta[] {
  const alertas: Alerta[] = [];

  for (const negocio of negocios) {
    const sus = negocio.suscripcion;
    const href = "/superadmin/configuracion";
    const nombre = negocio.nombreNegocio;

    // Fase B: un Founder nunca "está en prueba" ni necesita cargar saldo.
    // Su licencia es vitalicia y gratuita: no genera alertas de cobro.
    // Un plan Freemium tampoco usa saldo prepago: sin este corte, todo negocio
    // gratuito (saldo 0 por diseño) aparecía como "no tiene saldo".
    if (sus.esLifetime || sus.esGratis) continue;

    if (sus.estadoEfectivo === "vencido") {
      alertas.push({
        id: `${negocio.id}-vencido`,
        tono: "danger",
        titulo: `${nombre} está vencido`,
        detalle: "Sin acceso al catálogo hasta regularizar el plan.",
        href,
      });
      continue;
    }

    if (sus.estadoEfectivo === "trial") {
      alertas.push({
        id: `${negocio.id}-trial`,
        tono: "amber",
        titulo: `${nombre} está en prueba`,
        detalle: `Quedan ${sus.diasRestantes} días de trial.`,
        href,
      });
      continue;
    }

    // Solo alertamos cuando la falta de saldo realmente bloquea el negocio.
    // Con `saldoDisponible <= 0` a secas se colaban Free/Founder y planes sin
    // consumo prepago. La base ya calcula `motivo` y `bloqueada`.
    if (sus.motivo === "sin_saldo" && sus.bloqueada) {
      alertas.push({
        id: `${negocio.id}-saldo`,
        tono: "neutral",
        titulo: `${nombre} no tiene saldo`,
        detalle: "Cargá saldo para que pueda seguir operando.",
        href,
      });
    }
  }

  const prioridad: Record<Tono, number> = {
    danger: 0,
    amber: 1,
    neutral: 2,
    accent: 3,
  };

  return alertas.sort((a, b) => prioridad[a.tono] - prioridad[b.tono]).slice(0, 5);
}

function Kpi({
  etiqueta,
  valor,
  detalle,
  icono: Icono,
  oscuro = false,
  tendencia,
}: {
  etiqueta: string;
  valor: string;
  detalle: string;
  icono: typeof TrendingUp;
  oscuro?: boolean;
  tendencia?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-4 sm:p-5",
        oscuro
          ? "border-ink bg-ink text-paper"
          : "border-line bg-surface text-ink",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p
          className={cn(
            "text-[10px] font-semibold uppercase tracking-[0.16em]",
            oscuro ? "text-paper/55" : "text-ink-3",
          )}
        >
          {etiqueta}
        </p>
        <Icono
          aria-hidden="true"
          className={cn("h-4 w-4", oscuro ? "text-accent-soft" : "text-ink-3")}
          strokeWidth={1.8}
        />
      </div>
      <p
        className={cn(
          "tabular mt-4 font-display text-[clamp(1.7rem,3.3vw,2.35rem)] font-semibold leading-none",
          oscuro ? "text-paper" : "text-ink",
        )}
      >
        {valor}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <p className={cn("text-xs", oscuro ? "text-paper/60" : "text-ink-3")}>
          {detalle}
        </p>
        {tendencia ? (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-medium",
              oscuro
                ? "bg-paper/15 text-paper/80"
                : "bg-accent-soft text-accent",
            )}
          >
            {tendencia}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function MrrChart({ puntos }: { puntos: readonly PuntoMrr[] }) {
  const id = useId().replace(/:/g, "");
  const ancho = 760;
  const alto = 290;
  const margen = { top: 18, right: 16, bottom: 38, left: 56 };
  const max = Math.max(...puntos.map((punto) => punto.valor), 1);
  const escalaY = (valor: number) =>
    alto - margen.bottom - (valor / max) * (alto - margen.top - margen.bottom);
  const pasoX =
    (ancho - margen.left - margen.right) / Math.max(1, puntos.length - 1);
  const x = (indice: number) => margen.left + indice * pasoX;

  const linea = puntos
    .map((punto, indice) => `${indice === 0 ? "M" : "L"} ${x(indice)} ${escalaY(punto.valor)}`)
    .join(" ");
  const area = `${linea} L ${x(puntos.length - 1)} ${alto - margen.bottom} L ${x(0)} ${
    alto - margen.bottom
  } Z`;
  const maxVariacion = Math.ceil(max / 1000) * 1000;

  return (
    <div className="mt-5">
      <svg
        viewBox={`0 0 ${ancho} ${alto}`}
        className="h-auto w-full overflow-visible"
        role="img"
        aria-label="MRR de los últimos 12 meses"
      >
        <defs>
          <linearGradient id={`mrr-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgb(var(--accent))" stopOpacity="0.28" />
            <stop offset="100%" stopColor="rgb(var(--accent))" stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0, 1, 2, 3, 4].map((linea) => {
          const valor = (maxVariacion / 4) * linea;
          const y = escalaY(valor);
          return (
            <g key={linea}>
              <line
                x1={margen.left}
                x2={ancho - margen.right}
                y1={y}
                y2={y}
                stroke="rgb(var(--line))"
                strokeDasharray={linea === 0 ? undefined : "3 5"}
              />
              <text
                x={margen.left - 10}
                y={y + 3}
                textAnchor="end"
                className="fill-ink-3 text-[10px] tabular"
              >
                {importeCompacto(valor)}
              </text>
            </g>
          );
        })}

        <path d={area} fill={`url(#mrr-${id})`} />
        <path
          d={linea}
          fill="none"
          stroke="rgb(var(--accent))"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {puntos.map((punto, indice) => (
          <g key={`${punto.etiqueta}-${indice}`}>
            {indice === puntos.length - 1 ? (
              <circle
                cx={x(indice)}
                cy={escalaY(punto.valor)}
                r="5"
                fill="rgb(var(--accent))"
                stroke="rgb(var(--paper))"
                strokeWidth="2"
              />
            ) : null}
            <circle
              cx={x(indice)}
              cy={escalaY(punto.valor)}
              r="8"
              fill="transparent"
            >
              <title>{`${punto.etiqueta}: ${formatearArs(punto.valor)}`}</title>
            </circle>
            {indice % 2 === 0 || indice === puntos.length - 1 ? (
              <text
                x={x(indice)}
                y={alto - 12}
                textAnchor="middle"
                className="fill-ink-3 text-[10px]"
              >
                {punto.etiqueta}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
    </div>
  );
}

function SkeletonOverview() {
  return (
    <div className="space-y-6" role="status" aria-label="Cargando Command Center">
      <div className="h-8 w-56 animate-pulse rounded bg-surface-2" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="h-32 animate-pulse rounded-xl bg-surface-2" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,0.8fr)]">
        <div className="h-[360px] animate-pulse rounded-xl bg-surface-2" />
        <div className="h-[360px] animate-pulse rounded-xl bg-surface-2" />
      </div>
    </div>
  );
}

export function CommandCenter() {
  const [metricasReales, setMetricas] = useState<MetricasSaas | null>(null);
  const { demo } = useSuperadminDemo();
  const metricas = demo ? DEMO_METRICAS : metricasReales;
  const [negocios, setNegocios] = useState<NegocioAdmin[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cac, setCac] = useState(0);
  const [moneda, setMoneda] = useMonedaVista();
  const { cotizacion } = useCotizacionBlue();
  const tasas: TasasConversion = {
    arsPorUsd: cotizacion.arsPorUsd,
    unidadesPorUsd: cotizacion.tasas,
  };
  const cargaEnCurso = useRef(false);

  useEffect(() => {
    try {
      const guardado = Number(window.localStorage.getItem("pm.sa.cac") ?? 0);
      if (Number.isFinite(guardado) && guardado >= 0) setCac(guardado);
    } catch {
      /* almacenamiento bloqueado */
    }
  }, []);

  const cargar = useCallback(async () => {
    // Evita ráfagas cuando focus + visibilitychange disparan juntos.
    if (cargaEnCurso.current) return;
    cargaEnCurso.current = true;

    try {
      const [resultadoMetricas, resultadoNegocios] = await Promise.all([
        obtenerMetricasSaas(),
        listarNegociosAdmin(),
      ]);

      if (resultadoMetricas.ok && resultadoMetricas.metricas) {
        setMetricas(resultadoMetricas.metricas);
      } else {
        setError(
          resultadoMetricas.motivo === "sin_sql"
            ? "Falta la RPC admin_metricas_saas. El gráfico usa una serie de demostración."
            : resultadoMetricas.error ?? "No pudimos cargar las métricas.",
        );
      }

      if (resultadoNegocios.ok) setNegocios(resultadoNegocios.negocios);
    } catch (fallo) {
      setError(
        fallo instanceof Error
          ? fallo.message
          : "No pudimos actualizar el Command Center.",
      );
    } finally {
      setCargando(false);
      cargaEnCurso.current = false;
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Al volver de otra pestaña (o de /superadmin/negocios) los datos pueden
  // haber cambiado. Refrescamos sin bloquear la pantalla ni mostrar skeleton.
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === "visible") void cargar();
    };
    const alFoco = () => void cargar();
    const alActualizarNegocios = () => void cargar();

    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alFoco);
    window.addEventListener("gadu:negocios-actualizados", alActualizarNegocios);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alFoco);
      window.removeEventListener("gadu:negocios-actualizados", alActualizarNegocios);
    };
  }, [cargar]);

  const mrr = metricas?.mrrUsd ?? 0;
  const activos = metricas?.negociosActivos ?? 0;
  const trial = metricas?.negociosTrial ?? 0;
  const pagosActivos = negociosPagosActivos(metricas?.planes ?? []);
  const vencidos = metricas?.negociosVencidos ?? 0;
  const totalNegocios = metricas?.negociosTotal ?? 0;
  const foundersActivos = metricas?.foundersActivos ?? 0;
  const foundersTotal = metricas?.foundersTotal ?? 0;
  const unit = useMemo(
    () =>
      calcularUnitEconomics({
        mrrUsd: mrr,
        activos,
        vencidos,
        total: totalNegocios,
        cacUsd: cac,
      }),
    [mrr, activos, vencidos, totalNegocios, cac],
  );
  const serie = useMemo(() => construirSerieMrr(mrr), [mrr]);
  const variacion = useMemo(() => variacionSerie(serie.puntos), [serie]);
  const conversion = conversionTrial(pagosActivos, trial);
  const alertas = useMemo(() => construirAlertas(negocios), [negocios]);

  const guardarCac = (valor: string) => {
    const numero = Number(valor.replace(",", "."));
    const siguiente = Number.isFinite(numero) ? Math.max(0, numero) : 0;
    setCac(siguiente);
    try {
      window.localStorage.setItem("pm.sa.cac", String(siguiente));
    } catch {
      /* almacenamiento bloqueado */
    }
  };

  if (cargando && !demo) return <SkeletonOverview />;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">
            Superadmin / Overview
          </p>
          <h1 className="mt-1 font-display text-[clamp(2rem,4vw,3.3rem)] leading-[0.98] text-ink">
            Command Center
          </h1>
          <p className="mt-2 max-w-xl text-sm text-ink-2">
            El pulso de GADU Control: ingresos recurrentes, cuentas y señales
            para actuar antes de que un negocio se enfríe.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <EstadoTasas cotizacion={cotizacion} tono="claro" />
          <SelectorMonedaVista value={moneda} onChange={setMoneda} tono="claro" />
          <div className="flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-2 text-xs text-ink-2">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
            Actualizado ahora
          </div>
        </div>
      </header>

      <NovedadesSuperadmin enabled={!demo} />

      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber-soft/40 px-3 py-2.5 text-sm text-amber">
          <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{error}</p>
        </div>
      ) : null}

      <section aria-label="Indicadores principales" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi
          etiqueta="MRR total"
          valor={formatearMoneda(convertirDesdeArs(mrr, "USD", tasas), "USD")}
          detalle={
            moneda === "USD"
              ? "Ingreso recurrente sin Founders"
              : `≈ ${formatearMoneda(
                  convertirDesdeArs(mrr, moneda, tasas),
                  moneda,
                )} · sin Founders`
          }
          icono={TrendingUp}
          oscuro
          tendencia={`+${variacion}% en 12 meses`}
        />
        <Kpi
          etiqueta="Negocios activos"
          valor={String(activos)}
          detalle={`de ${metricas?.negociosTotal ?? 0} cuentas`}
          icono={Store}
        />
        <Kpi
          etiqueta="Founders"
          valor={String(foundersActivos)}
          detalle={`${foundersTotal} con licencia de por vida`}
          icono={Crown}
        />
        <Kpi
          etiqueta="Conversión trial"
          valor={`${conversion}%`}
          detalle={`${pagosActivos} pagos / ${pagosActivos + trial} (pagos + trial) · sin Freemium`}
          icono={BadgePercent}
        />
        <Kpi
          etiqueta="ARR estimado"
          valor={formatearMoneda(convertirDesdeArs(mrr * 12, "USD", tasas), "USD")}
          detalle={
            moneda === "USD"
              ? "MRR × 12 · sin Founders"
              : `≈ ${formatearMoneda(
                  convertirDesdeArs(mrr * 12, moneda, tasas),
                  moneda,
                )} · MRR × 12`
          }
          icono={Banknote}
        />
      </section>

      <section
        aria-label="Unit economics"
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2 xl:grid-cols-4 sm:p-5"
      >
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3">
            ARR
          </p>
          <p className="tabular mt-1 font-display text-2xl text-ink">
            {formatearMoneda(convertirDesdeArs(unit.arrUsd, moneda, tasas), moneda)}
          </p>
          <p className="mt-1 text-xs text-ink-3">MRR × 12 meses</p>
        </div>

        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3">
            Churn rate
          </p>
          <p
            className={cn(
              "tabular mt-1 font-display text-2xl",
              unit.saludChurn === "negative"
                ? "text-danger"
                : unit.saludChurn === "warning"
                  ? "text-amber"
                  : "text-accent",
            )}
          >
            {unit.churnPct.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-ink-3">negocios vencidos / total</p>
        </div>

        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3">
            LTV estimado
          </p>
          <p
            className={cn(
              "tabular mt-1 font-display text-2xl",
              unit.saludLtv === "negative"
                ? "text-danger"
                : unit.saludLtv === "warning"
                  ? "text-amber"
                  : "text-ink",
            )}
          >
            {formatearMoneda(convertirDesdeArs(unit.ltvUsd, moneda, tasas), moneda)}
          </p>
          <p className="mt-1 text-xs text-ink-3">
            ticket{" "}
            {formatearMoneda(
              convertirDesdeArs(unit.ticketPromedioUsd, moneda, tasas),
              moneda,
            )}{" "}
            × {unit.mesesRetencion.toFixed(0)} meses
          </p>
        </div>

        <div>
          <label
            htmlFor="cac-inversor"
            className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3"
          >
            CAC manual
          </label>
          <div className="relative mt-1">
            <span className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-sm text-ink-3">
              $
            </span>
            <input
              id="cac-inversor"
              type="number"
              min="0"
              step="1"
              value={cac || ""}
              onChange={(event) => guardarCac(event.target.value)}
              placeholder="0"
              className="focus-ring h-9 w-full border-b border-line bg-transparent pl-8 text-xl font-semibold tabular text-ink outline-none placeholder:text-ink-3"
            />
          </div>
          <p
            className={cn(
              "mt-1 text-xs",
              unit.saludLtv === "negative"
                ? "text-danger"
                : unit.saludLtv === "warning"
                  ? "text-amber"
                  : "text-ink-3",
            )}
          >
            {unit.ltvCac === null
              ? "Cargá el CAC para calcular LTV/CAC"
              : `LTV/CAC ${unit.ltvCac.toFixed(1)}×`}
          </p>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,0.8fr)]">
        <section className="rounded-xl border border-line bg-surface p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink">MRR · últimos 12 meses</p>
              <p className="mt-1 text-xs text-ink-3">
                Serie estimada a partir del MRR actual. El historial real se
                conectará con billing en la próxima fase.
              </p>
            </div>
            <Badge tone="amber">Serie estimada</Badge>
          </div>
          <MrrChart puntos={serie.puntos} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <p className="flex items-center gap-1.5 text-xs text-ink-3">
              <CircleCheck aria-hidden="true" className="h-3.5 w-3.5 text-accent" />
              MRR activo · {metricas?.planes.length ?? 0} planes
            </p>
            <p className="text-xs text-ink-3">
              Serie estimada a partir del MRR actual
            </p>
          </div>
        </section>

        <section className="flex flex-col rounded-xl border border-line bg-surface p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink">Alertas</p>
              <p className="mt-1 text-xs text-ink-3">Lo que requiere una decisión.</p>
            </div>
            <Badge tone={alertas.length > 0 ? "amber" : "accent"}>
              {alertas.length}
            </Badge>
          </div>

          {alertas.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-soft text-accent">
                <CircleCheck aria-hidden="true" className="h-5 w-5" />
              </span>
              <p className="mt-3 text-sm font-medium text-ink">Todo en orden</p>
              <p className="mt-1 max-w-[220px] text-xs text-ink-3">
                No hay trials por vencer ni cuentas vencidas en este momento.
              </p>
            </div>
          ) : (
            <ul className="mt-4 flex-1 space-y-2">
              {alertas.map((alerta) => (
                <li key={alerta.id}>
                  <Link
                    href={alerta.href}
                    className="group flex items-start gap-3 rounded-lg border border-line px-3 py-3 transition hover:border-line-strong hover:bg-surface-2/60"
                  >
                    <span
                      className={cn(
                        "mt-1 h-2 w-2 shrink-0 rounded-full",
                        alerta.tono === "danger"
                          ? "bg-danger"
                          : alerta.tono === "amber"
                            ? "bg-amber"
                            : "bg-ink-3",
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink">
                        {alerta.titulo}
                      </span>
                      <span className="mt-0.5 block text-xs text-ink-3">
                        {alerta.detalle}
                      </span>
                    </span>
                    <ArrowUpRight
                      aria-hidden="true"
                      className="mt-1 h-3.5 w-3.5 shrink-0 text-ink-3 transition group-hover:text-ink"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <Link
            href="/superadmin/negocios"
            className="mt-4 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-line px-3 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
          >
            Ir a gestión
            <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Link>
        </section>
      </div>

      <ActividadEnVivo />

      <TraficoGlobal />

      <section className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-line bg-surface px-4 py-4 sm:grid-cols-4 sm:px-6">
        {[
          { label: "Clientes", value: metricas?.clientesTotal ?? 0 },
          { label: "Productos", value: metricas?.productosTotal ?? 0 },
          { label: "Ventas procesadas", value: metricas?.ventasTotal ?? 0 },
          { label: "Negocios totales", value: metricas?.negociosTotal ?? 0 },
        ].map((item) => (
          <div key={item.label}>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3">
              {item.label}
            </p>
            <p className="tabular mt-1 font-display text-xl text-ink">
              {item.value.toLocaleString("es-AR")}
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}

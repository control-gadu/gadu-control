"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import {
  convertirDesdeArs,
  formatearMoneda,
  type Moneda,
  type TasasConversion,
} from "@/lib/monedas";
import { SelectorMonedaVista, useMonedaVista } from "./moneda-vista";
import { useCotizacionBlue } from "@/components/cotizacion/use-cotizacion-blue";
import { EstadoTasas } from "@/components/cotizacion/estado-tasas";
import {
  obtenerMetricasSaas,
  type MetricasSaas as MetricasSaasData,
  type PlanMetricaSaas,
  type ResultadoMetricasSaas,
} from "@/lib/metricasNube";

/**
 * Command Center de métricas SaaS (Fase 12) para el superadmin.
 *
 * Panel oscuro ("verde tinta") con números grandes y gráficos SVG propios
 * (donut de negocios y barras por plan), sin librerías de charting. Si la RPC
 * `admin_metricas_saas()` todavía no existe, muestra un estado amigable y el
 * resto del panel sigue funcionando.
 */

const COLOR_ACTIVO = "rgb(var(--accent))";
const COLOR_TRIAL = "rgb(var(--amber))";
const COLOR_VENCIDO = "rgb(var(--danger))";
const COLOR_BARRA = "rgb(var(--accent))";

const BOTON_OSCURO =
  "border-paper/25 bg-transparent text-paper hover:border-paper/50 hover:bg-paper/10";

function formatearEntero(valor: number): string {
  const numero = Number.isFinite(valor) ? Math.max(0, Math.round(valor)) : 0;
  return numero.toLocaleString("es-AR");
}

function porcentaje(parte: number, total: number): number {
  if (!Number.isFinite(parte) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round((Math.max(0, parte) / total) * 100);
}

function todasEnCero(metricas: MetricasSaasData): boolean {
  return (
    metricas.mrrUsd <= 0 &&
    metricas.negociosTotal <= 0 &&
    metricas.negociosActivos <= 0 &&
    metricas.negociosTrial <= 0 &&
    metricas.negociosVencidos <= 0 &&
    metricas.ventasTotal <= 0 &&
    metricas.clientesTotal <= 0 &&
    metricas.productosTotal <= 0
  );
}

function SkeletonMetricas() {
  return (
    <div role="status" aria-label="Cargando métricas" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
        {[0, 1, 2, 3].map((indice) => (
          <div
            key={indice}
            className="h-24 animate-pulse rounded-lg border border-paper/10 bg-paper/5"
          />
        ))}
      </div>
      <div
        className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]"
        aria-hidden="true"
      >
        <div className="h-56 animate-pulse rounded-lg border border-paper/10 bg-paper/5" />
        <div className="h-56 animate-pulse rounded-lg border border-paper/10 bg-paper/5" />
      </div>
      <span className="sr-only">Cargando métricas de la plataforma…</span>
    </div>
  );
}

function EstadoVacio() {
  return (
    <div
      role="status"
      className="rounded-lg border border-paper/10 bg-paper/5 px-4 py-8 text-center"
    >
      <p className="font-display text-h2 text-paper">Todavía no hay métricas</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-paper/60">
        Cuando se registren negocios con plan pago, ventas y clientes, el pulso
        de la plataforma va a aparecer acá.
      </p>
    </div>
  );
}

function EstadoError({
  motivo,
  onReintentar,
  cargando,
}: {
  motivo?: string;
  onReintentar: () => void;
  cargando: boolean;
}) {
  const sinSql = motivo === "sin_sql";

  return (
    <div
      role="alert"
      className="rounded-lg border border-paper/10 bg-paper/5 px-4 py-6"
    >
      <p className="font-display text-h2 text-paper">
        {sinSql ? "Métricas no disponibles todavía" : "No pudimos cargar las métricas"}
      </p>
      <p className="mt-1 max-w-prose text-sm text-paper/60">
        {sinSql
          ? "Falta aplicar el SQL de la Fase 12 (RPC admin_metricas_saas) en Supabase. Cuando esté, esta sección se activa sola."
          : "Revisá la conexión y probá de nuevo. El resto del panel sigue funcionando."}
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={onReintentar}
        loading={cargando}
        className={`mt-3 ${BOTON_OSCURO}`}
        iconLeft={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
      >
        Reintentar
      </Button>
    </div>
  );
}

function DonutNegocios({ metricas }: { metricas: MetricasSaasData }) {
  const total =
    metricas.negociosActivos +
    metricas.negociosTrial +
    metricas.negociosVencidos;
  const circunferencia = 2 * Math.PI * 42;

  const filas = [
    {
      clave: "activos",
      etiqueta: "Activos",
      valor: metricas.negociosActivos,
      color: COLOR_ACTIVO,
    },
    {
      clave: "trial",
      etiqueta: "En prueba",
      valor: metricas.negociosTrial,
      color: COLOR_TRIAL,
    },
    {
      clave: "vencidos",
      etiqueta: "Vencidos",
      valor: metricas.negociosVencidos,
      color: COLOR_VENCIDO,
    },
  ];

  if (total <= 0) {
    return (
      <p className="py-6 text-sm text-paper/60">
        Todavía no hay negocios para graficar.
      </p>
    );
  }

  let acumulado = 0;
  const segmentos = filas.map((fila) => {
    const largo = (fila.valor / total) * circunferencia;
    const segmento = { ...fila, largo, offset: acumulado };
    acumulado += largo;
    return segmento;
  });

  const aria = `Distribución de negocios: ${metricas.negociosActivos} activos, ${metricas.negociosTrial} en prueba y ${metricas.negociosVencidos} vencidos.`;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <svg
        viewBox="0 0 120 120"
        role="img"
        aria-label={aria}
        className="h-36 w-36 shrink-0"
      >
        <circle
          cx="60"
          cy="60"
          r="42"
          fill="none"
          stroke="rgba(244,241,233,0.12)"
          strokeWidth="14"
        />
        {segmentos
          .filter((segmento) => segmento.valor > 0)
          .map((segmento) => (
            <circle
              key={segmento.clave}
              cx="60"
              cy="60"
              r="42"
              fill="none"
              stroke={segmento.color}
              strokeWidth="14"
              strokeDasharray={`${segmento.largo} ${
                circunferencia - segmento.largo
              }`}
              strokeDashoffset={-segmento.offset}
              transform="rotate(-90 60 60)"
            />
          ))}
        <text
          x="60"
          y="58"
          textAnchor="middle"
          fill="rgb(var(--paper))"
          style={{
            fontFamily: "var(--font-display)",
            fontSize: 22,
            fontWeight: 600,
          }}
        >
          {total}
        </text>
        <text
          x="60"
          y="72"
          textAnchor="middle"
          fill="rgba(244,241,233,0.65)"
          style={{ fontSize: 8, letterSpacing: "0.12em" }}
        >
          NEGOCIOS
        </text>
      </svg>

      <ul className="min-w-0 flex-1 space-y-2">
        {filas.map((fila) => (
          <li key={fila.clave} className="flex items-center gap-2 text-sm">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: fila.color }}
            />
            <span className="min-w-0 flex-1 truncate text-paper/75">
              {fila.etiqueta}
            </span>
            <span className="tabular font-semibold text-paper">{fila.valor}</span>
            <span className="w-9 text-right tabular text-paper/60">
              {porcentaje(fila.valor, total)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BarrasPlanes({
  planes,
  usaMrr,
  moneda,
  tasas,
}: {
  planes: PlanMetricaSaas[];
  usaMrr: boolean;
  moneda: Moneda;
  tasas: TasasConversion;
}) {
  if (planes.length === 0) {
    return (
      <p className="py-6 text-sm text-paper/60">
        Todavía no hay planes cargados.
      </p>
    );
  }

  const base = Math.max(
    ...planes.map((plan) => (usaMrr ? plan.mrrUsd : plan.negocios)),
    0,
  );

  return (
    <ul
      className="space-y-3"
      aria-label={usaMrr ? "MRR por plan" : "Negocios por plan"}
    >
      {planes.map((plan, indice) => {
        const valor = usaMrr ? plan.mrrUsd : plan.negocios;
        const ancho =
          base > 0 ? Math.max(3, Math.round((valor / base) * 100)) : 0;

        return (
          <li key={`${plan.nombre}-${indice}`} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="min-w-0 truncate text-sm text-paper/80">
                {plan.nombre}
                <span className="text-paper/60">
                  {" "}
                  · {formatearEntero(plan.negocios)}{" "}
                  {plan.negocios === 1 ? "negocio" : "negocios"}
                </span>
              </span>
              <span className="tabular text-sm font-semibold text-paper">
                {usaMrr
                  ? formatearMoneda(
                      convertirDesdeArs(plan.mrrUsd, moneda, tasas),
                      moneda,
                    )
                  : formatearEntero(plan.negocios)}
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-paper/10"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${ancho}%`,
                  backgroundColor: COLOR_BARRA,
                }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Contenido({
  metricas,
  moneda,
  tasas,
}: {
  metricas: MetricasSaasData;
  moneda: Moneda;
  tasas: TasasConversion;
}) {
  const usaMrr = metricas.planes.some((plan) => plan.mrrUsd > 0);

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-paper/10 bg-paper/5 px-3.5 py-3.5">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-paper/60">
            MRR total
          </dt>
          <dd className="tabular mt-1.5 font-display text-[clamp(1.5rem,3vw,2rem)] font-semibold leading-none text-accent-soft">
            {formatearMoneda(convertirDesdeArs(metricas.mrrUsd, "USD", tasas), "USD")}
          </dd>
          <dd className="mt-1.5 text-xs text-paper/60">
            {moneda === "USD"
              ? "Ingreso recurrente mensual"
              : `≈ ${formatearMoneda(
                  convertirDesdeArs(metricas.mrrUsd, moneda, tasas),
                  moneda,
                )}`}
          </dd>
        </div>

        <div className="rounded-lg border border-paper/10 bg-paper/5 px-3.5 py-3.5">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-paper/60">
            Negocios activos
          </dt>
          <dd className="tabular mt-1.5 font-display text-[clamp(1.5rem,3vw,2rem)] font-semibold leading-none text-paper">
            {formatearEntero(metricas.negociosActivos)}
          </dd>
          <dd className="mt-1.5 text-xs text-paper/60">
            de {formatearEntero(metricas.negociosTotal)} en total
          </dd>
        </div>

        <div className="rounded-lg border border-paper/10 bg-paper/5 px-3.5 py-3.5">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-paper/60">
            En prueba
          </dt>
          <dd className="tabular mt-1.5 font-display text-[clamp(1.5rem,3vw,2rem)] font-semibold leading-none text-paper">
            {formatearEntero(metricas.negociosTrial)}
          </dd>
          <dd className="mt-1.5 text-xs text-paper/60">trial sin MRR</dd>
        </div>

        <div className="rounded-lg border border-paper/10 bg-paper/5 px-3.5 py-3.5">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-paper/60">
            Ventas procesadas
          </dt>
          <dd className="tabular mt-1.5 font-display text-[clamp(1.5rem,3vw,2rem)] font-semibold leading-none text-paper">
            {formatearEntero(metricas.ventasTotal)}
          </dd>
          <dd className="mt-1.5 text-xs text-paper/60">
            operaciones registradas
          </dd>
        </div>
      </dl>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="rounded-lg border border-paper/10 bg-paper/5 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-paper/60">
            Distribución de negocios
          </p>
          <div className="mt-3">
            <DonutNegocios metricas={metricas} />
          </div>
        </div>

        <div className="rounded-lg border border-paper/10 bg-paper/5 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-paper/60">
            {usaMrr ? "MRR por plan" : "Negocios por plan"}
          </p>
          <div className="mt-3">
            <BarrasPlanes
              planes={metricas.planes}
              usaMrr={usaMrr}
              moneda={moneda}
              tasas={tasas}
            />
          </div>
        </div>
      </div>

      <dl className="flex flex-wrap gap-x-6 gap-y-2 border-t border-paper/10 pt-3 text-sm">
        <div className="flex items-baseline gap-2">
          <dt className="text-paper/60">Negocios</dt>
          <dd className="tabular font-semibold text-paper">
            {formatearEntero(metricas.negociosTotal)}
          </dd>
        </div>
        <div className="flex items-baseline gap-2">
          <dt className="text-paper/60">Clientes</dt>
          <dd className="tabular font-semibold text-paper">
            {formatearEntero(metricas.clientesTotal)}
          </dd>
        </div>
        <div className="flex items-baseline gap-2">
          <dt className="text-paper/60">Productos</dt>
          <dd className="tabular font-semibold text-paper">
            {formatearEntero(metricas.productosTotal)}
          </dd>
        </div>
        <div className="flex items-baseline gap-2">
          <dt className="text-paper/60">Vencidos</dt>
          <dd className="tabular font-semibold" style={{ color: COLOR_VENCIDO }}>
            {formatearEntero(metricas.negociosVencidos)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function MetricasSaas() {
  const { toast } = useToast();
  const [cargando, setCargando] = useState(true);
  const [resultado, setResultado] = useState<ResultadoMetricasSaas | null>(null);
  const [moneda, setMoneda] = useMonedaVista();
  const { cotizacion } = useCotizacionBlue();
  const tasas: TasasConversion = {
    arsPorUsd: cotizacion.arsPorUsd,
    unidadesPorUsd: cotizacion.tasas,
  };

  const cargar = useCallback(
    async (avisar = false) => {
      setCargando(true);
      try {
        const siguiente = await obtenerMetricasSaas();
        setResultado(siguiente);

        if (avisar && !siguiente.ok) {
          toast({
            title: "No pudimos actualizar las métricas",
            description:
              siguiente.motivo === "sin_sql"
                ? "Falta aplicar el SQL de la Fase 12 en Supabase."
                : "Revisá la conexión y probá de nuevo.",
            tone: "error",
          });
        }
      } finally {
        setCargando(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const metricas = resultado?.ok ? resultado.metricas ?? null : null;
  const vacio = metricas ? todasEnCero(metricas) : false;

  return (
    <Card
      className="border-ink/40 bg-ink text-paper shadow-paper"
      aria-busy={cargando || undefined}
    >
      <div className="space-y-5 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent-soft">
              Command center
            </p>
            <h2 className="mt-0.5 font-display text-title text-paper">
              Métricas SaaS
            </h2>
            <p className="mt-0.5 max-w-prose text-sm text-paper/60">
              Ingreso recurrente, distribución de negocios y pulso de uso de la
              plataforma.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <EstadoTasas cotizacion={cotizacion} tono="oscuro" />
            <SelectorMonedaVista value={moneda} onChange={setMoneda} />
            <Button
              variant="outline"
              size="sm"
              onClick={() => void cargar(true)}
              loading={cargando}
              className={BOTON_OSCURO}
              iconLeft={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Actualizar
            </Button>
          </div>
        </div>

        {cargando && !resultado ? (
          <SkeletonMetricas />
        ) : resultado && !resultado.ok ? (
          <EstadoError
            motivo={resultado.motivo}
            onReintentar={() => void cargar(true)}
            cargando={cargando}
          />
        ) : metricas && vacio ? (
          <EstadoVacio />
        ) : metricas ? (
          <Contenido metricas={metricas} moneda={moneda} tasas={tasas} />
        ) : (
          <EstadoError
            onReintentar={() => void cargar(true)}
            cargando={cargando}
          />
        )}
      </div>
    </Card>
  );
}

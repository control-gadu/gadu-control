"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  DURACIONES_PLAN,
  etiquetaDuracion,
  type PlanComercial,
} from "@/lib/planesComerciales";
import { formatMoney } from "@/lib/format";
import { precioLanding } from "@/lib/precioLanding";
import { planConTramo, precioMensualPro } from "@/lib/planProLanding";
import type { ContadorPro } from "@/lib/contadorPro";
import { ContadorCupos } from "./contador-cupos";
import {
  MONEDAS,
  etiquetaMoneda,
  formatearMoneda,
  type Moneda,
} from "@/lib/monedas";
import { useCotizacionBlue } from "@/components/cotizacion/use-cotizacion-blue";
import { EstadoTasas } from "@/components/cotizacion/estado-tasas";
import { normalizarOrigenGadu, rutaConOrigen, type OrigenGadu } from "@/lib/turnosContexto";
import { cn } from "@/lib/utils";

/**
 * Tarjetas de plan con selector de plazo.
 *
 * El precio sale del plan vigente (base + períodos); el CTA lleva a
 * `/suscripcion?plan=<id>&dias=<n>` para contratar/pagar o canjear un código.
 * El Plan Freemium arranca directo en `/registro` y no requiere pago.
 */
export function PlanesLanding({
  planes,
  capacidades,
  contador = null,
  origen = null,
}: {
  planes: readonly PlanComercial[];
  capacidades: readonly string[];
  /** Contador público de cupos; `null` = se muestra el tarifario de lista. */
  contador?: ContadorPro | null;
  /** Origen de Turnos ya validado por la página. */
  origen?: OrigenGadu | null;
}) {
  const origenSeguro = normalizarOrigenGadu(origen);
  const hrefConOrigen = (ruta: string) =>
    (origenSeguro && rutaConOrigen(ruta, origenSeguro)) || ruta;
  const plazos =
    planes[0]?.periodos.map((periodo) => periodo.dias) ?? [...DURACIONES_PLAN];
  const [duracion, setDuracion] = useState<number>(plazos[0] ?? 30);
  const [moneda, setMoneda] = useState<Moneda>("ARS");
  const { cotizacion, cargando, reintentar } = useCotizacionBlue();

  if (planes.length === 0) {
    return (
      <div
        role="status"
        className="rounded-xl border border-dashed border-line bg-surface-2/40 px-5 py-8 text-center"
      >
        <p className="font-display text-xl text-ink">
          Tarifario no disponible
        </p>
        <p className="mx-auto mt-2 max-w-md text-sm text-ink-2">
          No pudimos leer los precios vigentes. Probá de nuevo en unos minutos
          o consultá en Mi suscripción antes de contratar.
        </p>
      </div>
    );
  }

  return (
    <div>
      <ContadorCupos contador={contador} />
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-2">
          Plazo
        </p>
        <div
          role="group"
          aria-label="Elegir plazo del plan"
          className="flex flex-wrap gap-1.5"
        >
          {plazos.map((dias) => {
            const activo = duracion === dias;
            return (
              <button
                key={dias}
                type="button"
                aria-pressed={activo}
                onClick={() => setDuracion(dias)}
                className={cn(
                  "focus-ring min-h-[40px] rounded-full border px-3 text-xs font-medium transition",
                  activo
                    ? "neu-inset border-ink bg-ink text-paper"
                    : "neu-flat border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
                )}
              >
                {etiquetaDuracion(dias)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label
          htmlFor="landing-moneda"
          className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-2"
        >
          Moneda
        </label>
        <select
          id="landing-moneda"
          value={moneda}
          onChange={(evento) => setMoneda(evento.target.value as Moneda)}
          className="focus-ring neu-inset min-h-[36px] rounded-full border border-line bg-surface px-3 text-xs font-medium text-ink-2"
        >
          {MONEDAS.map((codigo) => (
            <option key={codigo} value={codigo}>
              {codigo} · {etiquetaMoneda(codigo)}
            </option>
          ))}
        </select>
        {moneda === "ARS" ? (
          cotizacion.stale ? (
            <span className="text-xs text-ink-3">
              Cotización no disponible: mostramos los importes guardados en
              pesos. El equivalente en USD se confirma al contratar.
            </span>
          ) : (
            <span className="text-xs text-ink-3">
              Equivalencia en ARS con dólar blue{" "}
              {formatearMoneda(cotizacion.arsPorUsd, "ARS")} · referencia, el
              cobro se confirma al contratar.
            </span>
          )
        ) : (
          <span className="text-xs text-ink-3">
            Equivalencia de referencia; el cobro se confirma al contratar.
          </span>
        )}
        {cotizacion.stale ? (
          <button
            type="button"
            onClick={() => void reintentar()}
            disabled={cargando}
            className="focus-ring neu-flat rounded-sm text-xs font-semibold text-accent underline-offset-4 hover:underline disabled:opacity-60"
          >
            {cargando ? "Actualizando…" : "Reintentar"}
          </button>
        ) : null}
        <EstadoTasas cotizacion={cotizacion} className="neu-flat" />
      </div>

      <div
        className={cn(
          "mt-6 grid gap-4 lg:gap-6 lg:pt-8",
          planes.length >= 3
            ? "md:grid-cols-3"
            : planes.length === 2
              ? "md:grid-cols-2"
              : "md:grid-cols-1",
        )}
      >
        {planes.map((plan) => {
          const esGratis = plan.precioArs === 0;
          const esPro = plan.id === "pro";
          const precioTramo =
            esPro && contador ? precioMensualPro(contador, plan) : null;
          const planPrecio =
            precioTramo !== null
              ? planConTramo(plan, precioTramo, contador?.precioUsd ?? null)
              : plan;
          // Fase 91: el ARS guardado manda para el cobro; el USD comercial sale
          // de `precioBaseUsd` (si está guardado) y, si no, del blue vivo.
          // Nunca se inventa USD con la referencia de $1.000.
          const precio = esGratis
            ? null
            : precioLanding({
                plan: planPrecio,
                duracion,
                moneda,
                cotizacion,
              });

          return (
            <article
              key={plan.id}
              className={cn(
                "neu-raised relative flex flex-col rounded-lg border bg-surface p-5 md:p-4 lg:p-6",
                plan.destacado
                  ? "plan-card-forward border-accent/60 lg:z-10 lg:-my-6"
                  : "plan-card border-line hover:border-line-strong focus-within:border-line-strong dark:border-line-strong",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-title text-ink md:text-h2 lg:text-title">
                    {plan.nombre}
                  </h3>
                  <p className="mt-1 text-xs font-medium text-ink-2">
                    {plan.para}
                  </p>
                </div>
                {plan.destacado ? (
                  <Badge stamp tone="accent" tilt className="shrink-0">
                    Recomendado
                  </Badge>
                ) : null}
              </div>

              <p className="mt-4 flex flex-wrap items-baseline gap-1.5">
                <span className="amount text-[2rem] text-ink md:text-[1.6rem] lg:text-[2rem]">
                  {esGratis ? "Gratis" : precio?.principal}
                </span>
                {!esGratis ? (
                  <span className="text-xs text-ink-2">/{duracion} días</span>
                ) : null}
              </p>
              <p className="mt-0.5 text-xs font-medium text-ink-2">
                {esGratis
                  ? "Sin tarjeta · sin vencimiento"
                  : (precio?.secundario ??
                    "El equivalente en USD se confirma al contratar.")}
              </p>
              <p className="text-xs text-ink-3">
                {esGratis
                  ? "Para empezar y probar la libreta"
                  : precio && precio.descuento > 0
                    ? `Equivale a ${precio.principalPorMes}/mes · ${Math.round(
                        precio.descuento * 100,
                      )}% off`
                    : "Precio mensual por negocio"}
              </p>
              {esPro && contador ? (
                <p className="mt-1 text-xs font-medium text-accent">
                  Cupo {contador.siguienteCupo} · {contador.tramoEtiqueta}
                </p>
              ) : null}
              {precioTramo !== null && precioTramo < plan.precioArs ? (
                <p className="mt-0.5 text-xs text-ink-3">
                  Tarifa estándar {formatMoney(plan.precioArs)}/mes.
                </p>
              ) : null}

              <dl className="mt-4 grid gap-1.5 border-t border-line pt-4 text-sm md:text-xs lg:text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-2">Productos</dt>
                  <dd className="tabular font-semibold text-ink">
                    {plan.limiteProductos.toLocaleString("es-AR")}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-2">Empleadas</dt>
                  <dd className="tabular font-semibold text-ink">
                    {plan.limiteEmpleados}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-2">Revendedoras</dt>
                  <dd className="tabular font-semibold text-ink">
                    {plan.limiteRevendedores}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-2">Landing</dt>
                  <dd className="text-right font-semibold text-ink">
                    {plan.liberaLanding ? "Publicada + QR" : "Vista previa"}
                  </dd>
                </div>
              </dl>

              <ul className="mt-4 flex-1 space-y-1.5 border-t border-line pt-4 text-sm md:text-xs lg:text-sm">
                {capacidades.map((capacidad) => (
                  <li key={capacidad} className="flex items-start gap-2">
                    <Check
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                      strokeWidth={2}
                    />
                    <span className="text-ink-2">{capacidad}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-5 space-y-2">
                <Link
                  href={
                    esGratis
                      ? hrefConOrigen("/registro")
                      : hrefConOrigen(
                          `/suscripcion?plan=${encodeURIComponent(
                            plan.id,
                          )}&dias=${duracion}`,
                        )
                  }
                  className={cn(
                    buttonVariants({
                      variant: plan.destacado ? "primary" : "outline",
                      size: "md",
                    }),
                    "w-full gap-2",
                  )}
                >
                  {esGratis ? "Empezar gratis" : "Contratar y pagar"}
                  <ArrowRight
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.9}
                  />
                </Link>
                {!esGratis ? (
                  <Link
                    href={hrefConOrigen("/registro")}
                    className="focus-ring inline-flex min-h-[40px] w-full items-center justify-center rounded-md text-xs font-semibold text-ink-2 underline-offset-4 hover:text-ink hover:underline"
                  >
                    Empezar con Freemium
                  </Link>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

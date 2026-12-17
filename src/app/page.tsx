"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  DollarSign,
  MessageCircle,
  Phone,
  Plus,
  Wallet,
  Banknote,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { SectionHeading } from "@/components/ui/section";
import { Segmented } from "@/components/ui/segmented";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressBar, ProgressRing } from "@/components/ui/progress";
import { ListSkeleton, Skeleton } from "@/components/ui/skeleton";
import {
  dueLabel,
  daysFromToday,
  formatMoney,
  formatMoneyParts,
  whatsappPhone,
} from "@/lib/format";
import type { CuotaRadar } from "@/lib/domain";
import { useCierreCajaHoy, useRadarDelDia } from "@/hooks/useData";
import { seedInitialDataIfNeeded } from "@/db/seedLocalData";
import { RegistrarPagoModal } from "@/components/cobros/RegistrarPagoModal";
import { CerrarDiaModal } from "@/components/balance/CerrarDiaModal";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";

type Tab = "hoy" | "vencidas" | "proximas";

const TITULOS: Record<Tab, string> = {
  hoy: "Cobros de hoy",
  vencidas: "Cuotas vencidas",
  proximas: "Próximos vencimientos",
};

const VACIO: Record<
  Tab,
  {
    icon: typeof CheckCircle2;
    title: string;
    description: string;
    tone: "accent" | "danger" | "default";
    cta?: "venta" | "clientes";
  }
> = {
  hoy: {
    icon: CheckCircle2,
    title: "No hay cobros para hoy",
    description:
      "Cuando venza una cuota, la vas a ver acá con el botón para cobrarla.",
    tone: "accent",
    cta: "venta",
  },
  vencidas: {
    icon: AlertTriangle,
    title: "Nada vencido",
    description: "Todas las cuotas que vencieron ya están cobradas.",
    tone: "default",
    cta: "clientes",
  },
  proximas: {
    icon: CalendarClock,
    title: "Sin vencimientos próximos",
    description:
      "Las cuotas de los próximos días aparecen acá para que no te agarren de sorpresa.",
    tone: "default",
    cta: "venta",
  },
};

export default function RadarDelDiaPage() {
  const { radar, isLoading } = useRadarDelDia();
  // El cierre de caja es contabilidad: empleadas y revendedoras no lo ven.
  const { verContabilidad } = useAcceso();
  const { bloqueado, abrirAviso } = useSuscripcion();
  const cierreDeHoy = useCierreCajaHoy();
  const [tab, setTab] = useState<Tab>("hoy");
  const [cuotaSeleccionada, setCuotaSeleccionada] =
    useState<CuotaRadar | null>(null);
  const [fechaLarga, setFechaLarga] = useState("");
  const [cerrarDiaAbierto, setCerrarDiaAbierto] = useState(false);
  const yaCerrado = Boolean(cierreDeHoy);

  useEffect(() => {
    seedInitialDataIfNeeded().catch(() => undefined);
  }, []);

  useEffect(() => {
    setFechaLarga(
      new Intl.DateTimeFormat("es-AR", {
        weekday: "long",
        day: "numeric",
        month: "long",
      }).format(new Date())
    );
  }, []);

  const progreso = Number.isFinite(radar.progresoHoy)
    ? Math.min(1, Math.max(0, radar.progresoHoy))
    : 0;
  const porcentaje = Math.round(progreso * 100);

  const prevision = useMemo(() => {
    const acumulado = new Map<number, { monto: number; cuotas: number }>();
    for (const cuota of radar.proximas) {
      const dias = daysFromToday(cuota.fecha_vencimiento);
      if (dias < 1 || dias > 7) continue;
      const actual = acumulado.get(dias) ?? { monto: 0, cuotas: 0 };
      // D2: saldo neto (ya descuenta devoluciones parciales).
      actual.monto += cuota.saldoNeto;
      actual.cuotas += 1;
      acumulado.set(dias, actual);
    }

    return Array.from({ length: 7 }, (_, indice) => {
      const offset = indice + 1;
      const fecha = new Date();
      fecha.setDate(fecha.getDate() + offset);
      const total = acumulado.get(offset);
      return {
        offset,
        label:
          offset === 1
            ? "Mañana"
            : new Intl.DateTimeFormat("es-AR", {
                weekday: "long",
                day: "numeric",
              }).format(fecha),
        monto: total?.monto ?? 0,
        cuotas: total?.cuotas ?? 0,
      };
    });
  }, [radar.proximas]);

  const cuotas =
    tab === "hoy"
      ? radar.hoy
      : tab === "vencidas"
        ? radar.vencidas
        : radar.proximas;

  const totalVisible = cuotas.reduce(
    (total, cuota) => total + (cuota.estado === "pagada" ? 0 : cuota.saldoNeto),
    0
  );

  const heroAmount = formatMoneyParts(Math.max(0, radar.aCobrarHoy));
  const heroInteger = String(heroAmount.integer);
  const heroDecimals = heroAmount.decimals ? String(heroAmount.decimals) : "";

  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Radar del día" title="Hoy" />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <div className="surface surface-pad space-y-4">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-12 w-64 max-w-full" />
              <Skeleton className="h-3 w-32" />
              <div className="flex items-center gap-4 border-t border-line pt-4">
                <Skeleton className="h-14 w-14 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3 border-t border-line pt-4">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
            </div>
            <Skeleton className="h-11 w-full" />
            <ListSkeleton rows={5} />
          </div>
        </div>
      </div>
    );
  }

  const sinCuotasHoy = radar.hoy.length === 0;
  const sello = sinCuotasHoy ? "Día al día" : "Vence hoy";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Radar del día"
        title="Hoy"
        subtitle="Lo que tenés que cobrar, lo vencido y lo que se viene."
        action={
          <>
            {verContabilidad ? (
              <Button
                variant="outline"
                onClick={() => setCerrarDiaAbierto(true)}
                disabled={yaCerrado}
                title={
                  yaCerrado
                    ? "La caja de hoy ya está cerrada"
                    : "Registrá el arqueo y cerrá el día"
                }
                className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-accent px-3 text-sm font-semibold text-surface transition-colors duration-150 hover:bg-accent-ink disabled:bg-surface-2 disabled:text-ink-2"
              >
                <Banknote className="h-4 w-4" aria-hidden="true" />
                {yaCerrado ? "Caja cerrada" : "Cerrar Día"}
              </Button>
            ) : null}
            {bloqueado ? (
              <Button
                type="button"
                size="sm"
                onClick={abrirAviso}
                className="min-h-10 gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Nueva venta
              </Button>
            ) : (
              <Link
                href="/ventas/nueva"
            data-soporte-accion=""
                className="focus-ring inline-flex min-h-10 items-center gap-1.5 rounded-md border border-transparent bg-accent px-3 text-sm font-semibold text-surface transition-colors duration-150 hover:bg-accent-ink"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Nueva venta
              </Link>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3 lg:items-start">
        <div className="space-y-5 lg:col-span-2">
          {/* Hero editorial: la cifra del día */}
          <section
            aria-labelledby="hero-cobro"
            className="surface surface-pad animate-rise relative overflow-hidden"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 pr-2">
              <div className="pr-2">
                <p className="eyebrow">
                  {fechaLarga || "Hoy"}
                </p>
                <h2 id="hero-cobro" className="eyebrow mt-2 font-sans">
                  Total a cobrar hoy
                </h2>
              </div>
              <Badge
                tone={sinCuotasHoy ? "neutral" : "amber"}
                stamp
                tilt={!sinCuotasHoy}
                className="shrink-0"
              >
                {sello}
              </Badge>
            </div>

            <div className="mt-3 flex flex-wrap items-end gap-x-2">
              <p className="amount text-display tabular text-ink shrink-0 sm:text-display lg:text-[clamp(2.5rem,5vw,3.5rem)]">
                <span className="mr-1 align-baseline text-title text-ink-3">
                  $
                </span>
                {heroInteger}
                {heroDecimals ? (
                  <span className="text-title text-ink-3">,{heroDecimals}</span>
                ) : null}
              </p>
            </div>

            <p className="mt-2 text-sm text-ink-3">
              {radar.hoy.length === 1
                ? "1 cuota programada para hoy"
                : `${radar.hoy.length} cuotas programadas para hoy`}
            </p>

            <div className="mt-5 flex items-center gap-4 border-t border-line pt-4">
              <ProgressRing value={progreso} size={56} label={`${porcentaje}%`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="eyebrow">Cobrado hoy</p>
                  <p className="amount tabular text-h2 text-accent">
                    {formatMoney(radar.cobradoHoy)}
                  </p>
                </div>
                <ProgressBar value={progreso} tone="accent" className="mt-2" />
                <p className="mt-1.5 text-sm text-ink-3">
                  {radar.aCobrarHoy > 0
                    ? `Faltan ${formatMoney(radar.aCobrarHoy)} para cerrar el día.`
                    : "Día cerrado: no queda nada pendiente por hoy."}
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-4 px-1">
              <Metrica
                etiqueta="Cartera"
                valor={formatMoney(radar.carteraTotal)}
              />
              <Metrica
                etiqueta="Vencido"
                valor={formatMoney(radar.vencidoTotal)}
                tono="danger"
              />
              <Metrica
                etiqueta="En mora"
                valor={`${radar.clientesConAtraso}`}
                detalle={
                  radar.clientesConAtraso === 1 ? "cliente" : "clientes"
                }
              />
            </div>
          </section>

          {/* Tabs con conteos: las vencidas no quedan escondidas */}
          <div className="space-y-4">
            <Segmented
              value={tab}
              onChange={(valor) => setTab(valor as Tab)}
              options={[
                { value: "hoy", label: "Hoy", count: radar.hoy.length },
                {
                  value: "vencidas",
                  label: "Vencidas",
                  count: radar.vencidas.length,
                },
                {
                  value: "proximas",
                  label: "Próximas",
                  count: radar.proximas.length,
                },
              ]}
            />

            <div className="flex items-end justify-between gap-3">
              <SectionHeading title={TITULOS[tab]} />
              <p className="tabular text-sm text-ink-3">
                {cuotas.length === 1
                  ? "1 cuota"
                  : `${cuotas.length} cuotas`}
                {totalVisible > 0 ? ` · ${formatMoney(totalVisible)}` : ""}
              </p>
            </div>

            {cuotas.length === 0 ? (
              <EmptyState
                icon={VACIO[tab].icon}
                title={VACIO[tab].title}
                description={VACIO[tab].description}
                tone={VACIO[tab].tone}
                action={
                  VACIO[tab].cta ? (
                    <Link
                      href={
                        VACIO[tab].cta === "venta"
                          ? "/ventas/nueva"
                          : "/clientes"
                      }
                      className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-md bg-accent px-4 text-sm font-semibold text-surface transition-colors duration-150 hover:bg-accent-ink"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      {VACIO[tab].cta === "venta"
                        ? "Nueva venta"
                        : "Ver clientes"}
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <ul className="surface overflow-hidden animate-fade">
                {cuotas.map((cuota) => (
                  <FilaCobro
                    key={cuota.id}
                    cuota={cuota}
                    onCobrar={() => setCuotaSeleccionada(cuota)}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Panel de resumen en escritorio */}
        <aside className="hidden lg:col-span-1 lg:block">
          <div className="sticky top-6 space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle>Cartera y mora</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-ink-2">Cartera total</span>
                  <span className="amount tabular text-h2 text-ink">
                    {formatMoney(radar.carteraTotal)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-ink-2">Vencido</span>
                  <span className="amount tabular text-h2 text-danger">
                    {formatMoney(radar.vencidoTotal)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-ink-2">Clientes en mora</span>
                  <span className="tabular text-sm font-semibold text-ink">
                    {radar.clientesConAtraso} · {radar.vencidasCount}{" "}
                    {radar.vencidasCount === 1 ? "cuota" : "cuotas"}
                  </span>
                </div>
                <Button
                  variant="outline"
                  fullWidth
                  onClick={() => setTab("vencidas")}
                  className="min-h-11"
                >
                  Ver vencidas
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle>Próximos 7 días</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-0">
                  {prevision.map((dia) => (
                    <div
                      key={dia.offset}
                      className="flex items-baseline justify-between gap-3 border-b border-line py-2 last:border-b-0"
                    >
                      <span className="text-sm capitalize text-ink-2">
                        {dia.label}
                      </span>
                      <span
                        className={`tabular text-sm ${
                          dia.monto > 0
                            ? "font-semibold text-ink"
                            : "text-ink-3"
                        }`}
                      >
                        {dia.monto > 0 ? formatMoney(dia.monto) : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card tone="flat">
              <CardContent className="flex items-start gap-3">
                <Wallet
                  className="mt-0.5 h-5 w-5 shrink-0 text-accent"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Cobrado esta semana
                  </p>
                  <p className="amount tabular text-h2 text-accent">
                    {formatMoney(radar.cobradoSemana)}
                  </p>
                  <p className="text-sm text-ink-3">
                    Ya está registrado en tu libreta.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </aside>
      </div>

      <RegistrarPagoModal
        cuota={cuotaSeleccionada}
        onClose={() => setCuotaSeleccionada(null)}
      />
      {verContabilidad ? (
        <CerrarDiaModal
          open={cerrarDiaAbierto}
          onClose={() => setCerrarDiaAbierto(false)}
        />
      ) : null}
    </div>
  );
}

function Metrica({
  etiqueta,
  valor,
  detalle,
  tono = "default",
}: {
  etiqueta: string;
  valor: string;
  detalle?: string;
  tono?: "default" | "danger";
}) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="eyebrow">{etiqueta}</p>
      <p
        className={`mt-1 truncate tabular text-sm font-semibold ${
          tono === "danger" ? "text-danger" : "text-ink"
        }`}
      >
        {valor}
      </p>
      {detalle ? <p className="text-xs text-ink-3">{detalle}</p> : null}
    </div>
  );
}

function FilaCobro({
  cuota,
  onCobrar,
}: {
  cuota: CuotaRadar;
  onCobrar: () => void;
}) {
  const nombre = cuota.clienteNombre || "Cliente";
  const telefono = whatsappPhone(cuota.clienteTelefono);
  const pagada = cuota.estado === "pagada";
  // D2: el saldo del radar ya viene neto de devoluciones parciales.
  const saldo = Math.max(0, cuota.saldoNeto);
  const vencimiento = dueLabel(cuota.fecha_vencimiento);

  const claseVencimiento =
    vencimiento.tone === "overdue"
      ? "text-danger"
      : vencimiento.tone === "today"
        ? "text-amber"
        : "text-ink-3";

  const mensajeWhatsApp = `Hola ${nombre}, te recuerdo la cuota ${
    cuota.numero_cuota
  }${cuota.totalCuotas ? ` de ${cuota.totalCuotas}` : ""} por ${formatMoney(
    saldo
  )}. ${vencimiento.label}.`;

  return (
    <li className="ledger-row">
      <div className="flex flex-col gap-2.5 px-4 py-3 lg:flex-row lg:items-center lg:gap-6 lg:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Avatar name={nombre} size={40} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/clientes/${cuota.clienteId}`}
                className="focus-ring truncate rounded-sm text-body font-semibold text-ink transition-colors duration-150 hover:text-accent"
              >
                {nombre}
              </Link>
              {pagada ? (
                <Badge tone="accent" stamp>
                  Pagada
                </Badge>
              ) : vencimiento.tone === "overdue" ? (
                <Badge tone="danger" stamp tilt>
                  Vencida
                </Badge>
              ) : vencimiento.tone === "today" ? (
                <Badge tone="amber" stamp tilt>
                  Vence hoy
                </Badge>
              ) : null}
            </div>
            <p className="truncate text-sm text-ink-3">
              {cuota.productoNombre || "Venta a crédito"}
            </p>
            <p className="mt-0.5 text-sm text-ink-3">
              <span className="tabular">
                Cuota {cuota.numero_cuota}
                {cuota.totalCuotas ? ` de ${cuota.totalCuotas}` : ""}
              </span>
              <span aria-hidden="true"> · </span>
              <span className={pagada ? "text-accent" : claseVencimiento}>
                {pagada ? "Cobrada" : vencimiento.label}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:pl-[52px] lg:pl-0">
          {telefono ? (
            <>
              <a
                href={`https://wa.me/${telefono}?text=${encodeURIComponent(
                  mensajeWhatsApp
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Escribir por WhatsApp a ${nombre}`}
                className="focus-ring inline-flex h-11 w-11 items-center justify-center rounded-md border border-line text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-accent"
              >
                <MessageCircle
                  className="h-[18px] w-[18px]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </a>
              <a
                href={`tel:${telefono}`}
                aria-label={`Llamar a ${nombre}`}
                className="focus-ring inline-flex h-11 w-11 items-center justify-center rounded-md border border-line text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-accent"
              >
                <Phone
                  className="h-[18px] w-[18px]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </a>
            </>
          ) : null}

          <div className="ml-auto text-right lg:ml-4 lg:w-32">
            <p className="amount tabular text-h2 text-ink">
              {formatMoney(pagada ? cuota.monto : saldo)}
            </p>
            {!pagada && cuota.monto_pagado > 0 ? (
              <p className="tabular text-micro text-amber">
                Pagó {formatMoney(cuota.monto_pagado)}
              </p>
            ) : null}
          </div>

          {pagada ? (
            <span className="inline-flex min-h-11 items-center gap-1 pl-1 text-sm font-semibold text-accent">
              <CheckCircle2
                className="h-[18px] w-[18px]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Cobrado
            </span>
          ) : (
            <Button
              size="sm"
              variant="primary"
              onClick={onCobrar}
              className="min-h-11 min-w-[5.5rem]"
              aria-label={`Cobrar la cuota ${cuota.numero_cuota} de ${nombre}`}
            >
              Cobrar
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, RotateCcw } from "lucide-react";

import { formatMoney } from "@/lib/format";
import {
  DEMO_CAJA,
  DEMO_DUENA,
  DEMO_NEGOCIO,
  DEMO_PRODUCTOS,
  type DemoProducto,
} from "@/lib/demoData";

const ETAPAS = [
  { id: "elegir", corta: "Elegí", titulo: "Tu cliente elige" },
  { id: "consulta", corta: "Consulta", titulo: "La consulta viaja por WhatsApp" },
  { id: "venta", corta: "Venta", titulo: "La venta queda en la libreta" },
  { id: "cierre", corta: "Cierre", titulo: "El día cierra ordenado" },
] as const;

type Etapa = (typeof ETAPAS)[number]["id"];

function precioEfectivo(producto: DemoProducto) {
  return producto.precioOferta ?? producto.precio;
}

function cuotaDeEjemplo(producto: DemoProducto) {
  if (!producto.precioCuotas || !producto.cantidadCuotas) return null;
  return {
    total: producto.precioCuotas,
    cantidad: producto.cantidadCuotas,
    valor: Math.round(producto.precioCuotas / producto.cantidadCuotas),
  };
}

export function MostradorVivo({
  demoHref = "/demo",
}: {
  demoHref?: string;
}) {
  const productos = useMemo(
    () =>
      [
        DEMO_PRODUCTOS.find((p) => p.slug === "cartera-roja-cuero"),
        DEMO_PRODUCTOS.find((p) => p.slug === "remera-algodon-blanca"),
        DEMO_PRODUCTOS.find((p) => p.slug === "perfume-ambar-50"),
      ].filter((p): p is DemoProducto => Boolean(p)),
    [],
  );
  const [slug, setSlug] = useState(productos[0]?.slug ?? "");
  const [etapa, setEtapa] = useState<Etapa>("elegir");
  const producto = productos.find((p) => p.slug === slug) ?? productos[0];
  const numeroEtapa = ETAPAS.findIndex((e) => e.id === etapa);
  const cuotas = producto ? cuotaDeEjemplo(producto) : null;
  const precio = producto ? precioEfectivo(producto) : 0;
  const diferencia = DEMO_CAJA.saldo - (DEMO_CAJA.efectivo + DEMO_CAJA.transferencias);

  if (!producto) return null;

  return (
    <section
      aria-label="Mostrador de ejemplo interactivo"
      className="w-full overflow-hidden rounded-[1.4rem] border border-ink/20 bg-surface shadow-[10px_12px_0_0_rgba(25,23,18,0.1)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-ink-2">
          Mostrador de ejemplo · datos ficticios
        </p>
        <span className="rounded-full border border-accent/30 bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent">
          Solo lectura
        </span>
      </div>

      <div className="px-4 py-4 sm:px-5 sm:py-5">
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Etapas del mostrador">
          {ETAPAS.map((item, indice) => {
            const activa = item.id === etapa;
            const completada = indice < numeroEtapa;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={activa}
                onClick={() => setEtapa(item.id)}
                className={`focus-ring min-h-[44px] rounded-lg border px-1.5 py-1 text-xs font-semibold leading-tight transition-colors motion-reduce:transition-none ${
                  activa
                    ? "border-accent bg-accent text-surface"
                    : completada
                      ? "border-accent/35 bg-accent-soft text-accent"
                      : "border-line bg-transparent text-ink-2 hover:border-ink/30 hover:text-ink"
                }`}
              >
                {indice + 1}. {item.corta}
              </button>
            );
          })}
        </div>

        <div
          key={`${etapa}-${slug}`}
          aria-live="polite"
          aria-atomic="true"
          className="motion-safe:animate-rise motion-reduce:animate-none"
        >
          <p className="mt-4 text-xs font-bold uppercase tracking-[0.14em] text-accent">
            {ETAPAS[numeroEtapa]?.titulo}
          </p>

          {etapa === "elegir" ? (
            <div className="mt-2 grid gap-4 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] sm:items-center">
              <div className="overflow-hidden rounded-xl border border-line bg-paper">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={producto.imagen}
                  alt={`${producto.nombre} en la demo de GADU Control`}
                  width={800}
                  height={1000}
                  loading="eager"
                  className="aspect-[4/3] h-full w-full object-cover"
                />
              </div>
              <div>
                <p className="font-display text-h2 leading-tight text-ink">
                  {producto.nombre}
                </p>
                <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-ink">
                  <span className="amount text-h2 font-semibold">
                    {formatMoney(precio)}
                  </span>
                  {producto.precioOferta ? (
                    <span className="text-sm text-ink-2 line-through">
                      {formatMoney(producto.precio)}
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-sm text-ink-2">
                  {cuotas
                    ? `Plan de ${cuotas.cantidad} cuotas de ${formatMoney(cuotas.valor)} · total ${formatMoney(cuotas.total)}`
                    : "Pago único. Datos de ejemplo."}
                </p>
                <div
                  className="mt-3 flex flex-wrap gap-2"
                  role="group"
                  aria-label="Elegí un producto de ejemplo"
                >
                  {productos.map((item) => (
                    <button
                      key={item.slug}
                      type="button"
                      aria-pressed={item.slug === producto.slug}
                      onClick={() => setSlug(item.slug)}
                      className={`focus-ring min-h-[44px] rounded-full border px-3 text-left text-sm font-semibold transition-colors motion-reduce:transition-none ${
                        item.slug === producto.slug
                          ? "border-ink bg-ink text-paper"
                          : "border-line bg-transparent text-ink-2 hover:border-ink/40 hover:text-ink"
                      }`}
                    >
                      {item.nombre}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {etapa === "consulta" ? (
            <div className="mt-2 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] sm:items-center">
              <div>
                <div className="flex items-center gap-3 rounded-2xl rounded-tl-sm border border-line bg-paper px-4 py-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={producto.imagen}
                    alt={`${producto.nombre} en la consulta de ejemplo`}
                    width={800}
                    height={1000}
                    loading="lazy"
                    className="h-14 w-14 rounded-lg object-cover"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">Consulta para {DEMO_NEGOCIO.nombre_negocio}</p>
                    <p className="mt-1 text-sm text-ink-2">
                      Hola, {DEMO_DUENA.nombre}. Quiero {producto.nombre} por{" "}
                      {formatMoney(precio)}. ¿Está disponible?
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-sm text-ink-2">
                  Tu cliente elige en el catálogo y la consulta te llega por WhatsApp.
                  La conversación sigue en tu WhatsApp: GADU no lee ni responde por vos.
                </p>
              </div>
              <div className="rounded-xl border border-dashed border-accent/40 bg-accent-soft/50 p-3 text-sm text-ink-2">
                <p className="font-semibold text-ink">Lo que queda anotado</p>
                <p className="mt-1">
                  Producto, precio y link de quien compartió el catálogo. La venta todavía no está registrada.
                </p>
              </div>
            </div>
          ) : null}

          {etapa === "venta" ? (
            <div className="mt-2 grid gap-4 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
              <div className="rounded-xl border border-line bg-paper p-4">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink-2">
                  Venta de ejemplo
                </p>
                <p className="mt-1 font-display text-h2 text-ink">{producto.nombre}</p>
                <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-line pt-3">
                  <span className="text-sm font-semibold text-ink-2">Total</span>
                  <span className="amount text-h2 font-semibold text-ink">{formatMoney(precio)}</span>
                </div>
                {cuotas ? (
                  <p className="mt-1 text-right text-sm text-ink-2">
                    Plan de {cuotas.cantidad} cuotas · {formatMoney(cuotas.valor)} cada una
                  </p>
                ) : null}
              </div>
              <div className="flex flex-col justify-center gap-2 text-sm text-ink-2">
                <p className="font-semibold text-ink">Queda en la ficha del cliente</p>
                <p>Venta, cuotas, pagos y recibos. Cuando cobrás una cuota, la anotás ahí mismo.</p>
              </div>
            </div>
          ) : null}

          {etapa === "cierre" ? (
            <div className="mt-2 grid gap-4 sm:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
              <div className="rounded-xl bg-ink p-4 text-paper">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-paper/70">
                  Cierre de caja de ejemplo
                </p>
                <p className="amount mt-1 font-display text-title">{formatMoney(DEMO_CAJA.saldo)}</p>
                <p className="text-sm text-paper/75">Saldo esperado · {DEMO_CAJA.cierre}</p>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-paper/20 pt-3 text-sm">
                  <div>
                    <dt className="text-paper/70">Efectivo</dt>
                    <dd className="font-semibold">{formatMoney(DEMO_CAJA.efectivo)}</dd>
                  </div>
                  <div>
                    <dt className="text-paper/70">Transferencias</dt>
                    <dd className="font-semibold">{formatMoney(DEMO_CAJA.transferencias)}</dd>
                  </div>
                </dl>
              </div>
              <div className="flex flex-col justify-center text-sm text-ink-2">
                <p className="font-semibold text-ink">Cerrás con historial</p>
                <p className="mt-1">
                  Ventas del día {formatMoney(DEMO_CAJA.ventasDelDia)} · gastos{" "}
                  {formatMoney(DEMO_CAJA.gastos)} · diferencia{" "}
                  <span className="font-semibold text-ink">
                    {diferencia === 0
                      ? formatMoney(0)
                      : `${diferencia < 0 ? "−" : "+"} ${formatMoney(Math.abs(diferencia))}`}
                  </span>.
                </p>
                <p className="mt-2">Cifras de ejemplo. La caja real calcula con tus ventas y pagos.</p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div className="flex items-center gap-2">
            {numeroEtapa > 0 ? (
              <button
                type="button"
                onClick={() => setEtapa(ETAPAS[numeroEtapa - 1].id)}
                className="focus-ring min-h-[44px] rounded-md px-2 text-sm font-semibold text-ink-2 hover:text-ink"
              >
                ← Volver
              </button>
            ) : null}
            {etapa === "cierre" ? (
              <button
                type="button"
                onClick={() => {
                  setEtapa("elegir");
                  setSlug(productos[0]?.slug ?? "");
                }}
                className="focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-ink-2 hover:text-ink"
              >
                <RotateCcw aria-hidden="true" className="h-4 w-4" />
                Reiniciar
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {numeroEtapa < ETAPAS.length - 1 ? (
              <button
                type="button"
                onClick={() => setEtapa(ETAPAS[numeroEtapa + 1].id)}
                className="focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-accent px-3.5 text-sm font-semibold text-surface transition-colors hover:bg-accent-ink motion-reduce:transition-none"
              >
                {etapa === "elegir" ? "Armar consulta" : etapa === "consulta" ? "Ver venta y cuotas" : "Ver cierre de caja"}
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </button>
            ) : (
              <Link
                href={demoHref}
                className="focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-md text-sm font-semibold text-accent underline underline-offset-4"
              >
                Abrir la demo completa
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

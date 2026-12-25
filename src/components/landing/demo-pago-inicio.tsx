"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { formatMoney } from "@/lib/format";
import { DEMO_PRODUCTOS } from "@/lib/demoData";

/**
 * Demo corta de /inicio: la misma cartera de ejemplo se puede ver al contado
 * o en cuotas. No hay pasarela ni cobro: solo muestra el mensaje de consulta
 * que se armaría para continuar la conversación por WhatsApp.
 */
export function DemoPagoInicio({ demoHref }: { demoHref: string }) {
  const producto = DEMO_PRODUCTOS.find(
    (item) => item.slug === "cartera-roja-cuero",
  );
  const [modo, setModo] = useState<"contado" | "cuotas">("contado");
  const [mostrarMensaje, setMostrarMensaje] = useState(false);

  if (!producto) return null;

  const precioLista = producto.precio;
  const precioContado = producto.precioOferta ?? producto.precio;
  const ahorro = Math.max(0, precioLista - precioContado);
  const tieneCuotas = Boolean(producto.precioCuotas && producto.cantidadCuotas);
  const totalCuotas = producto.precioCuotas ?? precioLista;
  const cantidadCuotas = producto.cantidadCuotas ?? 1;
  const valorCuota = Math.round(totalCuotas / cantidadCuotas);
  const esContado = modo === "contado";
  const mensaje = esContado
    ? `Hola, me interesa ${producto.nombre} al contado.`
    : `Hola, me interesa ${producto.nombre} en ${cantidadCuotas} cuotas.`;

  function cambiarModo(siguiente: "contado" | "cuotas") {
    setModo(siguiente);
    setMostrarMensaje(false);
  }

  return (
    <section
      id="demo"
      aria-labelledby="demo-inicio-titulo"
      className="scroll-mt-24 bg-[#f4f1e9] py-16 sm:py-20 lg:py-[104px]"
    >
      <div className="mx-auto grid w-[min(1200px,calc(100%-30px))] items-center gap-10 sm:w-[min(1200px,calc(100%-48px))] lg:grid-cols-[0.9fr_1.1fr] lg:gap-12">
        <div>
          <p className="inline-flex items-center gap-2.5 font-sans text-[0.72rem] font-bold uppercase tracking-[0.18em] text-[#2d4fe3]">
            <span aria-hidden="true" className="h-px w-5 bg-[#2d4fe3]" />
            Probalo ahora
          </p>
          <h2
            id="demo-inicio-titulo"
            className="mt-4 max-w-[580px] font-display text-[2.7rem] font-semibold leading-[0.95] tracking-[-0.045em] text-[#191712] sm:text-[3.5rem] lg:text-[4.1rem]"
          >
            Elegí cómo paga.{" "}
            <span className="text-[#2d4fe3]">
              Mirá qué le llega a tu WhatsApp.
            </span>
          </h2>
          <p className="mt-4 max-w-[520px] text-[1.04rem] leading-[1.65] text-[#57534a]">
            Contado o en cuotas: la consulta se arma sola con el producto y la
            forma de pago. Probalo acá. Los importes son ficticios.
          </p>
          <Link
            href={demoHref}
            className="focus-ring mt-6 inline-flex min-h-[48px] items-center gap-2 rounded-[10px] border border-[#bfbdb5] px-5 py-2.5 text-sm font-bold text-[#191712] transition-colors hover:border-[#2d4fe3] hover:bg-[#fcfaf5] hover:text-[#233fb1] motion-reduce:transition-none"
          >
            Ver la demo completa{" "}
            <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>

        <div className="relative">
          <div className="relative mx-auto max-w-[540px] rounded-[20px] border border-[#d5d2cb] bg-[#fcfaf5] p-5 shadow-[0_24px_50px_-34px_rgba(25,23,18,0.45)] sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="relative h-[104px] w-[84px] shrink-0 overflow-hidden rounded-[12px] bg-[#f4f1e9]">
                  <Image
                    src={producto.imagen}
                    alt={`${producto.nombre}, producto de ejemplo`}
                    width={160}
                    height={200}
                    loading="eager"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div>
                  <p className="text-[0.62rem] font-bold uppercase tracking-[0.16em] text-[#57534a]">
                    Producto de ejemplo
                  </p>
                  <p className="mt-1 font-display text-[1.35rem] font-semibold leading-tight text-[#191712]">
                    {producto.nombre}
                  </p>
                  <p className="mt-1 text-sm text-[#57534a]">
                    Precio de lista{" "}
                    <strong className="font-semibold text-[#191712]">
                      {formatMoney(precioLista)}
                    </strong>
                  </p>
                </div>
              </div>
              <span className="rounded-full border border-[#d5d2cb] px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-[0.12em] text-[#57534a]">
                Catálogo
              </span>
            </div>

            <div
              role="group"
              aria-label="Forma de pago"
              className="mt-5 flex gap-1.5 rounded-full bg-[#f0ece1] p-1.5"
            >
              <button
                type="button"
                aria-pressed={esContado}
                onClick={() => cambiarModo("contado")}
                className={`focus-ring min-h-[44px] flex-1 rounded-full px-3 text-sm font-bold transition-colors motion-reduce:transition-none ${
                  esContado
                    ? "bg-[#2d4fe3] text-[#fcfaf5]"
                    : "text-[#57534a] hover:text-[#191712]"
                }`}
              >
                Contado
              </button>
              <button
                type="button"
                aria-pressed={!esContado}
                disabled={!tieneCuotas}
                onClick={() => cambiarModo("cuotas")}
                className={`focus-ring min-h-[44px] flex-1 rounded-full px-3 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none ${
                  !esContado
                    ? "bg-[#2d4fe3] text-[#fcfaf5]"
                    : "text-[#57534a] hover:text-[#191712]"
                }`}
              >
                En cuotas
              </button>
            </div>

            <p className="mt-4 text-sm text-[#57534a]">
              {esContado
                ? "Precio promocional al contado"
                : `Plan de pago en ${cantidadCuotas} cuotas`}
            </p>
            <p className="mt-0.5 font-display text-[2.4rem] font-semibold leading-none tracking-[-0.045em] tabular-nums text-[#191712]">
              {esContado
                ? formatMoney(precioContado)
                : `${cantidadCuotas} × ${formatMoney(valorCuota)}`}
            </p>
            <p className="mt-1.5 text-sm text-[#57534a]">
              {esContado
                ? ahorro > 0
                  ? `Ahorrás ${formatMoney(ahorro)} respecto del precio de lista.`
                  : "Precio de lista de ejemplo."
                : `Total financiado: ${formatMoney(totalCuotas)}.`}
            </p>

            <button
              type="button"
              onClick={() => setMostrarMensaje(true)}
              className="focus-ring mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[10px] bg-[#2d4fe3] px-5 py-3 text-sm font-bold text-[#fcfaf5] transition-colors hover:bg-[#233fb1] motion-reduce:transition-none"
            >
              Ver ejemplo de consulta{" "}
              <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </button>

            <div aria-live="polite">
              {mostrarMensaje ? (
                <div className="mt-4 rounded-[10px] rounded-tl-none border border-[#2d4fe3]/15 bg-[#e7e9f3] px-4 py-3 text-sm text-[#233fb1]">
                  <span className="block text-[0.62rem] font-bold uppercase tracking-[0.14em] text-[#233fb1]">
                    Así llega a tu WhatsApp
                  </span>
                  <span className="mt-1 block">“{mensaje}”</span>
                </div>
              ) : null}
            </div>
            <p className="mt-3 text-xs text-[#57534a]">
              Vista de ejemplo con datos ficticios. La conversación sigue en tu
              WhatsApp.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";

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
      className="bg-white py-16 sm:py-20 lg:py-[92px]"
    >
      <div className="mx-auto grid w-[min(1160px,calc(100%-30px))] items-center gap-8 sm:w-[min(1160px,calc(100%-40px))] lg:grid-cols-[0.9fr_1.1fr] lg:gap-9">
        <div>
          <p className="font-sans text-[0.78rem] font-extrabold uppercase tracking-[0.12em] text-[#176b4e] before:mr-2 before:inline-block before:h-0.5 before:w-[22px] before:align-middle before:bg-[#ffbd59] before:content-['']">
            Probalo ahora
          </p>
          <h2
            id="demo-inicio-titulo"
            className="mt-3 font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-[-0.045em] text-[#14251f] sm:text-4xl lg:text-[3.1rem]"
          >
            Así de simple puede ser vender en cuotas.
          </h2>
          <p className="mt-4 max-w-[520px] text-base leading-[1.6] text-[#64736c]">
            Interactuá con este ejemplo y mirá cómo cambia la consulta según la
            forma de pago. Los importes son ficticios.
          </p>
          <Link
            href={demoHref}
            className="focus-ring mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#10251e] px-6 py-3 text-sm font-extrabold text-white transition-colors hover:bg-[#17372c] motion-reduce:transition-none"
          >
            Ver la demo completa <span aria-hidden="true">↗</span>
          </Link>
        </div>

        <div className="rounded-[24px] border border-[#e4e9e3] bg-white p-5 shadow-[0_20px_60px_rgba(17,45,32,0.10)] sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <p className="font-display text-base font-extrabold text-[#14251f]">
              Producto de ejemplo
            </p>
            <span className="rounded-full bg-[#edf4e9] px-3 py-1.5 text-xs font-extrabold text-[#176b4e]">
              Catálogo
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 border-b border-[#e4e9e3] py-4">
            <span className="text-[0.95rem] text-[#14251f]">{producto.nombre}</span>
            <strong className="font-display text-[1.05rem] text-[#14251f]">
              {formatMoney(precioLista)}
            </strong>
          </div>

          <div
            role="group"
            aria-label="Forma de pago"
            className="mt-4 flex gap-1.5 rounded-full bg-[#eff3ed] p-1.5"
          >
            <button
              type="button"
              aria-pressed={esContado}
              onClick={() => cambiarModo("contado")}
              className={`focus-ring min-h-[44px] flex-1 rounded-full px-3 text-sm font-extrabold transition-colors motion-reduce:transition-none ${
                esContado
                  ? "bg-[#10251e] text-white"
                  : "text-[#64736c] hover:text-[#14251f]"
              }`}
            >
              Contado
            </button>
            <button
              type="button"
              aria-pressed={!esContado}
              disabled={!tieneCuotas}
              onClick={() => cambiarModo("cuotas")}
              className={`focus-ring min-h-[44px] flex-1 rounded-full px-3 text-sm font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none ${
                !esContado
                  ? "bg-[#10251e] text-white"
                  : "text-[#64736c] hover:text-[#14251f]"
              }`}
            >
              En cuotas
            </button>
          </div>

          <p className="mt-4 text-sm text-[#64736c]">
            {esContado
              ? "Precio promocional al contado"
              : `Plan de pago en ${cantidadCuotas} cuotas`}
          </p>
          <p className="mt-0.5 font-display text-[2.2rem] font-extrabold leading-none tracking-[-0.055em] text-[#14251f]">
            {esContado
              ? formatMoney(precioContado)
              : `${cantidadCuotas} × ${formatMoney(valorCuota)}`}
          </p>
          <p className="mt-1.5 text-sm text-[#64736c]">
            {esContado
              ? ahorro > 0
                ? `Ahorrás ${formatMoney(ahorro)} respecto del precio de lista.`
                : "Precio de lista de ejemplo."
              : `Total financiado: ${formatMoney(totalCuotas)}.`}
          </p>

          <button
            type="button"
            onClick={() => setMostrarMensaje(true)}
            className="focus-ring mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-full bg-[#10251e] px-5 py-3 text-sm font-extrabold text-white transition-colors hover:bg-[#17372c] motion-reduce:transition-none"
          >
            Ver ejemplo de consulta
          </button>

          <div aria-live="polite">
            {mostrarMensaje ? (
              <p className="mt-4 rounded-[14px] bg-[#e9f5e5] px-4 py-3 text-sm text-[#214d32]">
                “{mensaje}”
              </p>
            ) : null}
          </div>
          <p className="mt-3 text-xs text-[#64736c]">
            Vista de ejemplo con datos ficticios. La conversación sigue en tu
            WhatsApp.
          </p>
        </div>
      </div>
    </section>
  );
}

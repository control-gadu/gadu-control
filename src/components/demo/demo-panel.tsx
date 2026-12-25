"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  Banknote,
  BarChart3,
  CreditCard,
  PackageCheck,
  ShoppingBag,
  Wallet,
} from "lucide-react";

import { formatMoney } from "@/lib/format";
import { DEMO_CAJA, DEMO_NEGOCIO, DEMO_VENTAS } from "@/lib/demoData";
import { cn } from "@/lib/utils";
import { DemoCatalogo } from "./demo-catalogo";

type Pestana = "catalogo" | "ventas" | "caja";

const PESTANAS: Array<{ id: Pestana; label: string; icono: typeof ShoppingBag }> = [
  { id: "catalogo", label: "Catálogo vivo", icono: ShoppingBag },
  { id: "ventas", label: "Ventas", icono: PackageCheck },
  { id: "caja", label: "Caja", icono: Wallet },
];

interface DemoPanelProps {
  /** Destino para "Crear mi cuenta gratis"; conserva origen, next y ref de la visita. */
  registroHref?: string;
  demoPublicado?: {
    productos: Array<{
      id: string;
      nombre: string;
      categoria: string | null;
      descripcion: string | null;
      precio_venta: number;
      precio_cuotas?: number | null;
      cantidad_cuotas?: number | null;
      precio_oferta?: number | null;
      promo_cuotas?: number | null;
      promo_monto?: number | null;
      stock_actual: number;
      imagen_url: string | null;
      imagenes?: string[] | null;
      etiquetas?: string[];
      codigo?: string | null;
      slug?: string | null;
      guia_talles?: string | null;
      oculto?: boolean;
      oculto_hasta?: string | null;
    }>;
    /** `promo.evento`: configuración del bloque promocional de la demo. */
    promo?: unknown;
    negocio?: {
      nombre_negocio: string;
      slug: string;
      telefono: string | null;
      logo_url: string | null;
      tema_catalogo?: string | null;
      modo_catalogo?: "dia" | "noche" | null;
      instagram_url?: string | null;
      envios_texto?: string | null;
    };
  } | null;
}

/**
 * Sandbox de la demo. Todo es estático y de solo lectura: no hay Supabase,
 * IndexedDB ni escrituras. La pestaña Catálogo es la experiencia interactiva;
 * Ventas y Caja muestran el resto del día con cifras ficticias.
 */
export function DemoPanel({
  demoPublicado,
  registroHref = "/registro",
}: DemoPanelProps) {
  const [pestana, setPestana] = useState<Pestana>("catalogo");
  const nombreDemo =
    demoPublicado?.negocio?.nombre_negocio || DEMO_NEGOCIO.nombre_negocio;

  return (
    <div className="overflow-hidden rounded-[26px] border-2 border-[#14251f] bg-[#fffdf7] shadow-[10px_10px_0_#2d4fe3]">
      <div className="border-b border-[#14251f]/15 px-4 pb-3 pt-5 sm:px-6 sm:pt-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.18em] text-[#2442b8]">
              Estás probando
            </p>
            <h2 className="mt-1 font-display text-[1.8rem] font-semibold leading-none tracking-[-0.025em] text-[#14251f] sm:text-[2.2rem]">
              {nombreDemo}
            </h2>
            <p className="mt-2 max-w-[560px] text-sm leading-[1.55] text-[#5c6258]">
              Fotos y datos de ejemplo. No se guardan cambios ni se escribe en
              la base real.
            </p>
          </div>
          <a
            href={registroHref}
            className="focus-ring inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#14251f] px-4 py-2 text-sm font-bold text-[#fffaf0] shadow-[0_3px_0_#b9ad99] transition hover:-translate-y-0.5 motion-reduce:transition-none"
          >
            Crear mi cuenta gratis
            <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
          </a>
        </div>

        <div
          className="mt-5 grid w-full grid-cols-3 gap-1 rounded-full bg-[#f0e9db] p-1.5 sm:flex sm:w-fit sm:gap-1.5"
          role="tablist"
          aria-label="Secciones de la demo"
        >
          {PESTANAS.map(({ id, label, icono: Icono }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pestana === id}
              aria-controls={`demo-${id}`}
              onClick={() => setPestana(id)}
              className={cn(
                "focus-ring inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-full px-2 text-[0.72rem] font-bold transition motion-reduce:transition-none sm:shrink-0 sm:px-4 sm:text-sm",
                pestana === id
                  ? "bg-[#2d4fe3] text-[#fffaf0]"
                  : "text-[#3f5147] hover:bg-[#fffaf0] hover:text-[#14251f]",
              )}
            >
              <Icono aria-hidden="true" className="hidden h-4 w-4 shrink-0 sm:block" />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 pb-6 pt-5 sm:px-6 sm:pb-8">
        <section
          id="demo-catalogo"
          role="tabpanel"
          aria-label="Catálogo vivo de la demo"
          className={pestana === "catalogo" ? undefined : "hidden"}
        >
          <DemoCatalogo demoPublicado={demoPublicado} />
        </section>

        {pestana === "ventas" ? (
          <section id="demo-ventas" role="tabpanel" aria-label="Ventas de la demo">
            <div className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
              {[
                ["Ventas del día", formatMoney(DEMO_CAJA.ventasDelDia)],
                ["Efectivo", formatMoney(DEMO_CAJA.efectivo)],
                ["Transferencias", formatMoney(DEMO_CAJA.transferencias)],
              ].map(([etiqueta, monto], indice) => (
                <div
                  key={etiqueta}
                  className={cn(
                    "border-t-2 pt-3",
                    indice === 0 ? "border-[#14251f]" : "border-[#d8cebb]",
                  )}
                >
                  <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#6c6c5f]">
                    {etiqueta}
                  </p>
                  <p className="mt-1 font-display text-[2rem] font-semibold leading-none tabular-nums text-[#14251f]">
                    {monto}
                  </p>
                </div>
              ))}
            </div>

            <div className="mb-3 mt-7 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-display text-[1.5rem] font-semibold leading-none">
                Movimientos de ejemplo
              </h3>
              <p className="text-sm text-[#5c6258]">Listado de muestra</p>
            </div>

            <div className="overflow-x-auto rounded-[16px] border border-[#d8cebb]">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">
                  Movimientos de venta de ejemplo
                </caption>
                <thead className="bg-[#f4efe4] text-[0.68rem] uppercase tracking-[0.1em] text-[#5c6258]">
                  <tr>
                    <th className="px-3 py-2.5 font-bold sm:px-4">Venta</th>
                    <th className="hidden px-3 py-2.5 font-bold sm:table-cell sm:px-4">
                      Cliente
                    </th>
                    <th className="hidden px-3 py-2.5 font-bold lg:table-cell lg:px-4">
                      Detalle
                    </th>
                    <th className="hidden px-3 py-2.5 font-bold lg:table-cell lg:px-4">
                      Medio
                    </th>
                    <th className="px-3 py-2.5 text-right font-bold sm:px-4">
                      Total
                    </th>
                    <th className="px-3 py-2.5 font-bold sm:px-4">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {DEMO_VENTAS.map((venta) => (
                    <tr key={venta.id} className="border-t border-[#e8e1d3]">
                      <td className="px-3 py-3 sm:px-4">
                        <p className="font-semibold leading-snug text-[#14251f]">
                          {venta.id}
                        </p>
                        <p className="text-sm text-[#6c6c5f]">{venta.fecha}</p>
                      </td>
                      <td className="hidden px-3 py-3 text-[#5c6258] sm:table-cell sm:px-4">
                        {venta.cliente}
                      </td>
                      <td className="hidden px-3 py-3 text-[#5c6258] lg:table-cell lg:px-4">
                        {venta.detalle}
                      </td>
                      <td className="hidden px-3 py-3 text-[#5c6258] lg:table-cell lg:px-4">
                        {venta.medio}
                      </td>
                      <td className="tabular whitespace-nowrap px-3 py-3 text-right font-semibold text-[#14251f] sm:px-4">
                        {formatMoney(venta.total)}
                      </td>
                      <td className="px-3 py-3 sm:px-4">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-[0.68rem] font-bold",
                            venta.estado === "Pagada"
                              ? "bg-[#d8f36a] text-[#14251f]"
                              : "bg-[#e5ebff] text-[#2442b8]",
                          )}
                        >
                          {venta.estado}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-sm text-[#5c6258]">
              <ShoppingBag aria-hidden="true" className="h-3.5 w-3.5" />
              Ventas de ejemplo; acá no se puede cobrar ni editar.
            </p>
          </section>
        ) : null}

        {pestana === "caja" ? (
          <section id="demo-caja" role="tabpanel" aria-label="Caja de la demo">
            <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
              <div className="rounded-[20px] bg-[#14251f] p-5 text-[#f4efe4] sm:p-7">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#bfcfc3]">
                    Cierre de caja
                  </p>
                  <span className="rounded-full bg-[#d8f36a] px-2.5 py-1 text-[0.65rem] font-bold uppercase tracking-[0.1em] text-[#14251f]">
                    Abierta
                  </span>
                </div>
                <p className="mt-2 font-display text-[2.8rem] font-semibold leading-none tracking-[-0.04em] tabular-nums">
                  {formatMoney(DEMO_CAJA.saldo)}
                </p>
                <p className="mt-1 text-sm text-[#bfcfc3]">
                  Saldo esperado · {DEMO_CAJA.cierre}
                </p>
                <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#f4efe4]/20 pt-4 text-sm">
                  <div>
                    <p className="flex items-center gap-1.5 text-[#bfcfc3]">
                      <Banknote className="h-3.5 w-3.5" /> Efectivo
                    </p>
                    <p className="mt-1 font-semibold tabular-nums">
                      {formatMoney(DEMO_CAJA.efectivo)}
                    </p>
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 text-[#bfcfc3]">
                      <CreditCard className="h-3.5 w-3.5" /> Transferencias
                    </p>
                    <p className="mt-1 font-semibold tabular-nums">
                      {formatMoney(DEMO_CAJA.transferencias)}
                    </p>
                  </div>
                </div>
              </div>

              <dl className="flex flex-col justify-center">
                <div className="flex items-baseline justify-between gap-3 border-b border-[#d8cebb] pb-3">
                  <dt className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-[#6c6c5f]">
                    Ventas del día
                  </dt>
                  <dd className="font-display text-[1.8rem] font-semibold leading-none tabular-nums text-[#14251f]">
                    {formatMoney(DEMO_CAJA.ventasDelDia)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-[#d8cebb] py-3">
                  <dt className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-[#6c6c5f]">
                    Gastos
                  </dt>
                  <dd className="font-display text-[1.8rem] font-semibold leading-none tabular-nums text-[#14251f]">
                    −{formatMoney(DEMO_CAJA.gastos)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 pt-3">
                  <dt className="flex items-center gap-1.5 text-[0.68rem] font-bold uppercase tracking-[0.14em] text-[#6c6c5f]">
                    <BarChart3 className="h-3.5 w-3.5" /> Diferencia
                  </dt>
                  <dd className="font-display text-[1.8rem] font-semibold leading-none tabular-nums text-[#14251f]">
                    {formatMoney(
                      DEMO_CAJA.saldo -
                        (DEMO_CAJA.efectivo + DEMO_CAJA.transferencias),
                    )}
                  </dd>
                </div>
              </dl>
            </div>
            <p className="mt-4 text-sm text-[#5c6258]">
              Cifras de ejemplo para mostrar el cierre; en la app real se
              calculan con las ventas y pagos del día.
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import {
  ArrowRight,
  Banknote,
  BarChart3,
  CreditCard,
  PackageCheck,
  ShoppingBag,
  Wallet,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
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
    <div className="border-y border-line bg-paper">
      <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-ink-2">
            {nombreDemo} · demo
          </p>
          <p className="mt-1 text-sm text-ink-2">
            Fotos y datos de ejemplo. No se guardan cambios ni se escribe en la
            base real.
          </p>
        </div>
        <a
          href={registroHref}
          className={cn(buttonVariants({ variant: "primary", size: "sm" }), "gap-2")}
        >
          Crear mi cuenta gratis
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </a>
      </div>

      <div
        className="no-scrollbar flex gap-5 overflow-x-auto border-b border-line"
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
              "focus-ring -mb-px inline-flex min-h-[44px] shrink-0 items-center gap-2 border-b-2 px-0.5 text-sm font-medium transition",
              pestana === id
                ? "border-ink text-ink"
                : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            <Icono aria-hidden="true" className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      <div className="py-5">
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
            <div className="mb-5 grid grid-cols-3 divide-x divide-line border-y border-line">
              <div className="px-3 py-2">
                <p className="text-sm font-semibold uppercase tracking-wide text-ink-2">
                  Ventas de hoy
                </p>
                <p className="tabular mt-1 font-display text-h2 text-ink">
                  {formatMoney(DEMO_CAJA.ventasDelDia)}
                </p>
              </div>
              <div className="px-3 py-2">
                <p className="text-sm font-semibold uppercase tracking-wide text-ink-2">
                  Operaciones
                </p>
                <p className="tabular mt-1 font-display text-h2 text-ink">
                  {DEMO_VENTAS.length}
                </p>
              </div>
              <div className="px-3 py-2">
                <p className="text-sm font-semibold uppercase tracking-wide text-ink-2">
                  Ticket promedio
                </p>
                <p className="tabular mt-1 font-display text-h2 text-ink">
                  {formatMoney(Math.round(DEMO_CAJA.ventasDelDia / 2))}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border-y border-line">
              <table className="w-full text-left text-sm">
                <thead className="text-sm uppercase tracking-wide text-ink-2">
                  <tr>
                    <th className="px-2 py-2.5 font-semibold sm:px-3">Venta</th>
                    <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">
                      Cliente
                    </th>
                    <th className="hidden px-3 py-2.5 font-semibold lg:table-cell">
                      Detalle
                    </th>
                    <th className="hidden px-3 py-2.5 font-semibold lg:table-cell">
                      Medio
                    </th>
                    <th className="px-2 py-2.5 text-right font-semibold sm:px-3">
                      Total
                    </th>
                    <th className="px-2 py-2.5 font-semibold sm:px-3">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {DEMO_VENTAS.map((venta) => (
                    <tr key={venta.id} className="border-t border-line">
                      <td className="px-2 py-3 sm:px-3">
                        <p className="font-medium text-ink">{venta.id}</p>
                        <p className="text-sm text-ink-2">{venta.fecha}</p>
                      </td>
                      <td className="hidden px-3 py-3 text-ink-2 sm:table-cell">
                        {venta.cliente}
                      </td>
                      <td className="hidden px-3 py-3 text-ink-2 lg:table-cell">
                        {venta.detalle}
                      </td>
                      <td className="hidden px-3 py-3 text-ink-2 lg:table-cell">
                        {venta.medio}
                      </td>
                      <td className="tabular whitespace-nowrap px-2 py-3 text-right font-medium text-ink sm:px-3">
                        {formatMoney(venta.total)}
                      </td>
                      <td className="px-2 py-3 sm:px-3">
                        <Badge tone={venta.estado === "Pagada" ? "accent" : "amber"}>
                          {venta.estado}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>            <p className="mt-3 flex items-center gap-1.5 text-sm text-ink-2">
              <ShoppingBag aria-hidden="true" className="h-3.5 w-3.5" />
              Ventas de ejemplo; acá no se puede cobrar ni editar.
            </p>
          </section>
        ) : null}

        {pestana === "caja" ? (
          <section id="demo-caja" role="tabpanel" aria-label="Caja de la demo">
            <div className="grid gap-5 md:grid-cols-[1.1fr_0.9fr]">
              <div className="bg-ink p-5 text-paper">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold uppercase tracking-[0.12em] text-paper/70">
                    Cierre de caja
                  </p>
                  <Badge tone="accent">Abierta</Badge>
                </div>
                <p className="tabular mt-2 font-display text-title">
                  {formatMoney(DEMO_CAJA.saldo)}
                </p>
                <p className="mt-1 text-sm text-paper/75">
                  Saldo esperado · {DEMO_CAJA.cierre}
                </p>
                <div className="mt-5 grid grid-cols-2 gap-4 border-t border-paper/25 pt-4 text-sm">
                  <div>
                    <p className="flex items-center gap-1.5 text-sm text-paper/75">
                      <Banknote className="h-3.5 w-3.5" /> Efectivo
                    </p>
                    <p className="tabular mt-1 font-medium">
                      {formatMoney(DEMO_CAJA.efectivo)}
                    </p>
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 text-sm text-paper/75">
                      <CreditCard className="h-3.5 w-3.5" /> Transferencias
                    </p>
                    <p className="tabular mt-1 font-medium">
                      {formatMoney(DEMO_CAJA.transferencias)}
                    </p>
                  </div>
                </div>
              </div>

              <dl className="border-y border-line">
                <div className="flex items-baseline justify-between gap-3 border-b border-line py-3">
                  <dt className="text-sm font-semibold uppercase tracking-wide text-ink-2">
                    Ventas del día
                  </dt>
                  <dd className="tabular font-display text-title text-ink">
                    {formatMoney(DEMO_CAJA.ventasDelDia)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-line py-3">
                  <dt className="text-sm font-semibold uppercase tracking-wide text-ink-2">
                    Gastos
                  </dt>
                  <dd className="tabular font-display text-title text-ink">
                    −{formatMoney(DEMO_CAJA.gastos)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 py-3">
                  <dt className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide text-ink-2">
                    <BarChart3 className="h-3.5 w-3.5" /> Diferencia
                  </dt>
                  <dd className="tabular font-display text-title text-ink">
                    {formatMoney(
                      DEMO_CAJA.saldo -
                        (DEMO_CAJA.efectivo + DEMO_CAJA.transferencias),
                    )}
                  </dd>
                </div>
              </dl>
            </div>            <p className="mt-4 text-sm text-ink-2">
              Cifras de ejemplo para mostrar el cierre; en la app real se
              calculan con las ventas y pagos del día.
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}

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
  /** Destino para "Empezar gratis"; permite conservar el origen de la visita. */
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
    <div
      data-neu="on"
      className="neu-raised rounded-xl border border-line bg-paper/80"
    >
      <div className="flex flex-col gap-4 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-ink-3">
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
          Empezar gratis
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </a>
      </div>

      <div
        className="flex gap-1 overflow-x-auto border-b border-line px-3 py-2 sm:px-4"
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
              "focus-ring neu-flat inline-flex min-h-[40px] items-center gap-2 rounded-full px-3 text-sm transition",
              pestana === id
                ? "bg-ink text-paper"
                : "text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            <Icono aria-hidden="true" className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      <div className="p-4 sm:p-6">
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
            <div className="mb-5 grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-line bg-surface p-3">
                <p className="text-[11px] uppercase tracking-wide text-ink-3">Ventas de hoy</p>
                <p className="mt-1 font-display text-xl text-ink">{formatMoney(DEMO_CAJA.ventasDelDia)}</p>
              </div>
              <div className="rounded-lg border border-line bg-surface p-3">
                <p className="text-[11px] uppercase tracking-wide text-ink-3">Operaciones</p>
                <p className="mt-1 font-display text-xl text-ink">{DEMO_VENTAS.length}</p>
              </div>
              <div className="rounded-lg border border-line bg-surface p-3">
                <p className="text-[11px] uppercase tracking-wide text-ink-3">Ticket promedio</p>
                <p className="mt-1 font-display text-xl text-ink">
                  {formatMoney(Math.round(DEMO_CAJA.ventasDelDia / 2))}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="bg-surface-2 text-xs uppercase tracking-wide text-ink-3">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Venta</th>
                    <th className="px-3 py-2.5 font-medium">Cliente</th>
                    <th className="px-3 py-2.5 font-medium">Detalle</th>
                    <th className="px-3 py-2.5 font-medium">Medio</th>
                    <th className="px-3 py-2.5 text-right font-medium">Total</th>
                    <th className="px-3 py-2.5 font-medium">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {DEMO_VENTAS.map((venta) => (
                    <tr key={venta.id} className="border-t border-line/70">
                      <td className="px-3 py-3">
                        <p className="font-medium text-ink">{venta.id}</p>
                        <p className="text-[11px] text-ink-3">{venta.fecha}</p>
                      </td>
                      <td className="px-3 py-3 text-ink-2">{venta.cliente}</td>
                      <td className="px-3 py-3 text-ink-2">{venta.detalle}</td>
                      <td className="px-3 py-3 text-ink-2">{venta.medio}</td>
                      <td className="px-3 py-3 text-right font-medium text-ink">
                        {formatMoney(venta.total)}
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={venta.estado === "Pagada" ? "accent" : "amber"}>
                          {venta.estado}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-3">
              <ShoppingBag aria-hidden="true" className="h-3.5 w-3.5" />
              Ventas de ejemplo; acá no se puede cobrar ni editar.
            </p>
          </section>
        ) : null}

        {pestana === "caja" ? (
          <section id="demo-caja" role="tabpanel" aria-label="Caja de la demo">
            <div className="grid gap-4 md:grid-cols-[1.1fr_0.9fr]">
              <div className="rounded-xl bg-ink p-5 text-paper">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs uppercase tracking-[0.16em] text-paper/60">
                    Cierre de caja
                  </p>
                  <Badge tone="accent">Abierta</Badge>
                </div>
                <p className="mt-2 font-display text-4xl">{formatMoney(DEMO_CAJA.saldo)}</p>
                <p className="mt-1 text-sm text-paper/70">
                  Saldo esperado · {DEMO_CAJA.cierre}
                </p>
                <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg bg-paper/10 p-3">
                    <p className="flex items-center gap-1.5 text-xs text-paper/60">
                      <Banknote className="h-3.5 w-3.5" /> Efectivo
                    </p>
                    <p className="mt-1 font-medium">{formatMoney(DEMO_CAJA.efectivo)}</p>
                  </div>
                  <div className="rounded-lg bg-paper/10 p-3">
                    <p className="flex items-center gap-1.5 text-xs text-paper/60">
                      <CreditCard className="h-3.5 w-3.5" /> Transferencias
                    </p>
                    <p className="mt-1 font-medium">
                      {formatMoney(DEMO_CAJA.transferencias)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="rounded-lg border border-line bg-surface p-4">
                  <p className="text-xs uppercase tracking-wide text-ink-3">
                    Ventas del día
                  </p>
                  <p className="mt-1 font-display text-2xl text-ink">
                    {formatMoney(DEMO_CAJA.ventasDelDia)}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-surface p-4">
                  <p className="text-xs uppercase tracking-wide text-ink-3">Gastos</p>
                  <p className="mt-1 font-display text-2xl text-ink">
                    −{formatMoney(DEMO_CAJA.gastos)}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-surface p-4">
                  <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-ink-3">
                    <BarChart3 className="h-3.5 w-3.5" /> Diferencia
                  </p>
                  <p className="mt-1 font-display text-2xl text-ink">
                    {formatMoney(
                      DEMO_CAJA.saldo -
                        (DEMO_CAJA.efectivo + DEMO_CAJA.transferencias),
                    )}
                  </p>
                </div>
              </div>
            </div>
            <p className="mt-4 text-xs text-ink-3">
              Cifras de ejemplo para mostrar el cierre; en la app real se
              calculan con las ventas y pagos del día.
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";

import type { OrigenGadu } from "@/lib/turnosContexto";
import { cn } from "@/lib/utils";

type RubroId = "catalogo" | "whatsapp" | "servicios";

const RUBROS: ReadonlyArray<{
  id: RubroId;
  etiqueta: string;
  titulo: string;
  texto: string;
  puntos: readonly string[];
}> = [
  {
    id: "catalogo",
    etiqueta: "Catálogo y cuotas",
    titulo: "Catálogo con precios, cuotas y stock.",
    texto:
      "Publicá tu catálogo con ofertas y planes de cuotas. Tu cliente elige, consulta y vos cobrás desde la app.",
    puntos: [
      "Catálogo público con link y QR",
      "Cuotas, cobros y recibos",
      "Stock y devoluciones con historial",
    ],
  },
  {
    id: "whatsapp",
    etiqueta: "WhatsApp y reventa",
    titulo: "WhatsApp que ordena la venta.",
    texto:
      "Seguís atendiendo por WhatsApp. Cada persona comparte su link y la venta queda a nombre de quien la trajo.",
    puntos: [
      "Link de venta con tu referencia",
      "Atribución por integrante del equipo",
      "Comisiones y seguimiento de cuotas",
    ],
  },
  {
    id: "servicios",
    etiqueta: "Servicios / GADU Turnos",
    titulo: "Agenda y ventas, cada una en su lugar.",
    texto:
      "Gestioná catálogo, ventas y caja en GADU Control. Tomá reservas y turnos en GADU Turnos, con accesos separados.",
    puntos: [
      "Cada herramienta conserva sus datos",
      "Turnos y agenda en GADU Turnos",
      "Conexión directa desde la landing",
    ],
  },
];

/**
 * Selector discreto de rubro: cambia sólo el bloque de casos de uso.
 *
 * No duplica la landing ni modifica la URL. Si la página llegó con
 * `?origen=turnos`, arranca en el caso de servicios para no forzar un corte
 * en la conversación que viene de GADU Turnos.
 */
export function SelectorRubro({
  origen = null,
}: {
  origen?: OrigenGadu | null;
}) {
  const [rubro, setRubro] = useState<RubroId>(
    origen === "turnos" ? "servicios" : "catalogo",
  );

  useEffect(() => {
    setRubro(origen === "turnos" ? "servicios" : "catalogo");
  }, [origen]);

  const activo = RUBROS.find((item) => item.id === rubro) ?? RUBROS[0];

  return (
    <section
      aria-labelledby="rubros-titulo"
      className="mt-10 border-t border-line pt-7 sm:mt-14 lg:mt-20"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Casos de uso</p>
          <h2
            id="rubros-titulo"
            className="mt-1 max-w-2xl font-display text-title text-ink sm:text-[2.1rem]"
          >
            Un sistema, distintos negocios.
          </h2>
        </div>
        <p className="max-w-sm text-sm text-ink-2">
          Elegí cómo vendés y mirá qué resuelve GADU Control para tu día.
        </p>
      </div>

      <div
        role="group"
        aria-label="Elegir tipo de negocio"
        className="no-scrollbar mt-5 flex gap-2 overflow-x-auto pb-1"
      >
        {RUBROS.map((item) => {
          const activoBoton = item.id === rubro;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={activoBoton}
              aria-controls="rubro-panel"
              onClick={() => setRubro(item.id)}
              className={cn(
                "focus-ring min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-medium transition",
                activoBoton
                  ? "border-ink bg-ink text-paper"
                  : "border-line bg-transparent text-ink-2 hover:border-ink/40 hover:text-ink",
              )}
            >
              {item.etiqueta}
            </button>
          );
        })}
      </div>

      <div
        id="rubro-panel"
        role="region"
        aria-live="polite"
        className="mt-6 grid gap-5 border-y border-line py-6 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] sm:gap-8"
      >
        <div>
          <h3 className="font-display text-h2 text-ink">{activo.titulo}</h3>
          <p className="mt-2 max-w-prose text-sm text-ink-2">{activo.texto}</p>
        </div>
        <ul className="grid gap-2" aria-label={`Qué resuelve para ${activo.etiqueta}`}>
          {activo.puntos.map((punto) => (
            <li key={punto} className="flex items-start gap-2 text-sm text-ink-2">
              <Check
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                strokeWidth={2}
              />
              {punto}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

"use client";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatearArs } from "@/lib/suscripcion";
import type { BloquePro, TramoPro } from "@/lib/resumenPro";

/**
 * Los 4 bloques de cupos Pro: 1–20, 21–40, 41–60 y 61+.
 * Los datos vienen de `admin_suscripciones_resumen()`; si hay tramos con USD
 * configurado, se muestra también la referencia en USD.
 */
export function BloquesPro({
  bloques,
  tramos = [],
}: {
  bloques: BloquePro[];
  tramos?: TramoPro[];
}) {
  if (bloques.length === 0) return null;
  const porTramo = new Map(tramos.map((tramo) => [tramo.tramo, tramo]));

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {bloques.map((bloque) => {
        const rango = bloque.hastaCupo
          ? `${bloque.desdeCupo}–${bloque.hastaCupo}`
          : `${bloque.desdeCupo}+`;
        const tramo = porTramo.get(bloque.tramo);

        return (
          <Card key={bloque.tramo}>
            <div className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3">
                    Bloque {rango}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-2">{bloque.etiqueta}</p>
                </div>
                <Badge tone="neutral">{formatearArs(bloque.precioArs)}/mes</Badge>
              </div>
              {tramo?.precioUsd ? (
                <p className="text-xs text-ink-3">
                  USD {tramo.precioUsd.toLocaleString("es-AR")}/mes
                  {tramo.arsPorUsd
                    ? ` · tasa ${tramo.arsPorUsd.toLocaleString("es-AR")}`
                    : ""}
                </p>
              ) : (
                <p className="text-xs text-amber">USD sin configurar</p>
              )}

              <p className="amount text-2xl text-ink">
                {bloque.cuposAsignados}
                <span className="ml-1 text-xs font-normal text-ink-3">
                  / {bloque.hastaCupo ?? "∞"}
                </span>
              </p>
              <p className="text-xs text-ink-3">
                {bloque.cuposActivos} activos ·{" "}
                {formatearArs(bloque.mrrArs)} MRR Pro de cupos
              </p>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

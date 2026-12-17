"use client";

import { useEffect, useMemo, useState } from "react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { useVentas } from "@/hooks/useData";
import { listarEquipo } from "@/lib/negocioNube";
import { formatDateShort, formatMoney } from "@/lib/format";
import {
  agruparDevoluciones,
  esDevolucionTotal,
  totalNetoVenta,
} from "@/lib/devoluciones";
import type { MiembroEquipo } from "@/lib/negocioNube";

/**
 * Informe interno de devoluciones (Fase 90).
 *
 * Lee `ventas.devolucion_items` y `devuelto_total` que ya viajan con la venta:
 * no hace consultas extra a Supabase. Sólo cruza el equipo para mostrar el
 * nombre de quien registró la devolución.
 */

function nombreAutor(
  id: string | null | undefined,
  equipo: MiembroEquipo[],
  miId: string | null,
): string {
  if (!id) return "Sistema";
  if (id === miId) return "Vos";
  const miembro = equipo.find((fila) => fila.usuarioId === id);
  return miembro?.nombre?.trim() || miembro?.email || "Miembro del equipo";
}

export function DevolucionesReporte() {
  const { ventas, isLoading } = useVentas();
  const { acceso } = useAcceso();
  const [equipo, setEquipo] = useState<MiembroEquipo[]>([]);

  useEffect(() => {
    let activo = true;
    void listarEquipo()
      .then((resultado) => {
        if (activo && resultado.ok) setEquipo(resultado.miembros);
      })
      .catch(() => undefined);
    return () => {
      activo = false;
    };
  }, []);

  const filas = useMemo(() => {
    return ventas
      .filter(
        (venta) =>
          (venta.devolucion_items?.length ?? 0) > 0 ||
          esDevolucionTotal(venta) ||
          Number(venta.devuelto_total ?? 0) > 0,
      )
      .flatMap((venta) => {
        const grupos = agruparDevoluciones(venta);
        if (grupos.length === 0) {
          return [
            {
              clave: venta.id,
              fecha: venta.devuelta_en ?? venta.fecha,
              motivo: "Devolución total",
              autor: venta.devuelta_por ?? null,
              cantidad: venta.items?.reduce(
                (total, item) => total + item.cantidad,
                0,
              ) ?? 0,
              subtotal: Number(venta.devuelto_total ?? venta.total ?? 0),
              venta,
              items: venta.items ?? [],
            },
          ];
        }
        return grupos.map((grupo) => ({
          clave: `${venta.id}:${grupo.clave}`,
          fecha: grupo.fecha,
          motivo: grupo.motivo,
          autor: grupo.autor,
          cantidad: grupo.cantidad,
          subtotal: grupo.subtotal,
          venta,
          items: venta.items ?? [],
        }));
      })
      .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  }, [ventas]);

  const total = filas.reduce((suma, fila) => suma + fila.subtotal, 0);

  if (isLoading) {
    return <p className="text-sm text-ink-2">Leyendo devoluciones…</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-h3 text-ink">Devoluciones</h2>
          <p className="mt-1 text-sm text-ink-2">
            Quién devolvió, cuándo, por qué y qué volvió al stock. Los pagos y
            cuotas quedan como historial.
          </p>
        </div>
        <Badge tone="amber">
          {filas.length} {filas.length === 1 ? "devolución" : "devoluciones"} ·{" "}
          {formatMoney(total)}
        </Badge>
      </div>

      {filas.length === 0 ? (
        <EmptyState
          title="Todavía no hay devoluciones"
          description="Cuando devuelvas total o parcialmente una venta, va a quedar registrada acá con su motivo y autor."
        />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {filas.map((fila) => (
              <li key={fila.clave} className="space-y-1 px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold text-ink">
                    {fila.venta.cliente?.nombre ?? "Cliente"}
                    <span className="ml-2 text-sm font-normal text-ink-3">
                      venta del {formatDateShort(fila.venta.fecha)}
                    </span>
                  </p>
                  <span className="tabular font-semibold text-ink">
                    {formatMoney(fila.subtotal)}
                  </span>
                </div>
                <p className="text-sm text-ink-2">
                  {fila.motivo} · {fila.cantidad}{" "}
                  {fila.cantidad === 1 ? "unidad" : "unidades"} ·{" "}
                  {nombreAutor(
                    fila.autor,
                    equipo,
                    acceso?.userId ?? null,
                  )}
                </p>
                <p className="text-xs text-ink-3">
                  {esDevolucionTotal(fila.venta)
                    ? `Devuelta completa · queda ${formatMoney(
                        totalNetoVenta(fila.venta),
                      )} neto`
                    : `Devolución parcial · acumulado ${formatMoney(
                        Number(fila.venta.devuelto_total ?? 0),
                      )}`}
                  {fila.fecha ? ` · ${formatDateShort(fila.fecha)}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <p className="text-xs text-ink-3">
        El reintegro no se registra solo: desde la devolución podés cargarlo
        como egreso (categoría «reintegros») para que impacte en caja y balance.
      </p>
    </div>
  );
}

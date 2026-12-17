"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Package, Filter } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { actualizarVisibilidadProducto } from "@/hooks/useData";
import { formatMoney } from "@/lib/format";
import {
  problemasProducto,
  resumenPublicacionProducto,
} from "@/lib/producto";
import {
  listarCombosNube,
  textoMotivoNoPublicado,
  type ComboAdmin,
} from "@/lib/combosNube";
import type { Producto } from "@/types/models";

/**
 * Bandeja "Revisar catálogo" (Bloque 1 / 3.3).
 *
 * Reúne productos con datos faltantes (sin precio/categoría/stock/imagen u
 * ocultos) y combos que no se están publicando, con atajo de 1 clic para
 * corregir cada cosa.
 */
export function RevisarCatalogo({
  open,
  onClose,
  productos,
  negocioId,
  onEditar,
}: {
  open: boolean;
  onClose: () => void;
  productos: Producto[];
  negocioId?: string | null;
  onEditar: (producto: Producto) => void;
}) {
  const [combosNoVisibles, setCombosNoVisibles] = useState<ComboAdmin[]>([]);
  const [cargandoCombos, setCargandoCombos] = useState(false);
  const [soloSinCuotas, setSoloSinCuotas] = useState(false);
  const { toast } = useToast();
  const [mostrandoId, setMostrandoId] = useState<string | null>(null);

  // D8: atajo "Mostrar ahora" para productos ocultos (no pausados ni papelera).
  const mostrarProducto = async (producto: Producto) => {
    if (mostrandoId) return;
    setMostrandoId(producto.id);
    try {
      await actualizarVisibilidadProducto(producto.id, false, null);
      toast({
        title: "Producto visible",
        description: `${producto.nombre} vuelve al catálogo público.`,
        tone: "success",
      });
    } catch (fallo) {
      toast({
        title: "No pudimos mostrar el producto",
        description:
          fallo instanceof Error
            ? fallo.message
            : "Probá de nuevo en unos segundos.",
        tone: "error",
      });
    } finally {
      setMostrandoId(null);
    }
  };

  useEffect(() => {
    if (!open) return;
    let activo = true;
    setCargandoCombos(true);
    void listarCombosNube(negocioId)
      .then((resultado) => {
        if (!activo) return;
        setCombosNoVisibles(
          resultado.ok
            ? resultado.combos.filter(
                (combo) => combo.estado !== null && !combo.estado.publicado,
              )
            : [],
        );
      })
      .catch(() => undefined)
      .finally(() => {
        if (activo) setCargandoCombos(false);
      });
    return () => {
      activo = false;
    };
  }, [open, negocioId]);

  const conProblemas = useMemo(
    () =>
      productos
        .map((producto) => {
          // Un producto es "solo de contado" si no tiene cantidad_cuotas ni precio_cuotas
          const soloContado =
            (producto.cantidad_cuotas == null || producto.cantidad_cuotas <= 0) &&
            (producto.precio_cuotas == null || producto.precio_cuotas <= 0);
          return {
            producto,
            problemas: problemasProducto(producto, soloContado),
            soloContado,
            publicacion: resumenPublicacionProducto(producto),
          };
        })
        .filter((fila) => {
          if (soloSinCuotas) {
            // En modo filtro: solo los que NO son solo de contado y tienen problema de cuotas
            return !fila.soloContado && fila.problemas.some((p) => p.clave === "sin_cuotas");
          }
          return fila.problemas.length > 0;
        }),
    [productos, soloSinCuotas],
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Revisar catálogo"
      description="Productos que necesitan un ajuste para publicarse mejor."
    >
      <div className="space-y-5">
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">
              Productos con datos faltantes
            </h2>
            <span className="text-xs font-semibold text-ink-3">
              {conProblemas.length}
            </span>
            <label className="flex items-center gap-1.5 text-sm text-ink-2 cursor-pointer">
              <input
                type="checkbox"
                checked={soloSinCuotas}
                onChange={(e) => setSoloSinCuotas(e.target.checked)}
                className="h-4 w-4 accent-ink"
              />
              <span className="inline-flex items-center gap-1">
                <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                Solo sin cuotas (sin marcar "solo contado")
              </span>
            </label>
          </div>

          {conProblemas.length === 0 ? (
            <p className="rounded-md border border-line bg-surface-2/50 px-3 py-3 text-sm text-ink-2">
              {soloSinCuotas
                ? "No hay productos sin plan de cuotas que necesiten revisión."
                : "Todo en orden: no hay productos con datos faltantes."}
            </p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto">
              {conProblemas.map(
                ({ producto, problemas, soloContado, publicacion }) => (
                  <li
                    key={producto.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-2.5 py-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">
                        {producto.nombre}
                        {soloContado ? (
                          <span className="ml-2 inline-flex items-center gap-1 rounded-full border border-emerald/50 bg-emerald-soft px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Solo contado
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-medium text-amber">
                        {problemas.map((problema) => (
                          <span key={problema.clave}>· {problema.etiqueta}</span>
                        ))}
                        <span className="text-ink-3 tabular">
                          · {formatMoney(producto.precio_venta)}
                        </span>
                      </span>
                      {publicacion.nota ? (
                        <span className="mt-0.5 block text-[11px] text-ink-3">
                          {publicacion.nota}
                        </span>
                      ) : null}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {publicacion.accionRapida === "mostrar" ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => void mostrarProducto(producto)}
                          loading={mostrandoId === producto.id}
                          disabled={mostrandoId !== null}
                        >
                          Mostrar ahora
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onEditar(producto)}
                      >
                        Editar
                      </Button>
                    </div>
                  </li>
                ),
              )}
            </ul>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">
              Combos que no se publican
            </h2>
            <span className="text-xs font-semibold text-ink-3">
              {cargandoCombos ? "…" : combosNoVisibles.length}
            </span>
          </div>

          {cargandoCombos ? (
            <p className="text-sm text-ink-3">Revisando combos…</p>
          ) : combosNoVisibles.length === 0 ? (
            <p className="rounded-md border border-line bg-surface-2/50 px-3 py-3 text-sm text-ink-2">
              Todos los combos activos se están publicando.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {combosNoVisibles.map((combo) => (
                <li
                  key={combo.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber/40 bg-amber-soft/40 px-2.5 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">
                      {combo.nombre}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-danger">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      {textoMotivoNoPublicado(combo.estado?.motivo)}
                    </span>
                  </span>
                  <Link
                    href={`/combos?editar=${encodeURIComponent(combo.id)}`}
                    className="focus-ring inline-flex h-9 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-sm font-semibold text-ink hover:border-line-strong"
                  >
                    <Package className="h-4 w-4" aria-hidden="true" />
                    Corregir
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Sheet>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { db } from "@/db/dexie";
import { actualizarVisibilidadProducto } from "@/hooks/useData";
import { formatMoney } from "@/lib/format";
import {
  itemsDevolvibles,
  validarDevolucion,
  type ItemDevolucionPedido,
} from "@/lib/devoluciones";
import { aplicarDevolucionLocal } from "@/lib/devolucionesLocal";
import { registrarDevolucion } from "@/lib/devolucionesNube";
import {
  resumenPublicacionProducto,
  type ResumenPublicacionProducto,
} from "@/lib/producto";
import type { Producto, Venta, VentaItem } from "@/types/models";

export interface DevolverVentaSheetProps {
  open: boolean;
  onClose: () => void;
  venta: Venta | null;
  items: readonly VentaItem[];
  onDone?: () => void;
}

interface ProductoDevolucion {
  id: string;
  nombre: string;
  publicacion: ResumenPublicacionProducto;
}

function claveNueva(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `dev-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}

/**
 * Devolución parcial/total de una venta (Fase 90).
 *
 * No borra nada: registra items devueltos, devuelve stock y deja motivo/autor
 * en la venta. Los pagos y cuotas quedan como historial.
 */
export function DevolverVentaSheet({
  open,
  onClose,
  venta,
  items,
  onDone,
}: DevolverVentaSheetProps) {
  const { toast } = useToast();
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [clave, setClave] = useState(claveNueva);
  // D8: paso posterior a la devolución con los productos que quedaron ocultos.
  const [resultadoDevolucion, setResultadoDevolucion] = useState<{
    total: boolean;
    monto: number;
    productos: ProductoDevolucion[];
  } | null>(null);
  const [mostrandoId, setMostrandoId] = useState<string | null>(null);

  const devolvibles = useMemo(
    () => itemsDevolvibles(venta, items),
    [venta, items],
  );

  useEffect(() => {
    if (!open) return;
    setCantidades({});
    setMotivo("");
    setError("");
    setClave(claveNueva());
    setResultadoDevolucion(null);
    setMostrandoId(null);
  }, [open, venta?.id]);

  const pedidos: ItemDevolucionPedido[] = devolvibles
    .map((item) => ({
      ventaItemId: item.ventaItemId,
      cantidad: Math.trunc(Number(cantidades[item.ventaItemId] ?? 0)) || 0,
    }))
    .filter((item) => item.cantidad > 0);

  const anticipo = pedidos.reduce((total, pedido) => {
    const item = devolvibles.find(
      (fila) => fila.ventaItemId === pedido.ventaItemId,
    );
    return total + (item?.precioUnitario ?? 0) * pedido.cantidad;
  }, 0);

  /** D8: "Mostrar ahora" sólo cambia la visibilidad F56; no toca stock ni precio. */
  const mostrarProducto = async (fila: ProductoDevolucion) => {
    if (mostrandoId) return;
    setMostrandoId(fila.id);
    try {
      const actualizado = await actualizarVisibilidadProducto(
        fila.id,
        false,
        null,
      );
      setResultadoDevolucion((actual) =>
        actual
          ? {
              ...actual,
              productos: actual.productos.map((producto) =>
                producto.id === fila.id
                  ? {
                      ...producto,
                      publicacion: resumenPublicacionProducto(actualizado),
                    }
                  : producto,
              ),
            }
          : actual,
      );
      toast({
        title: "Producto visible",
        description: `${fila.nombre} vuelve al catálogo público.`,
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

  const enviar = async () => {
    if (!venta) return;
    setError("");

    const validado = validarDevolucion({
      venta,
      ventaItems: items,
      items: pedidos,
      motivo,
    });
    if (!validado.ok) {
      setError(validado.error);
      return;
    }

    setGuardando(true);
    const resultado = await registrarDevolucion({
      ventaId: venta.id,
      items: validado.items,
      motivo: validado.motivo,
      clave,
    });
    setGuardando(false);

    if (!resultado.ok) {
      setError(resultado.error ?? "No pudimos registrar la devolución.");
      toast({
        title: "No pudimos devolver la venta",
        description: resultado.error,
        tone: "error",
      });
      return;
    }

    await aplicarDevolucionLocal(venta, resultado);

    // D8: si algún producto devuelto quedó oculto (F56), ofrecemos "Mostrar
    // ahora" en este mismo paso. Pausados por plan y papelera no se tocan.
    const idsProducto = new Set<string>();
    for (const pedido of validado.items) {
      const item = items.find((fila) => fila.id === pedido.ventaItemId);
      if (item?.producto_id) idsProducto.add(item.producto_id);
    }
    let productosConAviso: ProductoDevolucion[] = [];
    try {
      const filas =
        idsProducto.size > 0
          ? await db.productos.bulkGet([...idsProducto])
          : [];
      productosConAviso = filas
        .filter((fila): fila is Producto => Boolean(fila))
        .map((fila) => ({
          id: fila.id,
          nombre: fila.nombre,
          publicacion: resumenPublicacionProducto(fila),
        }))
        .filter((fila) => fila.publicacion.estado !== "publicado");
    } catch {
      productosConAviso = [];
    }

    toast({
      title:
        resultado.devolucionTotal === true
          ? "Venta devuelta completa"
          : "Devolución parcial registrada",
      description: `${formatMoney(anticipo)} devueltos al stock.`,
      tone: "success",
    });
    onDone?.();

    if (productosConAviso.length > 0) {
      setResultadoDevolucion({
        total: resultado.devolucionTotal === true,
        monto: anticipo,
        productos: productosConAviso,
      });
    } else {
      onClose();
    }
  };

  const sinDisponibles = devolvibles.every(
    (item) => item.cantidadDisponible <= 0,
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={resultadoDevolucion ? "Devolución registrada" : "Devolver venta"}
      description={
        resultadoDevolucion
          ? `${formatMoney(resultadoDevolucion.monto)} devueltos al stock.`
          : "Los items vuelven al stock. La venta, sus cuotas y sus pagos quedan registrados para auditoría."
      }
      footer={
        resultadoDevolucion ? (
          <div className="flex justify-end">
            <Button onClick={onClose}>Listo</Button>
          </div>
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={guardando}>
              Cancelar
            </Button>
            <Button
              onClick={() => void enviar()}
              loading={guardando}
              disabled={guardando || sinDisponibles || pedidos.length === 0}
            >
              Registrar devolución
            </Button>
          </div>
        )
      }
    >
      {resultadoDevolucion ? (
        <div className="space-y-4">
          <div className="rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2 text-sm text-ink-2">
            <p className="font-semibold text-ink">
              {resultadoDevolucion.total
                ? "Venta devuelta completa"
                : "Devolución parcial registrada"}
            </p>
            <p className="mt-1">
              {formatMoney(resultadoDevolucion.monto)} devueltos al stock y
              registrados en la venta.
            </p>
          </div>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-ink">
              Productos devueltos: estado en el catálogo
            </h2>
            <p className="text-sm text-ink-2">
              El stock volvió. Si un producto está oculto, podés mostrarlo ahora
              mismo; los pausados por el plan y los de la papelera se resuelven
              desde su flujo específico.
            </p>
            <ul className="space-y-1.5">
              {resultadoDevolucion.productos.map((fila) => (
                <li
                  key={fila.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-2.5 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">
                      {fila.nombre}
                    </span>
                    <span className="block text-[11px] font-medium text-amber">
                      {fila.publicacion.etiqueta}
                    </span>
                    {fila.publicacion.nota ? (
                      <span className="mt-0.5 block text-xs text-ink-3">
                        {fila.publicacion.nota}
                      </span>
                    ) : null}
                  </span>
                  {fila.publicacion.accionRapida === "mostrar" ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void mostrarProducto(fila)}
                      loading={mostrandoId === fila.id}
                      disabled={mostrandoId !== null}
                    >
                      Mostrar ahora
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
      <div className="space-y-4">
        <div className="rounded-md border border-amber/40 bg-amber-soft/40 px-3 py-2 text-sm text-ink-2">
          Devolución <strong>parcial</strong> o total. No borra pagos, cuotas ni
          el historial: si ya cobraste, el reintegro de dinero se resuelve aparte
          (caja/balance no se modifican desde acá).
        </div>

        <div className="space-y-2">
          {devolvibles.map((item) => (
            <div
              key={item.ventaItemId}
              className="grid gap-2 rounded-md border border-line p-3 sm:grid-cols-[1fr_auto] sm:items-end"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{item.nombre}</p>
                <p className="text-xs text-ink-3">
                  Vendidas: {item.cantidadVendida} · ya devueltas:{" "}
                  {item.cantidadDevuelta} · disponibles:{" "}
                  {item.cantidadDisponible} ·{" "}
                  {formatMoney(item.precioUnitario)} c/u
                </p>
              </div>
              <label className="block w-full sm:w-28">
                <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-2">
                  Devolver
                </span>
                <Input
                  type="number"
                  min="0"
                  max={item.cantidadDisponible}
                  step="1"
                  inputMode="numeric"
                  value={cantidades[item.ventaItemId] ?? ""}
                  onChange={(evento) =>
                    setCantidades((actual) => ({
                      ...actual,
                      [item.ventaItemId]: evento.target.value,
                    }))
                  }
                  disabled={item.cantidadDisponible <= 0 || guardando}
                  placeholder="0"
                  className="mt-1 h-10 font-mono"
                />
              </label>
            </div>
          ))}
        </div>

        <label className="block">
          <span className="text-sm font-medium text-ink-2">
            Motivo de la devolución
          </span>
          <Textarea
            rows={3}
            value={motivo}
            onChange={(evento) => setMotivo(evento.target.value)}
            maxLength={200}
            placeholder="Ej. la clienta devolvió el producto sin usar"
            className="mt-1"
            disabled={guardando}
          />
          <span className="mt-1 block text-xs text-ink-3">
            {motivo.trim().length}/200 · obligatorio
          </span>
        </label>

        <p className="text-sm text-ink-2">
          Total a devolver al stock:{" "}
          <strong className="tabular text-ink">{formatMoney(anticipo)}</strong>
        </p>

        {sinDisponibles ? (
          <p className="text-sm text-ink-3">
            Esta venta no tiene unidades disponibles para devolver.
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
      )}
    </Sheet>
  );
}

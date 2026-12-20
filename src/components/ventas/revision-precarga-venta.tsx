"use client";

import { AlertTriangle, Check, Clock, MapPin } from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/format";
import {
  MAX_ITEMS_PRECARGA,
  cantidadCargableDeLinea,
  type EstadoLineaRevision,
  type RevisionPrecargaVenta as RevisionPrecargaVentaDatos,
} from "@/lib/ventaPrecarga";

export interface RevisionPrecargaVentaProps {
  revision: RevisionPrecargaVentaDatos;
  /** Recién acá se puebla el carrito y se avanza en la venta. */
  onCargar: () => void;
  /** Abre `ReservaEncargoModal` para el producto de la fila. */
  onReservar: (productoId: string) => void;
  /** Abre el sheet de ubicación para el producto de la fila. */
  onEditarUbicacion: (productoId: string) => void;
  /** Descarta el enlace precargado y vuelve a la venta normal. */
  onDescartar: () => void;
}

const ETIQUETA_ESTADO: Record<EstadoLineaRevision, string> = {
  ok: "Listo",
  ajustada: "Ajustada",
  sin_stock: "Sin stock visible",
  no_encontrado: "No encontrado",
};

const TONO_ESTADO: Record<EstadoLineaRevision, BadgeTone> = {
  ok: "accent",
  ajustada: "amber",
  sin_stock: "danger",
  no_encontrado: "danger",
};

/**
 * Pantalla de revisión previa para enlaces `/ventas/nueva?items=…`.
 *
 * No puebla el carrito hasta que la dueña/revendedora toca "Ir a la venta".
 * Cada fila muestra nombre, cantidad pedida vs. aplicable, precio vigente,
 * subtotal, stock visible y unidades reservadas; desde la fila puede abrirse
 * el modal "Reservar por encargo" ya existente.
 */
export function RevisionPrecargaVenta({
  revision,
  onCargar,
  onReservar,
  onEditarUbicacion,
  onDescartar,
}: RevisionPrecargaVentaProps) {
  const { lineas, totales } = revision;
  // R3: "A cargar" incluye las reservas vigentes que van a cubrir el faltante.
  // El cargador de la página las agrega a `reservasEnVenta` al confirmar.
  const unidadesCargables = lineas.reduce(
    (total, linea) => total + cantidadCargableDeLinea(linea),
    0,
  );
  const subtotalCargable =
    Math.round(
      lineas.reduce(
        (total, linea) =>
          total +
          Math.round(
            linea.precioUnitario *
              cantidadCargableDeLinea(linea) *
              100,
          ) /
            100,
        0,
      ) * 100,
    ) / 100;
  const avisosReales = lineas.filter(
    (linea) =>
      linea.estado === "no_encontrado" ||
      cantidadCargableDeLinea(linea) < linea.cantidadPedida,
  ).length;

  return (
    <Card>
      <div className="space-y-5 p-4 md:p-5">
        <header className="space-y-1.5">
          <p className="eyebrow">Venta precargada</p>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="text-h2 text-ink">Revisá los productos del pedido</h2>
            <Badge tone="outline">
              {lineas.length} {lineas.length === 1 ? "producto" : "productos"}
            </Badge>
          </div>
          <p className="text-sm text-ink-2">
            Esto es lo que vino en el enlace. Revisalo antes de cargar la venta.
            Si un producto no tiene stock visible, podés reservarlo por encargo
            (5 h, 10 h o un plazo personalizado).
          </p>
        </header>

        <ul className="divide-y divide-line overflow-hidden rounded-md border border-line">
          {lineas.map((linea) => {
            const sinProducto = linea.estado === "no_encontrado";
            const seAjusta = linea.estado === "ajustada";
            const sinStock = linea.estado === "sin_stock";
            const cantidadCargable = cantidadCargableDeLinea(linea);
            return (
              <li key={linea.productoId} className="space-y-2 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate font-semibold text-ink">
                        {sinProducto
                          ? "Producto no encontrado"
                          : linea.nombre}
                      </p>
                      {linea.estado !== "ok" ? (
                        <Badge tone={TONO_ESTADO[linea.estado]}>
                          {ETIQUETA_ESTADO[linea.estado]}
                        </Badge>
                      ) : null}
                      {linea.reservado > 0 ? (
                        <Badge tone="amber">Reservado: {linea.reservado}</Badge>
                      ) : null}
                    </div>

                    {!sinProducto ? (
                      <p className="mt-1 text-sm text-ink-3 tabular">
                        {linea.esOferta ? (
                          <>
                            <span className="mr-1 line-through">
                              {formatMoney(linea.precioVenta)}
                            </span>
                            <span className="font-semibold text-ink">
                              {formatMoney(linea.precioUnitario)}
                            </span>{" "}
                            c/u
                          </>
                        ) : (
                          `${formatMoney(linea.precioUnitario)} c/u`
                        )}
                      </p>
                    ) : null}

                    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-2 tabular">
                      <span>
                        Pedido: <strong>{linea.cantidadPedida}</strong>
                      </span>
                      <span>
                        A cargar: <strong>{cantidadCargable}</strong>
                      </span>
                      <span>
                        Stock visible: <strong>{linea.stockVisible}</strong>
                      </span>
                      <span>
                        Reservado: <strong>{linea.reservado}</strong>
                      </span>
                    </p>

                    {!sinProducto ? (
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="flex min-w-0 items-start gap-1 text-ink-3">
                          <MapPin
                            className="mt-px h-3.5 w-3.5 shrink-0"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                          <span className="break-words">
                            {linea.ubicacion ? (
                              <>
                                <span className="text-ink-3">Ubicación: </span>
                                <span className="font-medium text-ink-2">
                                  {linea.ubicacion}
                                </span>
                              </>
                            ) : (
                              "Sin ubicación registrada"
                            )}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => onEditarUbicacion(linea.productoId)}
                          aria-label={
                            linea.ubicacion
                              ? `Editar ubicación de ${linea.nombre}`
                              : `Asignar ubicación a ${linea.nombre}`
                          }
                          className="focus-ring rounded-sm font-semibold text-accent underline-offset-4 hover:underline"
                        >
                          {linea.ubicacion
                            ? "Editar ubicación"
                            : "Asignar ubicación"}
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    {!sinProducto ? (
                      <p className="font-semibold text-ink tabular">
                        {formatMoney(linea.subtotal)}
                      </p>
                    ) : null}
                    {!sinProducto ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onReservar(linea.productoId)}
                        aria-label={`Reservar por encargo: ${linea.nombre}`}
                        iconLeft={<Clock className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Reservar por encargo
                      </Button>
                    ) : null}
                  </div>
                </div>

                {seAjusta ? (
                  <p className="flex items-start gap-1.5 text-xs text-amber">
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    {cantidadCargable >= linea.cantidadPedida
                      ? `El stock visible no alcanza, pero las ${linea.reservado} unidades reservadas completan el pedido. Al cargar la venta se usan automáticamente.`
                      : `Se pidieron ${linea.cantidadPedida} unidades y entre el stock visible y las reservas alcanza para ${cantidadCargable}. Se va a cargar ${cantidadCargable}.`}
                  </p>
                ) : null}
                {sinStock ? (
                  <p className="flex items-start gap-1.5 text-xs text-danger">
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    {linea.reservado > 0
                      ? `No hay stock visible: hay ${linea.reservado} reservado(s). Al cargar la venta se usa la reserva disponible${
                          cantidadCargable < linea.cantidadPedida
                            ? ` (alcanza para ${cantidadCargable} de ${linea.cantidadPedida})`
                            : ""
                        }.`
                      : "No hay stock visible para este producto."}
                  </p>
                ) : null}
                {sinProducto ? (
                  <p className="text-xs text-danger">
                    Este producto ya no está en tu catálogo (dado de baja o
                    inexistente).
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>

        {revision.descartados > 0 ? (
          <p className="text-xs text-amber">
            Se ignoraron {revision.descartados} entrada
            {revision.descartados === 1 ? "" : "s"} inválida
            {revision.descartados === 1 ? "" : "s"} del enlace.
          </p>
        ) : null}
        {revision.duplicados > 0 ? (
          <p className="text-xs text-ink-3">
            Se sumaron {revision.duplicados} producto
            {revision.duplicados === 1 ? "" : "s"} repetido
            {revision.duplicados === 1 ? "" : "s"} en el enlace.
          </p>
        ) : null}
        {revision.truncado ? (
          <p className="text-xs text-ink-3">
            El enlace traía más de {MAX_ITEMS_PRECARGA} productos: se muestran
            los primeros {MAX_ITEMS_PRECARGA}.
          </p>
        ) : null}

        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-line pt-3">
          <div className="text-sm text-ink-2">
            <p>
              {unidadesCargables} de {totales.unidadesPedidas} unidades listas
              para cargar.
            </p>
            {avisosReales > 0 ? (
              <p className="mt-0.5 text-xs text-amber">
                {avisosReales} producto
                {avisosReales === 1 ? "" : "s"} con aviso.
              </p>
            ) : null}
          </div>
          <div className="text-right">
            <p className="text-xs text-ink-3">Total estimado</p>
            <p className="text-xl font-semibold tabular text-ink">
              {formatMoney(subtotalCargable)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            onClick={onCargar}
            disabled={!revision.hayParaCargar}
            iconLeft={<Check className="h-4 w-4" aria-hidden="true" />}
          >
            Ir a la venta
          </Button>
          <Button type="button" variant="ghost" onClick={onDescartar}>
            Descartar enlace
          </Button>
        </div>
      </div>
    </Card>
  );
}

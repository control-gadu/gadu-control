"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  CalendarClock,
  CheckCircle2,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
  ShoppingBag,
  UserX,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { SectionHeading } from "@/components/ui/section";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressBar } from "@/components/ui/progress";
import { ListSkeleton, Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatDateTime, formatDateShort, formatMoney, formatPhone, whatsappPhone } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  TOLERANCIA_MONTO,
  estadoEfectivoCuota,
  resumenVenta,
  saldoCuota,
  saldoNetoVenta,
  saldosNetosPorCuota,
  ventaSinEfecto,
} from "@/lib/domain";
import {
  esDevolucionTotal,
  totalNetoVenta,
} from "@/lib/devoluciones";
import type { CuotaEstadoCuenta } from "@/lib/estadoCuenta";
import { anularPagoLocal, useClienteDetalle } from "@/hooks/useData";
import { RegistrarPagoModal } from "@/components/cobros/RegistrarPagoModal";
import { ReprogramarCuotaModal } from "@/components/cobros/ReprogramarCuotaModal";
import { HistorialAtrasos } from "@/components/clientes/historial-atrasos";
import { puedeVerHistorial } from "@/lib/historialAtrasos";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { EditarClienteModal } from "@/components/clientes/EditarClienteModal";
import {
  ReciboPreviewModal,
  type ReciboConTipo,
} from "@/components/receipt/ReciboPreviewModal";
import type { Cuota, Pago } from "@/types/models";

type EstadoCuota = ReturnType<typeof estadoEfectivoCuota>;

type CuotaCobrable = Cuota & {
  clienteNombre?: string;
  clienteTelefono?: string | null;
  totalCuotas?: number;
  productoNombre?: string;
  saldoVenta?: number;
  totalVenta?: number;
  cuotasVenta?: CuotaEstadoCuenta[];
  /** D1: estado de la venta dueña; si es devuelta/cancelada no se cobra. */
  estadoVenta?: "activa" | "completada" | "cancelada" | "devuelta";
  /** D2: saldo neto de la cuota tras la devolución parcial. */
  saldoNeto?: number;
};

type PagoFila = Pago & {
  cuotaNumero?: number;
  productoNombre?: string;
  totalCuotas?: number;
};

const METODOS: Record<string, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  otro: "Otro",
};

const FRECUENCIAS: Record<string, string> = {
  diario: "Diario",
  semanal: "Semanal",
  quincenal: "Quincenal",
  mensual: "Mensual",
  personalizado: "Personalizado",
};

function SelloEstado({ estado }: { estado: EstadoCuota }) {
  // Las cuotas futuras no llevan sello: la fecha ya lo dice y cuatro sellos
  // iguales sólo hacen ruido en el historial.
  if (estado === "futura") return null;

  const info =
    estado === "pagada"
      ? { label: "Pagada", tone: "accent" as const, stamp: true, tilt: true }
      : estado === "parcial"
        ? { label: "Parcial", tone: "amber" as const, stamp: true, tilt: false }
        : estado === "vencida"
          ? { label: "Vencida", tone: "danger" as const, stamp: true, tilt: true }
          : estado === "hoy"
            ? { label: "Vence hoy", tone: "amber" as const, stamp: true, tilt: true }
            : { label: "Pendiente", tone: "neutral" as const, stamp: false, tilt: false };

  return (
    <Badge tone={info.tone} stamp={info.stamp} tilt={info.tilt}>
      {info.label}
    </Badge>
  );
}

export default function ClienteDetallePage() {
  const params = useParams<{ id: string }>();
  const clienteId = typeof params?.id === "string" ? params.id : "";
  const { toast } = useToast();
  const { acceso, rol } = useAcceso();
  const {
    cliente,
    ventas,
    pagos,
    deudaTotal,
    totalComprado,
    cuotasVencidas,
    isLoading,
    notFound,
  } = useClienteDetalle(clienteId);

  const [cuotaSeleccionada, setCuotaSeleccionada] =
    useState<CuotaCobrable | null>(null);
  const [cuotaAReProgramar, setCuotaAReProgramar] = useState<Cuota | null>(null);
  const [pagoAAnular, setPagoAAnular] = useState<PagoFila | null>(null);
  const [anulando, setAnulando] = useState(false);
  const [reciboAbierto, setReciboAbierto] = useState<ReciboConTipo | null>(null);
  const [editandoCliente, setEditandoCliente] = useState(false);

  // Índices para reconstruir comprobantes históricos con datos completos.
  const ventasPorId = useMemo(
    () => new Map(ventas.map((venta) => [venta.id, venta])),
    [ventas],
  );
  const cuotasPorId = useMemo(() => {
    const mapa = new Map<string, Cuota>();
    ventas.forEach((venta) => venta.cuotas?.forEach((cuota) => mapa.set(cuota.id, cuota)));
    return mapa;
  }, [ventas]);

  // Lo realmente cobrado por cuota, según la tabla de pagos. Es más confiable
  // que `monto_pagado` en datos viejos importados (cuota "pagada" con 0).
  // Los pagos anulados NO suman: siguen en la lista, pero no en el saldo.
  const pagadoPorCuota = useMemo(() => {
    const mapa = new Map<string, number>();
    pagos.forEach((pago) => {
      if (!pago.cuota_id) return;
      if (pago.anulado_en) return;
      mapa.set(pago.cuota_id, (mapa.get(pago.cuota_id) ?? 0) + pago.monto);
    });
    return mapa;
  }, [pagos]);

  /** Pagos que cuentan: se usan para "Enviar pagos" y los totales de la ficha. */
  const pagosVigentes = useMemo(
    () => pagos.filter((pago) => !pago.anulado_en),
    [pagos],
  );

  const hoyISO = useMemo(() => {
    const ahora = new Date();
    return `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(ahora.getDate()).padStart(2, "0")}`;
  }, []);

  const cuotasCliente = useMemo(
    () =>
      ventas
        .filter((venta) => venta.estado !== "cancelada")
        .flatMap((venta) => venta.cuotas ?? []),
    [ventas],
  );

  const puedeHistorial = Boolean(
    cliente &&
      puedeVerHistorial(rol, cliente.creado_por, acceso?.userId),
  );

  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Ficha de cliente" title="Cliente" backHref="/clientes" />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="surface surface-pad space-y-4 lg:col-span-1">
            <div className="flex items-center gap-3">
              <Skeleton className="h-14 w-14 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3 w-32" />
              </div>
            </div>
            <Skeleton className="h-10 w-40" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
          <div className="space-y-4 lg:col-span-2">
            <Skeleton className="h-32 w-full" />
            <ListSkeleton rows={4} />
          </div>
        </div>
      </div>
    );
  }

  if (notFound || !cliente) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Ficha de cliente"
          title="No encontrada"
          backHref="/clientes"
        />
        <EmptyState
          icon={UserX}
          title="No encontramos ese cliente"
          description="Puede que se haya eliminado o que el enlace esté viejo. Volvé a la lista para buscarla."
          action={
            <Link
              href="/clientes"
              className="focus-ring inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-semibold text-surface transition-colors duration-150 hover:bg-accent-ink"
            >
              Volver a clientes
            </Link>
          }
        />
      </div>
    );
  }

  const telefono = whatsappPhone(cliente.telefono);
  const mensajeRecordatorio = `Hola ${cliente.nombre}, te recuerdo tu saldo pendiente de ${formatMoney(
    deudaTotal
  )}${
    cuotasVencidas > 0
      ? ` (${cuotasVencidas} ${
          cuotasVencidas === 1 ? "cuota vencida" : "cuotas vencidas"
        })`
      : ""
  }. Cuando puedas me avisás. ¡Gracias!`;
  const urlRecordatorio = telefono
    ? `https://wa.me/${telefono}?text=${encodeURIComponent(mensajeRecordatorio)}`
    : "";
  const urlWhatsApp = telefono
    ? `https://wa.me/${telefono}?text=${encodeURIComponent(
        `Hola ${cliente.nombre}, te escribo de GADU Control.`
      )}`
    : "";

  const abrirWhatsApp = (url: string) => {
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const enviarPagos = () => {
    // Solo los pagos vigentes: un anulado no se le informa a la clienta.
    if (pagosVigentes.length === 0) return;
    const lista = pagosVigentes.map((pago) => {
      const fila = pago as PagoFila;
      return {
        fecha: pago.fecha_pago,
        monto: pago.monto,
        metodo: pago.metodo_pago,
        cuota: fila.cuotaNumero,
        producto: fila.productoNombre,
      };
    });

    setReciboAbierto({
      tipo: "pagos",
      clienteNombre: cliente.nombre,
      clienteTelefono: cliente.telefono,
      montoPagado: 0,
      fechaPago: new Date(),
      metodoPago: "PAGOS",
      comprobanteId: `PAGOS-${cliente.id.slice(0, 8)}`,
      totalVenta: lista.reduce((suma, pago) => suma + pago.monto, 0),
      pagos: lista,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Ficha de cliente"
        title={cliente.nombre}
        subtitle={cliente.direccion || "Sin dirección registrada"}
        backHref="/clientes"
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => setEditandoCliente(true)}
              className="gap-1.5"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Editar
            </Button>
            <Link
              href="/ventas/nueva"
              className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line bg-surface px-3.5 text-sm font-semibold text-ink transition-colors duration-150 hover:bg-surface-2"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nueva venta
            </Link>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3 lg:items-start">
        {/* Columna editorial: identidad y números */}
        <section className="surface surface-pad animate-rise lg:sticky lg:top-6 lg:col-span-1">
          <div className="flex items-start gap-3">
            <Avatar name={cliente.nombre} size={56} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {cuotasVencidas > 0 ? (
                  <Badge tone="danger" stamp tilt>
                    {cuotasVencidas === 1
                      ? "1 cuota vencida"
                      : `${cuotasVencidas} cuotas vencidas`}
                  </Badge>
                ) : deudaTotal > 0 ? (
                  <Badge tone="amber">Con deuda</Badge>
                ) : (
                  <Badge tone="accent" stamp>
                    Al día
                  </Badge>
                )}
              </div>
              {cliente.telefono ? (
                <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-2">
                  <Phone
                    className="h-4 w-4 text-ink-3"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="tabular">{formatPhone(cliente.telefono)}</span>
                </p>
              ) : (
                <p className="mt-2 text-sm text-ink-3">Sin teléfono registrado</p>
              )}
              <p className="text-sm text-ink-3">
                Cliente desde {formatDateShort(cliente.created_at)}
              </p>
            </div>
          </div>

          <hr className="rule my-4" />

          <p className="eyebrow">Deuda pendiente</p>
          <p className="amount mt-1 text-display-sm tabular text-ink">
            {formatMoney(deudaTotal)}
          </p>

          <div className="mt-4 space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-ink-2">Total comprado</span>
              <span className="tabular text-sm font-semibold text-ink">
                {formatMoney(totalComprado)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-ink-2">Compras</span>
              <span className="tabular text-sm font-semibold text-ink">
                {ventas.length}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-ink-2">Cuotas vencidas</span>
              <span
                className={`tabular text-sm font-semibold ${
                  cuotasVencidas > 0 ? "text-danger" : "text-ink"
                }`}
              >
                {cuotasVencidas}
              </span>
            </div>
          </div>

          <div className="mt-5 space-y-2">
            <Button
              variant="primary"
              fullWidth
              disabled={!telefono}
              onClick={() => abrirWhatsApp(urlRecordatorio)}
              iconLeft={<MessageCircle className="h-4 w-4" aria-hidden="true" />}
              className="min-h-11"
            >
              Recordar por WhatsApp
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                disabled={!telefono}
                onClick={() => abrirWhatsApp(urlWhatsApp)}
                iconLeft={<MessageCircle className="h-4 w-4" aria-hidden="true" />}
                className="min-h-11"
              >
                WhatsApp
              </Button>
              <Button
                variant="outline"
                disabled={!telefono}
                onClick={() => {
                  if (telefono) window.location.href = `tel:${telefono}`;
                }}
                iconLeft={<Phone className="h-4 w-4" aria-hidden="true" />}
                className="min-h-11"
              >
                Llamar
              </Button>
            </div>
            {!telefono ? (
              <p className="text-sm text-ink-3">
                Agregá un teléfono para poder recordarle el pago.
              </p>
            ) : null}
          </div>

          {cliente.notas ? (
            <div className="mt-4 rounded-md border border-line bg-surface-2/50 p-3">
              <p className="eyebrow">Notas</p>
              <p className="mt-1 text-sm text-ink-2">{cliente.notas}</p>
            </div>
          ) : null}

          {puedeHistorial ? (
            <div className="mt-4">
              <HistorialAtrasos cuotas={cuotasCliente} hoyISO={hoyISO} />
            </div>
          ) : null}
          </section>

          {deudaTotal > 0 && (
            <section className="mt-4">
              <h3 className="text-sm font-medium text-ink-2 mb-2">Resumen</h3>
              <div className="bg-surface-2 rounded-lg p-3">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-ink-3">Deuda pendiente</span>
                  <span className="font-semibold text-red-600">{formatMoney(deudaTotal)}</span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-green-600"
                  onClick={() => {
                    const cuotasConSaldo = ventas
                      .filter((venta) => !ventaSinEfecto(venta))
                      .flatMap((venta) => {
                        // D2: el estado de cuenta descuenta la devolución parcial.
                        const saldosNetos = saldosNetosPorCuota(
                          venta,
                          venta.cuotas ?? [],
                        );
                        return (venta.cuotas ?? []).map((cuota) => {
                          const pagadoRegistrado =
                            pagadoPorCuota.get(cuota.id) ??
                            cuota.monto_pagado ??
                            0;
                          // Datos viejos: cuota marcada "pagada" sin monto_pagado.
                          const pagado =
                            pagadoRegistrado > 0.009
                              ? Math.min(cuota.monto, pagadoRegistrado)
                              : cuota.estado === "pagada"
                                ? cuota.monto
                                : 0;
                          return {
                            cuota,
                            venta,
                            pagado,
                            saldo:
                              saldosNetos.get(cuota.id) ??
                              Math.max(0, cuota.monto - pagado),
                          };
                        });
                      });

                    const pendientes = cuotasConSaldo
                      .filter(({ saldo }) => saldo > 0.01)
                      .sort((a, b) =>
                        a.cuota.fecha_vencimiento.localeCompare(
                          b.cuota.fecha_vencimiento,
                        ),
                      )
                      .map(({ cuota, venta, saldo, pagado }) => ({
                        numero: cuota.numero_cuota,
                        monto: cuota.monto,
                        saldo,
                        pagado,
                        fecha_vencimiento: cuota.fecha_vencimiento,
                        pagada: false,
                        estado: estadoEfectivoCuota(cuota, hoyISO),
                        producto:
                          (venta.items ?? [])
                            .map((item) => item.nombre_producto)
                            .filter(Boolean)
                            .join(", ") || undefined,
                      }));

                    const saldoPendiente = cuotasConSaldo.reduce(
                      (suma, { saldo }) => suma + saldo,
                      0,
                    );
                    const totalAbonado = cuotasConSaldo.reduce(
                      (suma, { pagado }) => suma + pagado,
                      0,
                    );

                    const productos = Array.from(
                      new Set(
                        ventas.flatMap((venta) =>
                          (venta.items ?? []).map((item) => item.nombre_producto)
                        )
                      )
                    ).join(", ");

                    setReciboAbierto({
                      tipo: "estado_de_cuenta",
                      clienteNombre: cliente.nombre,
                      clienteTelefono: cliente.telefono,
                      montoPagado: totalAbonado,
                      fechaPago: new Date(),
                      metodoPago: "ESTADO DE CUENTA",
                      comprobanteId: `ESTADO-${cliente.id.slice(0, 8)}`,
                      saldoRestante: saldoPendiente,
                      totalAbonado,
                      producto: productos || undefined,
                      cuotas: pendientes,
                    });
                  }}
                >
                  <MessageCircle className="h-4 w-4 mr-2" />
                  Enviar Estado de Cuenta
                </Button>
              </div>
            </section>
          )}

        {/* Panel de historial */}
        <div className="space-y-6 lg:col-span-2">
          <section className="space-y-3">
            <SectionHeading
              title="Compras y cuotas"
              hint={
                ventas.length === 1 ? "1 venta" : `${ventas.length} ventas`
              }
            />

            {ventas.length === 0 ? (
              <EmptyState
                icon={ShoppingBag}
                title="Sin compras registradas"
                description="Cuando le vendas algo a crédito, acá vas a ver el plan de cuotas completo."
                action={
                  <Link
                    href="/ventas/nueva"
                    className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-md bg-accent px-4 text-sm font-semibold text-surface transition-colors duration-150 hover:bg-accent-ink"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Registrar venta
                  </Link>
                }
              />
            ) : (
              ventas.map((venta) => {
                const resumen = resumenVenta(venta.cuotas);
                // D2: saldo neto de la venta y de cada cuota tras devoluciones parciales.
                const saldosNetosCuotas = saldosNetosPorCuota(venta, venta.cuotas);
                const saldoNeto = saldoNetoVenta(venta, venta.cuotas);
                const producto =
                  venta.items[0]?.nombre_producto ||
                  venta.notas ||
                  "Venta a crédito";
                // No confiamos en el estado guardado: una cuota reabierta puede
                // dejar la venta como "completada" con saldo pendiente.
                const estadoVenta:
                  | "activa"
                  | "completada"
                  | "cancelada"
                  | "devuelta" = ventaSinEfecto(venta)
                  ? (venta.estado as "cancelada" | "devuelta")
                  : venta.cuotas.length > 0 && saldoNeto <= 0.01
                    ? "completada"
                    : "activa";
                // D1: una venta devuelta o cancelada no admite cobros ni
                // reprogramaciones; sus cuotas quedan sin efecto.
                const ventaAnulada = ventaSinEfecto(venta);
                return (
                  <Card key={venta.id} className="overflow-hidden">
                    <CardHeader className="gap-2 pb-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <CardTitle className="truncate">{producto}</CardTitle>
                          <p className="mt-1 text-sm text-ink-3">
                            {formatDateShort(venta.fecha)} ·{" "}
                            {FRECUENCIAS[venta.frecuencia_cuotas] ??
                              venta.frecuencia_cuotas}{" "}
                            · {venta.cuotas.length}{" "}
                            {venta.cuotas.length === 1 ? "cuota" : "cuotas"}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="amount tabular text-h2 text-ink">
                            {formatMoney(totalNetoVenta(venta))}
                          </p>
                          {!esDevolucionTotal(venta) &&
                          Number(venta.devuelto_total ?? 0) > 0 ? (
                            <p className="mt-0.5 text-xs font-medium text-amber">
                              Devolución parcial ·{" "}
                              {formatMoney(Number(venta.devuelto_total ?? 0))}
                            </p>
                          ) : null}
                          <Badge
                            tone={
                              estadoVenta === "completada"
                                ? "accent"
                                : estadoVenta === "cancelada"
                                  ? "danger"
                                  : estadoVenta === "devuelta"
                                    ? "amber"
                                    : "outline"
                            }
                            stamp={estadoVenta === "completada"}
                          >
                            {estadoVenta === "completada"
                              ? "Completada"
                              : estadoVenta === "cancelada"
                                ? "Cancelada"
                                : estadoVenta === "devuelta"
                                  ? "Devuelta"
                                  : "Activa"}
                          </Badge>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              const detalle =
                                (venta.items ?? [])
                                  .map((item) => item.nombre_producto)
                                  .filter(Boolean)
                                  .join(", ") || producto;

                              setReciboAbierto({
                                tipo: "venta_inicial",
                                clienteNombre: cliente.nombre,
                                clienteTelefono: cliente.telefono,
                                montoPagado: 0,
                                fechaPago: venta.fecha,
                                metodoPago: /\bpr[eé]stamo\b/i.test(detalle)
                                  ? "PRÉSTAMO"
                                  : "CRÉDITO",
                                comprobanteId: venta.id,
                                producto: detalle,
                                totalVenta: venta.total,
                                numeroCuota: 1,
                                totalCuotas: venta.cuotas?.length || 0,
                                cuotas: (venta.cuotas ?? []).map((cuota) => ({
                                  numero: cuota.numero_cuota,
                                  monto: cuota.monto,
                                  fecha_vencimiento: cuota.fecha_vencimiento,
                                  pagada: cuota.estado === "pagada",
                                })),
                              });
                            }}
                            className="ml-2 text-green-600"
                            aria-label="Enviar plan de cuotas"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>

                      <div className="mt-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="text-sm text-ink-2">
                            {resumen.pagadas} de {resumen.totalCuotas} cuotas
                            pagadas
                          </p>
                          <p className="tabular text-sm text-ink-3">
                            Saldo {formatMoney(saldoNeto)}
                          </p>
                        </div>
                        <ProgressBar
                          value={resumen.pct}
                          tone="accent"
                          className="mt-2"
                        />
                      </div>
                    </CardHeader>

                    <CardContent className="px-0 pb-0">
                      <ul className="border-t border-line">
                        {venta.cuotas.map((cuota) => {
                          const estado = estadoEfectivoCuota(cuota, hoyISO);
                          const saldoBruto = Math.max(0, saldoCuota(cuota));
                          const saldo = Math.max(
                            0,
                            saldosNetosCuotas.get(cuota.id) ?? saldoBruto,
                          );
                          const pagada = estado === "pagada";
                          // D2: la devolución parcial puede cubrir una cuota
                          // impaga: no se cobra ni se reprograma.
                          const cubiertaPorDevolucion =
                            !ventaAnulada &&
                            !pagada &&
                            saldoBruto > TOLERANCIA_MONTO &&
                            saldo <= TOLERANCIA_MONTO;
                          return (
                            <li key={cuota.id} className="ledger-row">
                              <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-sm font-semibold text-ink">
                                      Cuota {cuota.numero_cuota}{" "}
                                      <span className="font-normal text-ink-3">
                                        de {venta.cuotas.length}
                                      </span>
                                    </p>
                                    {ventaAnulada ? (
                                      <Badge
                                        tone={
                                          estadoVenta === "devuelta"
                                            ? "amber"
                                            : "danger"
                                        }
                                      >
                                        {estadoVenta === "devuelta"
                                          ? "Venta devuelta"
                                          : "Venta cancelada"}
                                      </Badge>
                                    ) : cubiertaPorDevolucion ? (
                                      <Badge tone="neutral">Sin saldo</Badge>
                                    ) : (
                                      <SelloEstado estado={estado} />
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-sm text-ink-3">
                                    {ventaAnulada
                                      ? "Cuota sin efecto: no se cobra ni se reprograma."
                                      : cubiertaPorDevolucion
                                        ? "Cubierta por la devolución: no queda saldo por cobrar."
                                        : pagada && cuota.fecha_pago
                                          ? `Cobrada el ${formatDateShort(
                                              cuota.fecha_pago
                                            )}`
                                          : `Vence ${formatDateShort(
                                              cuota.fecha_vencimiento
                                            )}`}
                                  </p>
                                  {cuota.nota_promesa ? (
                                    <p className="mt-0.5 line-clamp-2 text-xs text-amber">
                                      Acuerdo: “{cuota.nota_promesa}”
                                    </p>
                                  ) : null}
                                </div>

                                <div className="text-right">
                                  <p className="amount tabular text-h2 text-ink">
                                    {formatMoney(pagada ? cuota.monto : saldo)}
                                  </p>
                                  {!pagada && cuota.monto_pagado > 0 ? (
                                    <p className="tabular text-micro text-amber">
                                      Pagó {formatMoney(cuota.monto_pagado)}
                                    </p>
                                  ) : null}
                                </div>

                                {ventaAnulada ? (
                                  <span
                                    className="inline-flex min-h-11 items-center pl-1 text-sm font-medium text-ink-3"
                                    aria-label="Cuota sin efecto: no se cobra ni se reprograma"
                                  >
                                    No se cobra
                                  </span>
                                ) : cubiertaPorDevolucion ? (
                                  <span
                                    className="inline-flex min-h-11 items-center pl-1 text-sm font-medium text-ink-3"
                                    aria-label="Cuota cubierta por la devolución: no se cobra ni se reprograma"
                                  >
                                    Sin saldo
                                  </span>
                                ) : !pagada ? (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Button
                                      size="sm"
                                      variant="primary"
                                      onClick={() =>
                                        setCuotaSeleccionada({
                                          ...cuota,
                                          clienteNombre: cliente.nombre,
                                          clienteTelefono: cliente.telefono,
                                          totalCuotas: venta.cuotas.length,
                                          productoNombre: producto,
                                          saldoVenta: saldoNeto,
                                          totalVenta: venta.total,
                                          estadoVenta,
                                          saldoNeto: saldo,
                                          cuotasVenta: venta.cuotas.map(
                                            (fila) => {
                                              const saldoFila =
                                                saldosNetosCuotas.get(fila.id) ??
                                                saldoCuota(fila);
                                              return {
                                                numero: fila.numero_cuota,
                                                monto: fila.monto,
                                                fecha_vencimiento:
                                                  fila.fecha_vencimiento,
                                                pagada:
                                                  fila.estado === "pagada" ||
                                                  saldoFila <= 0.01,
                                                saldo: saldoFila,
                                              };
                                            },
                                          ),
                                        })
                                      }
                                      className="min-h-11"
                                      aria-label={`Cobrar la cuota ${cuota.numero_cuota} de ${producto}`}
                                    >
                                      Cobrar
                                    </Button>
                                    {puedeHistorial ? (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() =>
                                          setCuotaAReProgramar(cuota)
                                        }
                                        className="min-h-11 gap-1.5"
                                        aria-label={`Reprogramar la cuota ${cuota.numero_cuota}`}
                                      >
                                        <CalendarClock
                                          className="h-4 w-4"
                                          aria-hidden="true"
                                        />
                                        Reprogramar
                                      </Button>
                                    ) : null}
                                  </div>
                                ) : (
                                  <span
                                    className="inline-flex min-h-11 items-center gap-1 pl-1 text-sm font-semibold text-accent"
                                    aria-label="Cuota cobrada"
                                  >
                                    <CheckCircle2
                                      className="h-[18px] w-[18px]"
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                    Cobrada
                                  </span>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </section>

          <section className="space-y-3">
            <SectionHeading
              title="Historial de pagos"
              hint={
                pagos.length === 1
                  ? "1 pago"
                  : `${pagos.length} pagos${
                      pagos.length - pagosVigentes.length > 0
                        ? ` · ${pagos.length - pagosVigentes.length} anulados`
                        : ""
                    }`
              }
              action={
                pagosVigentes.length > 0 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={enviarPagos}
                    className="gap-1.5"
                  >
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    Enviar pagos
                  </Button>
                ) : undefined
              }
            />

            {pagos.length === 0 ? (
              <EmptyState
                icon={ReceiptText}
                title="Sin pagos registrados"
                description="Los cobros que registres van a quedar acá, con la opción de anularlos."
              />
            ) : (
              <ul className="surface overflow-hidden">
                {pagos.map((pago) => {
                  const fila = pago as PagoFila;
                  const anulado = Boolean(pago.anulado_en);
                  return (
                    <li
                      key={pago.id}
                      className={cn("ledger-row", anulado && "opacity-70")}
                    >
                      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              "text-sm font-semibold tabular text-ink",
                              anulado && "line-through decoration-danger/70",
                            )}
                          >
                            {formatMoney(pago.monto)}
                          </p>
                          <p className="text-sm text-ink-3">
                            Cuota {fila.cuotaNumero ?? "—"} ·{" "}
                            {fila.productoNombre || "Venta a crédito"}
                          </p>
                          <p className="text-sm text-ink-3">
                            {formatDateTime(pago.fecha_pago)} ·{" "}
                            {METODOS[pago.metodo_pago] ?? pago.metodo_pago}
                            {pago.comprobante_numero
                              ? ` · ${pago.comprobante_numero}`
                              : ""}
                          </p>
                          {anulado && pago.anulado_en ? (
                            <p className="mt-0.5 text-xs text-danger">
                              Anulado {formatDateTime(pago.anulado_en)}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2">
                          {anulado ? (
                            <Badge tone="danger">ANULADO</Badge>
                          ) : (
                            <>
                              <Badge tone="accent">Registrado</Badge>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setPagoAAnular(fila)}
                                className="min-h-11 text-danger"
                                aria-label={`Anular pago de ${formatMoney(
                                  pago.monto
                                )}`}
                              >
                                Anular
                              </Button>
                            </>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              const ventaDelPago = ventasPorId.get(pago.venta_id);
                              const cuotaDelPago = pago.cuota_id
                                ? cuotasPorId.get(pago.cuota_id)
                                : undefined;
                              const saldosNetosPago = ventaDelPago
                                ? saldosNetosPorCuota(
                                    ventaDelPago,
                                    ventaDelPago.cuotas ?? [],
                                  )
                                : null;
                              const detalle =
                                (ventaDelPago?.items ?? [])
                                  .map((item) => item.nombre_producto)
                                  .filter(Boolean)
                                  .join(", ") ||
                                fila.productoNombre ||
                                "Venta a crédito";

                              setReciboAbierto({
                                tipo: "pago",
                                clienteNombre: cliente.nombre,
                                clienteTelefono: cliente.telefono,
                                montoPagado: pago.monto,
                                fechaPago: pago.fecha_pago,
                                metodoPago: pago.metodo_pago,
                                comprobanteId:
                                  pago.comprobante_numero ||
                                  `PAGO-${pago.id.slice(0, 8)}`,
                                numeroCuota:
                                  cuotaDelPago?.numero_cuota ?? fila.cuotaNumero,
                                totalCuotas: ventaDelPago?.cuotas?.length,
                                producto: detalle,
                                totalVenta: ventaDelPago?.total,
                                saldoRestante: cuotaDelPago
                                  ? Math.max(
                                      0,
                                      saldosNetosPago?.get(cuotaDelPago.id) ??
                                        saldoCuota(cuotaDelPago),
                                    )
                                  : undefined,
                                saldoVentaTotal: ventaDelPago
                                  ? saldoNetoVenta(
                                      ventaDelPago,
                                      ventaDelPago.cuotas ?? [],
                                    )
                                  : undefined,
                                cuotas: ventaDelPago?.cuotas?.map((fila) => {
                                  const saldoFila =
                                    saldosNetosPago?.get(fila.id) ??
                                    saldoCuota(fila);
                                  return {
                                    numero: fila.numero_cuota,
                                    monto: fila.monto,
                                    fecha_vencimiento:
                                      fila.fecha_vencimiento,
                                    pagada:
                                      fila.estado === "pagada" ||
                                      saldoFila <= 0.01,
                                    saldo: saldoFila,
                                  };
                                }),
                              });
                            }}
                            className="min-h-11 text-green-600"
                            aria-label="Reenviar ticket"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      <RegistrarPagoModal
        cuota={cuotaSeleccionada}
        onClose={() => setCuotaSeleccionada(null)}
      />

      <ReprogramarCuotaModal
        cuota={cuotaAReProgramar}
        onClose={() => setCuotaAReProgramar(null)}
      />

      <ReciboPreviewModal
        open={Boolean(reciboAbierto)}
        recibo={reciboAbierto}
        onClose={() => setReciboAbierto(null)}
      />

      <EditarClienteModal
        cliente={editandoCliente ? cliente : null}
        onClose={() => setEditandoCliente(false)}
      />

      <ConfirmDialog
        open={Boolean(pagoAAnular)}
        title="Anular pago"
        description={
          pagoAAnular
            ? `Se va a revertir el pago de ${formatMoney(
                pagoAAnular.monto
              )}. La cuota vuelve a quedar pendiente y la venta se reabre si hacía falta. El pago NO se borra: queda en el historial marcado como ANULADO.`
            : ""
        }
        confirmLabel="Anular pago"
        cancelLabel="Volver"
        tone="danger"
        loading={anulando}
        onConfirm={async () => {
          if (!pagoAAnular || anulando) return;
          setAnulando(true);
          try {
            const resultado = await anularPagoLocal({ pagoId: pagoAAnular.id });
            if (resultado.ok) {
              toast({
                title: "Pago anulado",
                description:
                  "La cuota volvió a quedar pendiente en la libreta.",
                tone: "success",
              });
            } else {
              toast({
                title: "No pudimos anular el pago",
                description: "Puede que ya se haya anulado.",
                tone: "error",
              });
            }
          } catch {
            toast({
              title: "No pudimos anular el pago",
              description: "Probá de nuevo en unos segundos.",
              tone: "error",
            });
          } finally {
            setAnulando(false);
            setPagoAAnular(null);
          }
        }}
        onClose={() => setPagoAAnular(null)}
      />
    </div>
  );
}

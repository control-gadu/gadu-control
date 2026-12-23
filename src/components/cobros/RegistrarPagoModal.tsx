"use client";

import React, { useState } from "react";
import {
  Banknote,
  CheckCircle2,
  Download,
  MessageCircle,
  Send,
  Smartphone,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { formatMoney, dueLabel } from "@/lib/format";
import { saldoCuota } from "@/lib/domain";
import { cuotasPendientes, type CuotaEstadoCuenta } from "@/lib/estadoCuenta";
import { registrarPagoCuotaLocal, useSettings } from "@/hooks/useData";
import { useAcceso } from "@/components/auth/AccesoProvider";
import {
  compartirReciboWhatsApp,
  descargarRecibo,
  generarImagenRecibo,
  type ReciboData,
} from "@/lib/receiptGenerator";
import type { Cuota, MetodoPago } from "@/types/models";

type CuotaCobrable = Cuota & {
  clienteNombre?: string;
  clienteTelefono?: string | null;
  totalCuotas?: number;
  productoNombre?: string;
  /** Saldo total de la venta antes de este cobro (lo aporta la ficha). */
  saldoVenta?: number;
  /** Total original del crédito (opcional, para el comprobante). */
  totalVenta?: number;
  /** Cronograma de la venta, para calcular cuotas restantes exactas. */
  cuotasVenta?: CuotaEstadoCuenta[];
  /** D1: estado de la venta dueña; si es devuelta/cancelada no se cobra. */
  estadoVenta?: "activa" | "completada" | "cancelada" | "devuelta";
  /** D2: saldo neto de la cuota tras devoluciones parciales. */
  saldoNeto?: number;
};

interface RegistrarPagoModalProps {
  cuota: CuotaCobrable | null;
  onClose: () => void;
  onSuccess?: () => void;
}

const FORM_ID = "registrar-cobro-form";

/** Envuelve el Sheet del cobro: se monta de cero por cuota para no arrastrar estado. */
export function RegistrarPagoModal({
  cuota,
  onClose,
  onSuccess,
}: RegistrarPagoModalProps) {
  if (!cuota) return null;
  return (
    <CobroSheet key={cuota.id} cuota={cuota} onClose={onClose} onSuccess={onSuccess} />
  );
}

function CobroSheet({
  cuota,
  onClose,
  onSuccess,
}: {
  cuota: CuotaCobrable;
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const { toast } = useToast();
  const { settings } = useSettings();
  const { negocio } = useAcceso();
  // D2: si la venta tiene devolución parcial, el saldo a cobrar es el neto.
  const saldo = Math.max(0, cuota.saldoNeto ?? saldoCuota(cuota));
  // D1: una cuota de una venta devuelta o cancelada no se cobra.
  const ventaAnulada =
    cuota.estadoVenta === "devuelta" || cuota.estadoVenta === "cancelada";
  const [monto, setMonto] = useState<string>(() => String(saldo));
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [demoraRegistro, setDemoraRegistro] = useState(false);
  const [errorRegistro, setErrorRegistro] = useState<string | null>(null);
  const [recibo, setRecibo] = useState<ReciboData & { tipo: "pago" } | null>(null);
  const [receiptBlob, setReceiptBlob] = useState<Blob | null>(null);
  const [generandoRecibo, setGenerandoRecibo] = useState(false);
  const [errorRecibo, setErrorRecibo] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);

  const vencimiento = dueLabel(cuota.fecha_vencimiento);
  const totalCuotas =
    cuota.totalCuotas && cuota.totalCuotas > 0
      ? cuota.totalCuotas
      : cuota.numero_cuota;
  const clienteNombre = cuota.clienteNombre || "Cliente";

  const valorIngresado = Number(monto.replace(",", "."));
  const excedeSaldo = Number.isFinite(valorIngresado) && valorIngresado > saldo + 0.01;
  const errorMonto =
    monto.trim() === ""
      ? "Ingresá el monto que recibís."
      : !Number.isFinite(valorIngresado) || valorIngresado <= 0
        ? "El monto tiene que ser mayor a cero."
        : excedeSaldo
          ? `El saldo de la cuota es ${formatMoney(saldo)}.`
          : undefined;

  const mitad = Math.round((saldo / 2) * 100) / 100;
  const saldoPendienteTrasPago = Math.max(
    0,
    Math.round((saldo - (Number.isFinite(valorIngresado) ? valorIngresado : 0)) * 100) / 100,
  );

  const sugerencias = [
    { label: "Saldo completo", valor: saldo },
    ...(mitad > 0 && mitad < saldo ? [{ label: "Mitad", valor: mitad }] : []),
  ];

  const confirmar = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || errorMonto || ventaAnulada) return;

    setIsSubmitting(true);
    setErrorRegistro(null);
    setDemoraRegistro(false);
    const temporizadorDemora = window.setTimeout(
      () => setDemoraRegistro(true),
      5_000,
    );
    try {
      const resultado = await registrarPagoCuotaLocal({
        cuotaId: cuota.id,
        monto: valorIngresado,
        metodoPago,
      });

      const aplicado = resultado.aplicadoTotal;
      const saldoVentaTotal = resultado.ventaCompletada
        ? 0
        : typeof cuota.saldoVenta === "number"
          ? Math.max(
              0,
              Math.round((cuota.saldoVenta - aplicado) * 100) / 100
            )
          : undefined;

      // `tipo` debe existir en runtime: un cast no agrega la propiedad.
      const cuotasActualizadas = cuota.cuotasVenta?.map((fila) => {
        const actualizada = resultado.cuotasActualizadas.find(
          (item) => item.numero_cuota === fila.numero,
        );
        return actualizada
          ? {
              ...fila,
              pagada: saldoCuota(actualizada) <= 0.01,
              saldo: saldoCuota(actualizada),
            }
          : fila;
      });

      const datosRecibo: ReciboData & { tipo: "pago" } = {
        tipo: "pago",
        nombreNegocio: (negocio.nombre ?? settings.negocioNombre) || "GADU Control",
        negocioTelefono: (negocio.telefono ?? settings.negocioTelefono),
        negocioEmail: settings.perfilEmail,
        negocioDireccion: settings.perfilDireccion,
        negocioFoto: (negocio.logoUrl ?? settings.perfilFoto),
        vendedorNombre: settings.perfilNombre,
        clienteNombre,
        clienteTelefono: cuota.clienteTelefono,
        numeroCuota: cuota.numero_cuota,
        totalCuotas,
        montoPagado: resultado.aplicadoTotal,
        fechaPago: new Date(),
        metodoPago,
        saldoRestante: resultado.saldoRestante,
        comprobanteId:
          resultado.pago.comprobante_numero?.trim() || resultado.pago.id,
        producto: cuota.productoNombre,
        totalVenta: cuota.totalVenta,
        saldoVentaTotal,
        cuotas: cuotasActualizadas,
      };

      setRecibo(datosRecibo);
      setGenerandoRecibo(true);
      setErrorRecibo(null);
      generarImagenRecibo(datosRecibo)
        .then((blob) => setReceiptBlob(blob))
        .catch((error: unknown) => {
          // Nunca más silencioso: dejamos rastro y avisamos al usuario.
          console.error("[cobro] no se pudo generar el comprobante", error);
          setReceiptBlob(null);
          setErrorRecibo(
            error instanceof Error
              ? error.message
              : "No pudimos generar la imagen del comprobante."
          );
        })
        .finally(() => setGenerandoRecibo(false));
      toast({
        title: "Cobro registrado",
        description: `${formatMoney(resultado.aplicadoTotal)} de ${clienteNombre}.`,
        tone: "success",
      });

      // Si entregó más de lo que debía, se avisa: no se inventa saldo a favor.
      if (resultado.restante > 0.01) {
        toast({
          title: "Sobró dinero",
          description: `Se imputaron ${formatMoney(resultado.aplicadoTotal)}. Devolvé ${formatMoney(resultado.restante)} al cliente: la venta ya no tiene saldo.`,
          tone: "info",
          duration: 9000,
        });
      }

      onSuccess?.();
    } catch (error) {
      setErrorRegistro(
        error instanceof Error && error.message
          ? error.message
          : "No pudimos registrar el cobro. Revisá la conexión y probá otra vez."
      );
    } finally {
      window.clearTimeout(temporizadorDemora);
      setDemoraRegistro(false);
      setIsSubmitting(false);
    }
  };

  const compartir = async () => {
    if (!recibo) return;
    try {
      const resultado = await compartirReciboWhatsApp(recibo, receiptBlob ?? undefined);
      if (resultado === "whatsapp") {
        toast({
          title: "Abriendo WhatsApp",
          description: "La imagen no se adjunta automáticamente en este navegador.",
          tone: "info",
        });
      }
    } catch {
      toast({
        title: "No pudimos abrir WhatsApp",
        description: "Probá de nuevo o descargá el comprobante.",
        tone: "error",
      });
    }
  };

  const descargar = async () => {
    if (!recibo) return;
    setDescargando(true);
    try {
      const blob = receiptBlob ?? (await generarImagenRecibo(recibo));
      if (!receiptBlob) setReceiptBlob(blob);
      await descargarRecibo(blob, recibo.comprobanteId);
    } catch (error) {
      console.error("[cobro] descarga del comprobante falló", error);
      setErrorRecibo(
        error instanceof Error ? error.message : "No pudimos generar el comprobante."
      );
      toast({
        title: "No pudimos generar el comprobante",
        description: "Intentá de nuevo en unos segundos.",
        tone: "error",
      });
    } finally {
      setDescargando(false);
    }
  };

  const footer = recibo || ventaAnulada ? undefined : (
    <div className="space-y-2">
      <Button
        type="submit"
        form={FORM_ID}
        variant="primary"
        fullWidth
        loading={isSubmitting}
        disabled={Boolean(errorMonto) || isSubmitting}
        iconLeft={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
        className="min-h-12"
      >
        {isSubmitting
          ? "Registrando"
          : `Registrar cobro de ${formatMoney(
              Number.isFinite(valorIngresado) ? valorIngresado : 0
            )}`}
      </Button>
      {demoraRegistro && isSubmitting ? (
        <p
          role="status"
          aria-live="polite"
          className="text-xs text-ink-2"
        >
          Pasaron más de 5 segundos y el registro sigue en curso. Seguimos
          esperando; no vuelvas a tocar “Registrar cobro”.
        </p>
      ) : null}
    </div>
  );

  return (
    <Sheet
      open
      onClose={onClose}
      title={recibo ? "Cobro registrado" : "Registrar cobro"}
      description={
        recibo
          ? `${clienteNombre} · cuota ${cuota.numero_cuota} de ${totalCuotas}`
          : `${clienteNombre} · cuota ${cuota.numero_cuota} de ${totalCuotas}`
      }
      size="md"
      footer={footer}
    >
      {recibo ? (
        <div className="space-y-5 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent">
            <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
          </div>

          <div className="space-y-1">
            <p className="amount text-display-sm tabular text-ink">
              {formatMoney(recibo.montoPagado)}
            </p>
            <p className="text-sm font-semibold text-accent">Cobro registrado</p>
            <p className="text-sm text-ink-3">
              {recibo.metodoPago === "efectivo" ? "En efectivo" : "Por transferencia"}
              {" · "}
              {new Intl.DateTimeFormat("es-AR", {
                day: "numeric",
                month: "long",
                hour: "2-digit",
                minute: "2-digit",
              }).format(
                recibo.fechaPago instanceof Date
                  ? recibo.fechaPago
                  : new Date(recibo.fechaPago)
              )}
            </p>
          </div>

          <div className="surface-flat surface-pad space-y-2 text-left">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-ink-2">Pagado ahora</span>
              <span className="tabular font-semibold text-ink">
                {formatMoney(recibo.montoPagado)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-ink-2">Saldo de esta cuota</span>
              <span
                className={
                  (recibo.saldoRestante ?? 0) > 0
                    ? "amount tabular text-h2 text-amber"
                    : "amount tabular text-h2 text-accent"
                }
              >
                {formatMoney(recibo.saldoRestante ?? 0)}
              </span>
            </div>
            {typeof recibo.saldoVentaTotal === "number" ? (
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-ink-2">Deuda del crédito</span>
                <span
                  className={
                    recibo.saldoVentaTotal > 0
                      ? "amount tabular text-h2 text-ink"
                      : "amount tabular text-h2 text-accent"
                  }
                >
                  {formatMoney(recibo.saldoVentaTotal)}
                </span>
              </div>
            ) : null}
            <p className="text-sm text-ink-3">
              {recibo.saldoVentaTotal === 0
                ? "Crédito saldado por completo."
                : (recibo.saldoRestante ?? 0) > 0
                  ? `Queda un saldo pendiente de ${formatMoney(
                      recibo.saldoRestante ?? 0
                    )}. Podés cobrarlo cuando quieras.`
                  : `Cuota ${cuota.numero_cuota} de ${totalCuotas} completa${
                      recibo.cuotas
                        ? ` · restan ${cuotasPendientes(recibo.cuotas).length} cuota${
                            cuotasPendientes(recibo.cuotas).length === 1 ? "" : "s"
                          }`
                        : ""
                    }.`}
            </p>
          </div>

          {cuota.clienteTelefono ? (
            <p className="flex items-center justify-center gap-1.5 text-sm text-ink-3">
              <Send className="h-4 w-4" aria-hidden="true" />
              Le podés mandar el comprobante a {clienteNombre}.
            </p>
          ) : null}

          {generandoRecibo ? (
            <p className="text-sm text-ink-3" role="status">
              Preparando el comprobante…
            </p>
          ) : null}

          {errorRecibo && !generandoRecibo ? (
            <p className="text-sm text-danger" role="alert">
              No se pudo generar la imagen: {errorRecibo}. Podés enviar el texto del comprobante por
              WhatsApp o reintentar con “Descargar comprobante”.
            </p>
          ) : null}

          <div className="space-y-2 pt-1">
            <Button
              variant="primary"
              fullWidth
              onClick={compartir}
              iconLeft={<MessageCircle className="h-4 w-4" aria-hidden="true" />}
              className="min-h-12"
            >
              Enviar por WhatsApp
            </Button>
            <Button
              variant="outline"
              fullWidth
              onClick={descargar}
              loading={descargando}
              iconLeft={<Download className="h-4 w-4" aria-hidden="true" />}
              className="min-h-11"
            >
              {descargando ? "Preparando" : "Descargar comprobante"}
            </Button>
            <Button
              variant="ghost"
              fullWidth
              onClick={onClose}
              className="min-h-11 text-ink-3"
            >
              Cerrar
            </Button>
          </div>
        </div>
      ) : ventaAnulada ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="rounded-lg border border-amber/40 bg-amber-soft/40 px-3 py-2.5 text-sm text-ink-2"
          >
            <p className="font-semibold text-ink">
              {cuota.estadoVenta === "devuelta"
                ? "Venta devuelta"
                : "Venta cancelada"}
            </p>
            <p className="mt-1">
              Esta cuota quedó sin efecto: no se puede registrar un cobro sobre
              una venta{" "}
              {cuota.estadoVenta === "devuelta" ? "devuelta" : "cancelada"}.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            fullWidth
            onClick={onClose}
            className="min-h-11"
          >
            Cerrar
          </Button>
        </div>
      ) : (
        <form id={FORM_ID} onSubmit={confirmar} className="space-y-5" noValidate>
          <div className="surface-flat surface-pad flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Cuota {cuota.numero_cuota} de {totalCuotas}</p>
              <p className="mt-1 text-sm text-ink-2">{cuota.productoNombre}</p>
              <p className="mt-2 text-sm text-ink-3">{vencimiento.label}</p>
            </div>
            <Badge
              tone={
                vencimiento.tone === "overdue"
                  ? "danger"
                  : vencimiento.tone === "today"
                    ? "amber"
                    : "neutral"
              }
              stamp
              tilt={vencimiento.tone === "overdue" || vencimiento.tone === "today"}
            >
              {vencimiento.tone === "overdue"
                ? "Vencida"
                : vencimiento.tone === "today"
                  ? "Vence hoy"
                  : "Próxima"}
            </Badge>
          </div>

          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm text-ink-2">Saldo de la cuota</p>
            <p className="amount tabular text-h2 text-ink">{formatMoney(saldo)}</p>
          </div>

          <div className="space-y-2">
            <Field
              label="Monto que recibís"
              htmlFor="cobro-monto"
              error={errorMonto}
              hint={
                !errorMonto && valorIngresado !== saldo && valorIngresado > 0
                  ? `Quedarían ${formatMoney(saldoPendienteTrasPago)} pendientes.`
                  : undefined
              }
            >
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-ink-3"
                >
                  $
                </span>
                <Input
                  id="cobro-monto"
                  name="monto"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={monto}
                  onChange={(event) => setMonto(event.target.value)}
                  aria-invalid={Boolean(errorMonto)}
                  data-sheet-autofocus
                  className="min-h-12 pl-7 text-lg font-semibold tabular"
                  autoFocus
                />
              </div>
            </Field>

            <div className="flex flex-wrap gap-2">
              {sugerencias.map((sugerencia) => (
                <Button
                  key={sugerencia.label}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMonto(String(sugerencia.valor))}
                  className="min-h-11"
                >
                  {sugerencia.label} · {formatMoney(sugerencia.valor)}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="eyebrow" id="cobro-metodo-label">
              Cómo pagó
            </p>
            <div
              role="radiogroup"
              aria-labelledby="cobro-metodo-label"
              className="grid grid-cols-2 gap-2"
            >
              <MetodoBoton
                activo={metodoPago === "efectivo"}
                onClick={() => setMetodoPago("efectivo")}
                icono={<Banknote className="h-4 w-4" aria-hidden="true" />}
                label="Efectivo"
              />
              <MetodoBoton
                activo={metodoPago === "transferencia"}
                onClick={() => setMetodoPago("transferencia")}
                icono={<Smartphone className="h-4 w-4" aria-hidden="true" />}
                label="Transferencia"
              />
            </div>
          </div>

          {errorRegistro ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {errorRegistro}
            </p>
          ) : null}
        </form>
      )}
    </Sheet>
  );
}

function MetodoBoton({
  activo,
  onClick,
  icono,
  label,
}: {
  activo: boolean;
  onClick: () => void;
  icono: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={activo}
      onClick={onClick}
      className={`focus-ring flex min-h-12 items-center justify-center gap-2 rounded-md border px-3 text-sm font-semibold transition-colors duration-150 ${
        activo
          ? "border-accent bg-accent-soft text-accent-ink"
          : "border-line bg-surface text-ink-2 hover:bg-surface-2"
      }`}
    >
      {icono}
      {label}
    </button>
  );
}

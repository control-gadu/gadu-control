"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Clock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useReservasEncargo } from "@/hooks/useReservasEncargo";
import {
  PLAZO_RESERVA_MAX_HORAS,
  PLAZO_RESERVA_MIN_HORAS,
  calcularVencimiento,
  normalizarPlazoHoras,
  type ReservaEncargo,
} from "@/lib/reservaEncargo";
import { cn } from "@/lib/utils";

export interface ReservaEncargoModalProps {
  open: boolean;
  onClose: () => void;
  /** Producto a reservar. Si es null el modal no se muestra. */
  producto: { id: string; nombre: string } | null;
  /** Negocio activo (multi-tenant). Opcional para el esqueleto local. */
  negocioId?: string | null;
  /** Stock visible ya calculado (stock real - reservas vigentes). */
  stockVisibleActual?: number | null;
  /** Se llama con la reserva recién creada. */
  onReservada?: (reserva: ReservaEncargo) => void;
}

type OpcionPlazo = "5" | "10" | "personalizado";

const OPCIONES_PLAZO: readonly { valor: OpcionPlazo; label: string }[] = [
  { valor: "5", label: "5h" },
  { valor: "10", label: "10h" },
  { valor: "personalizado", label: "Personalizado" },
];

const ID_PREFIJO = "reserva-encargo";

function formatearFecha(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return fecha.toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Modal "Reservar por encargo".
 *
 * Crea una reserva local-first con el plazo elegido (5h, 10h o personalizado)
 * y avisa del vencimiento automático. No modifica `stock_actual`: el descuento
 * del stock visible se calcula con `stockVisible()` a partir de las reservas
 * vigentes. El botón "Reservar" es el submit del formulario.
 */
export function ReservaEncargoModal({
  open,
  onClose,
  producto,
  negocioId = null,
  stockVisibleActual = null,
  onReservada,
}: ReservaEncargoModalProps) {
  const { toast } = useToast();
  const { crearReserva } = useReservasEncargo();

  const [plazo, setPlazo] = useState<OpcionPlazo>("5");
  const [horasPersonalizadas, setHorasPersonalizadas] = useState("24");
  const [cantidad, setCantidad] = useState("1");
  const [cliente, setCliente] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  // Cada apertura arranca limpia (y vuelve al plazo por defecto de 5h).
  useEffect(() => {
    if (!open) return;
    setPlazo("5");
    setHorasPersonalizadas("24");
    setCantidad("1");
    setCliente("");
    setError("");
    setGuardando(false);
  }, [open, producto?.id]);

  const plazoHoras = useMemo<number | null>(() => {
    if (plazo === "personalizado") {
      return normalizarPlazoHoras(horasPersonalizadas);
    }
    return Number(plazo);
  }, [plazo, horasPersonalizadas]);

  const vencimiento = useMemo(() => {
    if (plazoHoras === null) return null;
    return calcularVencimiento(Date.now(), plazoHoras);
  }, [plazoHoras]);

  const cerrar = () => {
    if (guardando) return;
    onClose();
  };

  const enviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!producto || guardando) return;

    if (plazoHoras === null) {
      setError(
        `Escribí un plazo entero entre ${PLAZO_RESERVA_MIN_HORAS} y ${PLAZO_RESERVA_MAX_HORAS} horas.`,
      );
      return;
    }

    const cantidadNumero = Math.trunc(Number(cantidad.replace(",", ".")));
    if (!Number.isFinite(cantidadNumero) || cantidadNumero < 1) {
      setError("La cantidad a reservar tiene que ser un número entero mayor a cero.");
      return;
    }

    setError("");
    setGuardando(true);
    try {
      const reserva = await crearReserva({
        producto_id: producto.id,
        cantidad: cantidadNumero,
        plazo_horas: plazoHoras,
        negocio_id: negocioId,
        cliente_nombre: cliente.trim() || null,
      });

      toast({
        title: "Reserva por encargo creada",
        description: `El producto queda reservado hasta el ${formatearFecha(reserva.vence_en)}. Se libera solo si vence.`,
        tone: "success",
      });
      onReservada?.(reserva);
      onClose();
    } catch (fallo) {
      setError(
        fallo instanceof Error && fallo.message
          ? fallo.message
          : "No pudimos crear la reserva. Probá de nuevo.",
      );
    } finally {
      setGuardando(false);
    }
  };

  if (!producto) return null;

  return (
    <Sheet
      open={open}
      onClose={cerrar}
      title="Reservar por encargo"
      description="El producto sale del catálogo público mientras la reserva está vigente. Si no se convierte en venta, se libera automáticamente al vencer el plazo."
      size="md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={cerrar} disabled={guardando}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="form-reserva-encargo"
            loading={guardando}
          >
            {guardando ? "Reservando…" : "Reservar"}
          </Button>
        </div>
      }
    >
      <form
        id="form-reserva-encargo"
        onSubmit={(evento) => void enviar(evento)}
        className="space-y-4"
      >
        <div className="flex items-start gap-3 rounded-md border border-line bg-surface-2/50 px-3 py-3">
          <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-accent/30 bg-surface text-accent">
            <Clock aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-ink">{producto.nombre}</p>
            <p className="mt-0.5 text-xs text-ink-3">
              {stockVisibleActual !== null
                ? `Stock visible: ${Math.max(0, Math.trunc(stockVisibleActual))}`
                : "La reserva no modifica el stock real."}
            </p>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink-2">
            Plazo de la reserva
          </legend>
          <div
            role="radiogroup"
            aria-label="Plazo de la reserva"
            className="grid grid-cols-3 gap-2"
          >
            {OPCIONES_PLAZO.map((opcion) => {
              const activo = plazo === opcion.valor;
              return (
                <button
                  key={opcion.valor}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  onClick={() => {
                    setPlazo(opcion.valor);
                    setError("");
                  }}
                  className={cn(
                    "focus-ring min-h-10 rounded-md border px-2 text-sm font-semibold transition-colors",
                    activo
                      ? "border-accent bg-accent-soft/60 text-accent"
                      : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
                  )}
                >
                  {opcion.label}
                </button>
              );
            })}
          </div>
          {plazo === "personalizado" ? (
            <Field
              label="Horas de la reserva"
              htmlFor={`${ID_PREFIJO}-horas`}
              hint={`Entre ${PLAZO_RESERVA_MIN_HORAS} y ${PLAZO_RESERVA_MAX_HORAS} horas.`}
            >
              <Input
                id={`${ID_PREFIJO}-horas`}
                type="number"
                min={PLAZO_RESERVA_MIN_HORAS}
                max={PLAZO_RESERVA_MAX_HORAS}
                step={1}
                inputMode="numeric"
                value={horasPersonalizadas}
                onChange={(evento) => {
                  setHorasPersonalizadas(evento.target.value);
                  setError("");
                }}
                placeholder="Ej. 24"
              />
            </Field>
          ) : null}
          {vencimiento ? (
            <p className="text-xs text-ink-3">
              La reserva vence el {formatearFecha(vencimiento)}.
            </p>
          ) : (
            <p className="text-xs font-medium text-danger">
              El plazo personalizado no es válido.
            </p>
          )}
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cantidad" htmlFor={`${ID_PREFIJO}-cantidad`}>
            <Input
              id={`${ID_PREFIJO}-cantidad`}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={cantidad}
              onChange={(evento) => {
                setCantidad(evento.target.value);
                setError("");
              }}
            />
          </Field>
          <Field
            label="A nombre de (opcional)"
            htmlFor={`${ID_PREFIJO}-cliente`}
          >
            <Input
              id={`${ID_PREFIJO}-cliente`}
              value={cliente}
              onChange={(evento) => setCliente(evento.target.value)}
              maxLength={80}
              placeholder="Ej. Ana Pérez"
              autoComplete="off"
            />
          </Field>
        </div>

        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}

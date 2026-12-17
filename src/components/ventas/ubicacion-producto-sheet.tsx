"use client";

import { useEffect, useState, type FormEvent } from "react";
import { MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { actualizarUbicacionProductoLocal } from "@/hooks/useData";
import {
  UBICACION_PRODUCTO_MAX_LONGITUD,
  normalizarUbicacionProducto,
} from "@/lib/ubicacionProducto";

export interface UbicacionProductoSheetProps {
  open: boolean;
  onClose: () => void;
  /** Producto a editar. Si es null el sheet no se muestra. */
  producto: { id: string; nombre: string; ubicacion?: string | null } | null;
  /** Se llama con la ubicación normalizada ya guardada (null = sin ubicación). */
  onGuardada?: (ubicacion: string | null) => void;
}

const ID_FORM = "form-ubicacion-producto";
const ID_INPUT = "ubicacion-producto";

/**
 * Sheet liviano para asignar o editar la ubicación/almacén interno de un
 * producto. Usa el updater dedicado `actualizarUbicacionProductoLocal()` para
 * no depender de los formularios viejos de producto (que no mandan `ubicacion`)
 * y para conservar el resto de los campos.
 */
export function UbicacionProductoSheet({
  open,
  onClose,
  producto,
  onGuardada,
}: UbicacionProductoSheetProps) {
  const { toast } = useToast();
  const [texto, setTexto] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTexto(producto?.ubicacion ?? "");
    setError("");
    setGuardando(false);
  }, [open, producto?.id, producto?.ubicacion]);

  const cerrar = () => {
    if (guardando) return;
    onClose();
  };

  const enviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!producto || guardando) return;

    if (texto.trim().length > UBICACION_PRODUCTO_MAX_LONGITUD) {
      setError(
        `La ubicación puede tener hasta ${UBICACION_PRODUCTO_MAX_LONGITUD} caracteres.`,
      );
      return;
    }

    setError("");
    setGuardando(true);
    try {
      const actualizado = await actualizarUbicacionProductoLocal(
        producto.id,
        texto,
      );
      const ubicacionGuardada = actualizado.ubicacion ?? null;
      toast({
        title: ubicacionGuardada ? "Ubicación guardada" : "Ubicación quitada",
        description: ubicacionGuardada
          ? `${producto.nombre}: ${ubicacionGuardada}`
          : `${producto.nombre} quedó sin ubicación registrada.`,
        tone: "success",
      });
      onGuardada?.(ubicacionGuardada);
      onClose();
    } catch (fallo) {
      setError(
        fallo instanceof Error && fallo.message
          ? fallo.message
          : "No pudimos guardar la ubicación. Probá de nuevo.",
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
      title="Ubicación del producto"
      description="Dónde está guardado: local, depósito, estante o en manos de una revendedora."
      size="sm"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={cerrar} disabled={guardando}>
            Cancelar
          </Button>
          <Button type="submit" form={ID_FORM} loading={guardando}>
            {guardando ? "Guardando…" : "Guardar ubicación"}
          </Button>
        </div>
      }
    >
      <form
        id={ID_FORM}
        onSubmit={(evento) => void enviar(evento)}
        className="space-y-4"
      >
        <div className="flex items-start gap-3 rounded-md border border-line bg-surface-2/50 px-3 py-3">
          <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-accent/30 bg-surface text-accent">
            <MapPin aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-ink">{producto.nombre}</p>
            <p className="mt-0.5 text-xs text-ink-3">
              Ubicación actual:{" "}
              {producto.ubicacion?.trim()
                ? producto.ubicacion
                : "sin ubicación registrada"}
            </p>
          </div>
        </div>

        <Field
          label="Ubicación / almacén"
          htmlFor={ID_INPUT}
          hint={`Ej.: “Local · Estante A2” o “Depósito”. Hasta ${UBICACION_PRODUCTO_MAX_LONGITUD} caracteres. Dejalo vacío para quitar la ubicación.`}
          error={error}
        >
          <Input
            id={ID_INPUT}
            value={texto}
            onChange={(evento) => {
              setTexto(evento.target.value);
              if (error) setError("");
            }}
            maxLength={UBICACION_PRODUCTO_MAX_LONGITUD}
            placeholder="Ej.: Local · Estante A2"
            autoComplete="off"
            disabled={guardando}
          />
        </Field>

        <p className="text-xs text-ink-3">
          Se guarda como dato interno del negocio; no se muestra en el catálogo
          público.
        </p>
      </form>
    </Sheet>
  );
}

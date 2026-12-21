"use client";

import { Field, Input } from "@/components/ui/input";
import type { DatosComprador } from "@/lib/comprador";
import { cn } from "@/lib/utils";

export interface DatosCompradorCamposProps {
  value: DatosComprador;
  onChange: (campo: keyof DatosComprador, valor: string) => void;
  /** Prefijo para ids únicos si hay más de un formulario en la página. */
  idPrefix: string;
  className?: string;
}

/**
 * Datos opcionales del comprador que viajan en el mensaje de WhatsApp.
 *
 * No se guardan en el catálogo ni en Supabase: el mensaje es el único canal
 * para que el vendedor los vea y los pase a Clientes al cargar la venta.
 */
export function DatosCompradorCampos({
  value,
  onChange,
  idPrefix,
  className,
}: DatosCompradorCamposProps) {
  const id = (campo: keyof DatosComprador) => `${idPrefix}-comprador-${campo}`;

  return (
    <div
      className={cn(
        "space-y-3 rounded-lg border border-line bg-surface-2/40 p-3",
        className,
      )}
    >
      <div>
        <p className="text-sm font-semibold text-ink">Tus datos para la venta</p>
        <p className="mt-0.5 text-xs text-ink-3">
          Opcionales. Viajan en el mensaje de WhatsApp para que el negocio
          pueda registrarte y preparar la venta.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre" htmlFor={id("nombre")}>
          <Input
            id={id("nombre")}
            name="nombre-comprador"
            value={value.nombre}
            onChange={(evento) => onChange("nombre", evento.target.value)}
            maxLength={60}
            autoComplete="given-name"
            placeholder="Nombre"
          />
        </Field>
        <Field label="Apellido" htmlFor={id("apellido")}>
          <Input
            id={id("apellido")}
            name="apellido-comprador"
            value={value.apellido}
            onChange={(evento) => onChange("apellido", evento.target.value)}
            maxLength={60}
            autoComplete="family-name"
            placeholder="Apellido"
          />
        </Field>
        <Field
          label="WhatsApp"
          htmlFor={id("whatsapp")}
          className="sm:col-span-2"
        >
          <Input
            id={id("whatsapp")}
            name="whatsapp-comprador"
            value={value.whatsapp}
            onChange={(evento) => onChange("whatsapp", evento.target.value)}
            maxLength={30}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="WhatsApp con código de área"
          />
        </Field>
      </div>
    </div>
  );
}

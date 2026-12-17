"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { esCeroMonto, normalizarMontoEnEdicion } from "@/lib/monto";

export interface MontoInputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Valor controlado como string (mantiene decimales en curso). */
  value: string;
  /** Handler que recibe el valor ya normalizado (sin ceros a la izquierda). */
  onValueChange: (valor: string) => void;
  /** Si true, selecciona todo el texto al enfocar cuando el valor es cero. */
  selectOnZeroFocus?: boolean;
}

/**
 * Input opt-in para montos.
 *
 * - No usa `Number` en cada tecla: preserva decimales en curso.
 * - Normaliza ceros a la izquierda del entero al escribir (onChange), también
 *   con signo ("-050" → "-50"), y permite vaciar el campo (no fuerza "0").
 * - Si `selectOnZeroFocus` y el valor actual es cero ("0", "0.00", "-0", ...),
 *   selecciona todo al enfocar para que la primera tecla reemplace el cero.
 * - No limpia el valor en `onFocus`; sólo selecciona.
 * - Respeta `type`, `inputMode`, `min`, `step`, `required`, `disabled`,
 *   `readOnly` y demás props del `<input>` nativo (el llamador decide el tipo).
 */
export const MontoInput = React.forwardRef<HTMLInputElement, MontoInputProps>(
  function MontoInput(
    {
      value,
      onValueChange,
      selectOnZeroFocus = true,
      className,
      onFocus,
      onBlur,
      onChange,
      ...props
    },
    ref,
  ) {
    const seleccionTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );

    const limpiarSeleccionPendiente = React.useCallback(() => {
      if (seleccionTimerRef.current !== null) {
        clearTimeout(seleccionTimerRef.current);
        seleccionTimerRef.current = null;
      }
    }, []);

    // Si el componente se desmonta con el timer pendiente, no debe ejecutarse.
    React.useEffect(() => limpiarSeleccionPendiente, [limpiarSeleccionPendiente]);

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const raw = event.target.value;
      const normalizado = normalizarMontoEnEdicion(raw);
      onValueChange(normalizado);
      // Si ya escribió un valor distinto de cero, una selección diferida
      // pendiente ya no corresponde: podría pisar el cursor.
      if (!esCeroMonto(normalizado)) limpiarSeleccionPendiente();
      // También invocamos el onChange original si existe (para compatibilidad).
      if (onChange) {
        // Simulamos un evento con el valor normalizado.
        const syntheticEvent = {
          ...event,
          target: { ...event.target, value: normalizado },
          currentTarget: { ...event.currentTarget, value: normalizado },
        } as React.ChangeEvent<HTMLInputElement>;
        onChange(syntheticEvent);
      }
    };

    const handleFocus = (event: React.FocusEvent<HTMLInputElement>) => {
      const el = event.currentTarget;
      if (selectOnZeroFocus && esCeroMonto(value)) {
        // El valor ya está en el DOM cuando llega el focus: seleccionamos ya.
        el.select();
        limpiarSeleccionPendiente();
        // Reintento en el próximo tick por navegadores que colapsan la
        // selección con el mouseup del clic. Los guards evitan tocar el
        // cursor si el usuario ya escribió o si el input perdió el foco.
        seleccionTimerRef.current = setTimeout(() => {
          seleccionTimerRef.current = null;
          if (document.activeElement === el && esCeroMonto(el.value)) {
            el.select();
          }
        }, 0);
      }
      if (onFocus) onFocus(event);
    };

    const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
      limpiarSeleccionPendiente();
      if (onBlur) onBlur(event);
    };

    return (
      <Input
        ref={ref}
        value={value}
        onChange={handleChange}
        onFocus={handleFocus}
        onBlur={handleBlur}
        className={cn("tabular", className)}
        {...props}
      />
    );
  },
);

MontoInput.displayName = "MontoInput";

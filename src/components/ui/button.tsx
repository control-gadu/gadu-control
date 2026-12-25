import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Botón del sistema "Libreta".
 * Alturas mínimas de 44px en móvil, radios de control (md) y un único acento.
 * `type` es "button" por defecto para que un botón dentro de un formulario nunca
 * envíe nada por accidente: el envío se declara explícitamente.
 */
const buttonVariants = cva(
  [
    "focus-ring relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md border font-semibold",
    "transition-[background-color,border-color,color,box-shadow,opacity] duration-[var(--dur)] ease-paper",
    "disabled:pointer-events-none disabled:opacity-50",
  ],
  {
    variants: {
      // El tamaño va antes que el color a propósito: `cn` (tailwind-merge)
      // resuelve los `text-*` en orden, y así el color del variant sobrevive
      // a los tamaños de fuente (`text-sm` / `text-body`).
      size: {
        sm: "min-h-[44px] px-3 text-sm",
        md: "min-h-[44px] px-4 text-body",
        lg: "min-h-[52px] px-6 text-body",
        icon: "h-11 w-11 p-0",
      },
      variant: {
        primary:
          "border-transparent bg-accent text-surface hover:bg-accent-ink active:bg-accent-ink",
        secondary:
          "border-line bg-surface-2 text-ink hover:border-line-strong hover:bg-line/60",
        outline:
          "border-line-strong bg-transparent text-ink hover:border-ink-3 hover:bg-surface-2/70",
        ghost:
          "border-transparent bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
        danger:
          "border-transparent bg-danger text-surface hover:bg-danger/90 active:bg-danger/90",
        success:
          "border-success/40 bg-success-soft text-success hover:border-success/60 hover:bg-success-soft/80",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** Muestra el indicador de carga y deshabilita el botón. */
  loading?: boolean;
  fullWidth?: boolean;
  iconLeft?: React.ReactNode;
  iconRight?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      className,
      variant,
      size,
      loading = false,
      fullWidth = false,
      iconLeft,
      iconRight,
      children,
      disabled,
      type = "button",
      ...props
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        data-soporte-accion=""
        aria-busy={loading || undefined}
        disabled={disabled || loading}
        className={cn(
          buttonVariants({ variant, size }),
          fullWidth && "w-full",
          className,
        )}
        {...props}
      >
        {loading ? (
          <LoaderCircle aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />
        ) : (
          iconLeft
        )}
        {children}
        {!loading && iconRight}
      </button>
    );
  },
);

Button.displayName = "Button";

export { buttonVariants };

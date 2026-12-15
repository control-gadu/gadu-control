import { MARCA } from "@/lib/marca";
import { cn } from "@/lib/utils";

export interface LogoGaduProps {
  /** Clases de tamaño (alto). El ancho sigue la proporción 1:1. */
  className?: string;
  /** Texto accesible. Vacío = decorativo. */
  alt?: string;
  /**
   * Fondo sobre el que se apoya el isotipo. `auto` (default) sigue el tema
   * activo; en `.dark` agrega un chip claro para que el azul no se pierda.
   * `noche` fuerza ese chip en fondos oscuros propios (ej. sidebar).
   * `dia` deja el isotipo transparente.
   */
  variant?: "auto" | "dia" | "noche";
}

/**
 * Isotipo de GADU Control.
 *
 * Un solo PNG 1:1 compartido por Día y Noche. El contraste se resuelve con
 * CSS, sin estado ni parpadeo: en modo noche el azul petróleo del isotipo
 * necesita un fondo claro, así que se envuelve en un chip crema.
 */
export function LogoGadu({
  className,
  alt = MARCA.nombre,
  variant = "auto",
}: LogoGaduProps) {
  return (
    <span
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      className={cn(
        "inline-flex items-center justify-center",
        variant === "auto" && "dark:rounded-xl dark:bg-[#F4F1E9] dark:p-1",
        variant === "noche" && "rounded-xl bg-[#F4F1E9] p-1",
        className,
      )}
    >
      <img
        src={MARCA.logo}
        alt=""
        aria-hidden="true"
        decoding="async"
        className="h-full w-auto max-w-none object-contain"
      />
    </span>
  );
}

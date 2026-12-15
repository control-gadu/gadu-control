import { LoaderCircle } from "lucide-react";

import { MARCA } from "@/lib/marca";
import { cn } from "@/lib/utils";
import { LogoGadu } from "./logo-gadu";

export interface MarcaAperturaProps {
  className?: string;
}

/**
 * Bloque de apertura: logo del tema activo + nombre de la marca + indicador de
 * carga.
 *
 * Lo comparten las tres pantallas que ve la persona al abrir la app —
 * verificación de sesión (`AuthGate`), intro de marca (`IntroSplash`) y carga
 * de rutas (`app/loading.tsx`)— para que pasar de una a otra no cambie la
 * composición ni provoque un salto visible.
 *
 * Día/Noche lo resuelve `LogoGadu` por CSS con la clase `.dark` de `<html>`
 * (la aplica el script anti-flash): sin estado, sin parpadeo y sin desajuste
 * de hidratación. El texto usa `--ink` / `--ink-2`, así que también sigue la
 * paleta activa, y el aro usa `--accent` (AA sobre papel y superficie en los
 * dos modos).
 *
 * El indicador es puramente visual (`aria-hidden`): los tres contenedores que
 * lo montan ya son `role="status"` con su propio `aria-label`, así que no se
 * duplica el anuncio para lectores de pantalla. No hace consultas, timers ni
 * polling: la animación es CSS (`animate-spin`, desactivada con
 * `prefers-reduced-motion`).
 */
export function MarcaApertura({ className }: MarcaAperturaProps) {
  return (
    <div
      className={cn(
        "flex w-full max-w-[min(22rem,88vw)] flex-col items-center justify-center gap-3 px-4 text-center",
        className,
      )}
    >
      <LogoGadu alt="" className="h-20 w-auto sm:h-24" />
      <p className="font-display text-lg font-semibold leading-tight tracking-tight text-ink text-balance sm:text-xl">
        {MARCA.nombre}
      </p>
      <p
        aria-hidden="true"
        className="inline-flex items-center gap-2 text-sm font-medium text-ink-2"
      >
        <LoaderCircle
          className="h-4 w-4 shrink-0 animate-spin text-accent motion-reduce:animate-none"
          strokeWidth={2}
          aria-hidden="true"
        />
        <span>Cargando…</span>
      </p>
    </div>
  );
}

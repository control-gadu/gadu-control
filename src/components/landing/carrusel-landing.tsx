"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

export interface CarruselLandingProps {
  children: ReactNode;
  /** Nombre accesible del carrusel. */
  label: string;
  className?: string;
  /** Avance automático seguro; por defecto encendido. */
  autoPlay?: boolean;
  /** Intervalo entre avances. */
  autoPlayMs?: number;
  /** Pausa externa (por ejemplo, mientras un visor está abierto). */
  paused?: boolean;
}

/** Detecta `prefers-reduced-motion` sin causar diferencias de hidratación. */
function useReducedMotion(): boolean {
  const [reducido, setReducido] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const consulta = window.matchMedia("(prefers-reduced-motion: reduce)");
    const actualizar = () => setReducido(consulta.matches);
    actualizar();
    consulta.addEventListener?.("change", actualizar);
    return () => consulta.removeEventListener?.("change", actualizar);
  }, []);

  return reducido;
}

/**
 * Carrusel horizontal liviano (scroll-snap) para la landing.
 *
 * No usa librerías: el contenedor scrollea con gesto/trackpad y las flechas
 * avanzan un card. Los botones se deshabilitan en los extremos.
 *
 * Autoplay: avanza y vuelve al inicio; se pausa con hover, foco, pointerdown,
 * visor abierto, pestaña oculta o `prefers-reduced-motion`.
 */
export function CarruselLanding({
  children,
  label,
  className,
  autoPlay = true,
  autoPlayMs = 4_500,
  paused = false,
}: CarruselLandingProps) {
  const pista = useRef<HTMLDivElement>(null);
  const [puedeIzq, setPuedeIzq] = useState(false);
  const [puedeDer, setPuedeDer] = useState(false);
  const [hover, setHover] = useState(false);
  const [focoDentro, setFocoDentro] = useState(false);
  const [pointerDown, setPointerDown] = useState(false);
  const reducido = useReducedMotion();

  const actualizar = useCallback(() => {
    const el = pista.current;
    if (!el) return;
    setPuedeIzq(el.scrollLeft > 4);
    setPuedeDer(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    actualizar();
    const el = pista.current;
    if (!el) return;

    el.addEventListener("scroll", actualizar, { passive: true });
    const observador =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(actualizar)
        : null;
    observador?.observe(el);

    return () => {
      el.removeEventListener("scroll", actualizar);
      observador?.disconnect();
    };
  }, [actualizar]);

  const mover = useCallback((direccion: -1 | 1) => {
    const el = pista.current;
    if (!el) return;
    const primerCard = el.firstElementChild as HTMLElement | null;
    const ancho = primerCard?.getBoundingClientRect().width ?? el.clientWidth * 0.8;
    el.scrollBy({ left: direccion * (ancho + 12), behavior: "smooth" });
  }, []);

  const avanzar = useCallback(() => {
    const el = pista.current;
    if (!el) return;
    const alFinal = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
    if (alFinal) {
      el.scrollTo({ left: 0, behavior: "smooth" });
      return;
    }
    mover(1);
  }, [mover]);

  const hayDesborde = puedeIzq || puedeDer;
  const pausado =
    paused || hover || focoDentro || pointerDown || reducido;

  useEffect(() => {
    if (!autoPlay || pausado || !hayDesborde || autoPlayMs <= 0) return;
    const temporizador = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      avanzar();
    }, autoPlayMs);
    return () => window.clearInterval(temporizador);
  }, [autoPlay, autoPlayMs, avanzar, hayDesborde, pausado]);

  return (
    <div
      className={cn("relative min-w-0", className)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocusCapture={() => setFocoDentro(true)}
      onBlurCapture={(evento) => {
        if (!evento.currentTarget.contains(evento.relatedTarget as Node | null)) {
          setFocoDentro(false);
        }
      }}
      onPointerDown={() => setPointerDown(true)}
      onPointerUp={() => setPointerDown(false)}
      onPointerCancel={() => setPointerDown(false)}
      onPointerLeave={() => setPointerDown(false)}
    >
      <div className="mb-2 flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => mover(-1)}
          disabled={!puedeIzq}
          aria-label={`${label}: anterior`}
          className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface text-ink-2 transition-colors hover:bg-surface-2 disabled:opacity-35"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => mover(1)}
          disabled={!puedeDer}
          aria-label={`${label}: siguiente`}
          className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface text-ink-2 transition-colors hover:bg-surface-2 disabled:opacity-35"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div
        ref={pista}
        role="region"
        aria-label={label}
        tabIndex={0}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>
    </div>
  );
}

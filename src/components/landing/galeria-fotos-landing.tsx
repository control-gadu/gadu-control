"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

import { CarruselLanding } from "@/components/landing/carrusel-landing";
import type { LandingPublica } from "@/lib/landing";
import { cn } from "@/lib/utils";

type FotoGaleria = LandingPublica["galeria"][number];

interface GaleriaFotosLandingProps {
  items: readonly FotoGaleria[];
}

/**
 * Galería libre de la landing: carrusel + visor ampliado.
 *
 * El visor muestra la foto completa con `object-contain` (sin recortes). El
 * carrusel se pausa mientras el visor está abierto y se cierra con el botón,
 * Escape, clic fuera o navegación con flechas.
 */
export function GaleriaFotosLanding({ items }: GaleriaFotosLandingProps) {
  const [abierta, setAbierta] = useState<number | null>(null);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const focoPrevio = useRef<HTMLElement | null>(null);
  const total = items.length;
  const abierto = abierta !== null;
  const foto = abierta !== null ? items[abierta] : null;

  const moverFoto = useCallback(
    (delta: number) => {
      setAbierta((actual) => {
        if (actual === null || total <= 1) return actual;
        return (actual + delta + total) % total;
      });
    },
    [total],
  );

  useEffect(() => {
    if (!abierto) return;
    focoPrevio.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const desbordePrevio = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const enfocar = window.setTimeout(() => cerrarRef.current?.focus(), 0);

    return () => {
      window.clearTimeout(enfocar);
      document.body.style.overflow = desbordePrevio;
      focoPrevio.current?.focus();
      focoPrevio.current = null;
    };
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        evento.preventDefault();
        setAbierta(null);
      } else if (evento.key === "ArrowLeft") {
        evento.preventDefault();
        moverFoto(-1);
      } else if (evento.key === "ArrowRight") {
        evento.preventDefault();
        moverFoto(1);
      }
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [abierto, moverFoto]);

  return (
    <>
      <CarruselLanding
        label="Galería del comercio"
        className="mt-5"
        autoPlayMs={5_000}
        paused={abierto}
      >
        {items.map((item, indice) => (
          <article
            key={item.id}
            className="w-[80%] shrink-0 snap-start overflow-hidden rounded-lg border border-line bg-surface sm:w-[46%] lg:w-[32%]"
          >
            <button
              type="button"
              onClick={() => setAbierta(indice)}
              aria-label={`Ampliar foto: ${item.titulo || "Foto del comercio"}`}
              className="focus-ring relative block w-full bg-surface-2"
            >
              <span className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.imagenUrl}
                  alt={item.titulo || "Foto del comercio"}
                  loading="lazy"
                  className="h-full w-full object-contain"
                />
              </span>
              <span className="pointer-events-none absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-4-4M11 8v6M8 11h6" />
                </svg>
              </span>
            </button>
            {item.titulo || item.descripcion ? (
              <div className="space-y-1 p-3">
                {item.titulo ? (
                  <h3 className="break-words font-semibold text-ink">
                    {item.titulo}
                  </h3>
                ) : null}
                {item.descripcion ? (
                  <p className="break-words text-sm leading-relaxed text-ink-2">
                    {item.descripcion}
                  </p>
                ) : null}
              </div>
            ) : null}
          </article>
        ))}
      </CarruselLanding>

      {abierto && foto ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visor de fotos"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/95 p-3 sm:p-8"
          onClick={(evento) => {
            if (evento.target === evento.currentTarget) setAbierta(null);
          }}
        >
          <button
            ref={cerrarRef}
            type="button"
            onClick={() => setAbierta(null)}
            aria-label="Cerrar visor de fotos"
            className="focus-ring absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 sm:right-5 sm:top-5"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>

          {total > 1 ? (
            <>
              <button
                type="button"
                onClick={() => moverFoto(-1)}
                aria-label="Foto anterior"
                className="focus-ring absolute left-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 sm:left-5"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => moverFoto(1)}
                aria-label="Foto siguiente"
                className="focus-ring absolute right-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 sm:right-5"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </>
          ) : null}

          <div
            className="flex max-h-full w-full max-w-6xl flex-col items-center gap-3"
            onClick={(evento) => evento.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={foto.imagenUrl}
              alt={foto.titulo || "Foto del comercio"}
              className={cn(
                "max-h-[78vh] w-auto max-w-full rounded-md object-contain shadow-2xl",
              )}
            />
            {foto.titulo || foto.descripcion ? (
              <div className="max-w-2xl rounded-lg bg-black/55 px-4 py-2 text-center text-white">
                {foto.titulo ? (
                  <p className="font-semibold">{foto.titulo}</p>
                ) : null}
                {foto.descripcion ? (
                  <p className="mt-1 text-xs leading-relaxed text-white/80 sm:text-sm">
                    {foto.descripcion}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

"use client";

import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { LogoGadu } from "./logo-gadu";

interface LoadingContextValue {
  startLoading: (id: string) => void;
  stopLoading: (id: string) => void;
  isLoading: boolean;
}

const LoadingContext = createContext<LoadingContextValue | null>(null);

export function useLoading() {
  const ctx = useContext(LoadingContext);
  if (!ctx) {
    throw new Error("useLoading debe usarse dentro de LoadingProvider");
  }
  return ctx;
}

/**
 * Provider global de estado de carga.
 * - Cuenta cuántas cargas están activas por ID
 * - Expone isLoading = true cuando hay al menos una carga activa
 */
export function LoadingProvider({ children }: { children: ReactNode }) {
  const [activeLoads, setActiveLoads] = useState<Map<string, number>>(new Map());

  const startLoading = useCallback((id: string) => {
    setActiveLoads(prev => {
      const next = new Map(prev);
      const count = (next.get(id) ?? 0) + 1;
      next.set(id, count);
      return next;
    });
  }, []);

  const stopLoading = useCallback((id: string) => {
    setActiveLoads(prev => {
      const count = prev.get(id);
      if (!count || count <= 1) {
        const next = new Map(prev);
        next.delete(id);
        return next;
      }
      const next = new Map(prev);
      next.set(id, count - 1);
      return next;
    });
  }, []);

  const isLoading = activeLoads.size > 0;

  return (
    <LoadingContext.Provider value={{ startLoading, stopLoading, isLoading }}>
      {children}
    </LoadingContext.Provider>
  );
}

/**
 * Indicador visual global: solo el logo, sin texto.
 * - Aparece cuando isLoading es true por más de MIN_DELAY ms
 * - Se desvanece suavemente (FADE_MS)
 * - No bloquea, no reintenta red, no muestra textos
 */
export function GlobalLoadingIndicator() {
  const { isLoading } = useLoading();
  const [show, setShow] = useState(false);
  const [fading, setFading] = useState(false);

  const MIN_DELAY = 300; // ms antes de mostrar (evita flash en cargas rápidas)
  const FADE_MS = 300;

  useEffect(() => {
    let showTimer: ReturnType<typeof setTimeout> | undefined;
    let fadeTimer: ReturnType<typeof setTimeout> | undefined;

    if (isLoading) {
      // Esperar MIN_DELAY antes de mostrar
      showTimer = setTimeout(() => {
        setShow(true);
        setFading(false);
      }, MIN_DELAY);
    } else {
      // Ya no hay cargas: iniciar fade out
      if (showTimer) clearTimeout(showTimer);
      if (show) {
        setFading(true);
        fadeTimer = setTimeout(() => {
          setShow(false);
          setFading(false);
        }, FADE_MS);
      }
    }

    return () => {
      if (showTimer) clearTimeout(showTimer);
      if (fadeTimer) clearTimeout(fadeTimer);
    };
  }, [isLoading, show]);

  if (!show) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Cargando"
      className={cn(
        // Mismo material que modales y avisos (Fase 90), pero como velo:
        // alfa alto para tapar el contenido y blur suave para no costar GPU.
        "pointer-events-none fixed inset-0 z-[9999] grid place-items-center bg-paper/85 backdrop-blur-[var(--glass-blur-suave)] transition-opacity ease-paper",
        fading && "opacity-0",
        !fading && "opacity-100"
      )}
      style={{ transitionDuration: `${FADE_MS}ms` }}
    >
      <div className="flex flex-col items-center gap-3">
        <LogoGadu
          alt=""
          className="h-20 w-auto animate-pulse-subtle sm:h-24"
        />
        <span className="font-display text-base font-semibold tracking-tight text-ink">
          GADU Control
        </span>
      </div>
    </div>
  );
}

/**
 * Hook helper para componentes que quieren señalar carga con un ID único.
 * Uso típico:
 *   const { startLoading, stopLoading } = useLoading();
 *   useEffect(() => {
 *     startLoading("mi-componente");
 *     fetchData().finally(() => stopLoading("mi-componente"));
 *   }, []);
 */
export function useLoadingTracker(id: string) {
  const { startLoading, stopLoading } = useLoading();
  const start = useCallback(() => startLoading(id), [id, startLoading]);
  const stop = useCallback(() => stopLoading(id), [id, stopLoading]);
  return { startLoading: start, stopLoading: stop };
}
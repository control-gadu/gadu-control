"use client";

import { useEffect, useRef, useState } from "react";

import { registrarBackgroundSync } from "@/lib/backgroundSync";

/**
 * Registra el service worker y muestra un aviso discreto cuando hay una
 * versión nueva lista para activarse. En desarrollo no se registra para no
 * servir assets cacheados.
 */
export function PwaRegistration() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const actualizandoRef = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

    /** Un chequeo de versión por hora como máximo, no un timer por pestaña. */
    const REFRESCO_MS = 60 * 60 * 1000;

    let refreshing = false;
    let desmontado = false;
    let registro: ServiceWorkerRegistration | undefined;
    let instalando: ServiceWorker | null = null;
    let ultimoChequeo = 0;

    const onControllerChange = () => {
      // Sólo recargamos después de que la persona pidió actualizar. Un
      // controllerchange automático no debe abortar una navegación en curso.
      if (!actualizandoRef.current || refreshing) return;
      refreshing = true;
      window.location.reload();
    };

    const onStateChange = () => {
      if (
        instalando?.state === "installed" &&
        navigator.serviceWorker.controller
      ) {
        setWaiting(instalando);
      }
    };

    const onUpdateFound = () => {
      instalando = registro?.installing ?? null;
      if (instalando) {
        instalando.addEventListener("statechange", onStateChange);
      }
    };

    const onVisible = () => {
      if (document.visibilityState !== "visible" || !registro) return;
      const ahora = Date.now();
      if (ahora - ultimoChequeo < REFRESCO_MS) return;
      ultimoChequeo = ahora;
      void registro.update().catch(() => undefined);
    };

    navigator.serviceWorker.addEventListener(
      "controllerchange",
      onControllerChange,
    );
    document.addEventListener("visibilitychange", onVisible);

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        if (desmontado) return;

        registro = registration;
        ultimoChequeo = Date.now();
        void registrarBackgroundSync();

        if (registration.waiting && navigator.serviceWorker.controller) {
          setWaiting(registration.waiting);
        }

        registration.addEventListener("updatefound", onUpdateFound);
      })
      .catch((error) => {
        console.warn("No se pudo registrar el service worker:", error);
      });

    return () => {
      desmontado = true;
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange,
      );
      document.removeEventListener("visibilitychange", onVisible);
      registro?.removeEventListener("updatefound", onUpdateFound);
      instalando?.removeEventListener("statechange", onStateChange);
    };
  }, []);

  if (!waiting) return null;

  return (
    <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] z-[60] flex justify-center px-4 lg:bottom-6">
      <div className="animate-rise flex w-full max-w-md items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-sheet">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">Hay una versión nueva</p>
          <p className="text-sm text-ink-2">Actualizá para seguir cobrando sin errores.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            actualizandoRef.current = true;
            waiting.postMessage({ type: "SKIP_WAITING" });
            setWaiting(null);
          }}
          className="focus-ring shrink-0 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-surface"
        >
          Actualizar
        </button>
      </div>
    </div>
  );
}

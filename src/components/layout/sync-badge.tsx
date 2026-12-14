"use client";

import * as React from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { WifiOff } from "lucide-react";
import { db } from "@/db/dexie";
import { useAcceso } from "@/components/auth/AccesoProvider";
import {
  EVENTO_SYNC_RESULTADO,
  escucharBackgroundSync,
  getUltimoResultadoSync,
  sincronizarUnaVez,
} from "@/lib/backgroundSync";
import { useSyncAutomatico } from "@/hooks/useSyncAutomatico";
import { debeSincronizarAlVolver } from "@/lib/syncAlVolver";
import { esResultadoSyncConError } from "@/lib/syncFeedback";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export interface SyncBadgeProps {
  className?: string;
}

/**
 * Estado de la libreta: conexión y sincronización, sin alarmar.
 * - Sin conexión: lo dice (ámbar), la app sigue operable.
 * - Modo local: "Local".
 * - Automática en curso: "Subiendo cambios...".
 * - Sin confirmación en 15 s: "Sincronización demorada".
 * - Fallidos / pendientes: cuenta explícita.
 * - Error de push o pull: no muestra "al día".
 * - Al día: solo significa "sin cambios pendientes en este dispositivo".
 */
export function SyncBadge({ className }: SyncBadgeProps) {
  const [online, setOnline] = React.useState(true);
  const { acceso } = useAcceso();
  const userId = acceso?.userId;
  const [errorSincronizacion, setErrorSincronizacion] = React.useState(false);
  const autoSync = useSyncAutomatico();
  const configured = React.useMemo(() => isSupabaseConfigured(), []);

  const cola = useLiveQuery(async () => {
    if (!configured) return { pendientes: 0, fallidos: 0 };
    const items = await db.sync_queue.toArray();
    return {
      pendientes: items.filter(
        (item) => item.status === "pending" || item.status === "syncing",
      ).length,
      fallidos: items.filter((item) => item.status === "failed").length,
    };
  }, [configured]);

  React.useEffect(() => {
    if (typeof navigator === "undefined") return;
    setOnline(navigator.onLine);

    const goOnline = () => {
      setOnline(true);
      // Al recuperar la red, empujamos la cola y bajamos cambios de la nube.
      void sincronizarUnaVez().catch(() => undefined);
    };
    const goOffline = () => setOnline(false);

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);

    // Al abrir la app con red, el sync inicial lo coordina AccesoProvider
    // cuando ya resolvió el negocio; acá sólo reaccionamos a reconexiones.
    const dejarDeEscuchar = escucharBackgroundSync(() => {
      void sincronizarUnaVez().catch(() => undefined);
    });

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      dejarDeEscuchar();
    };
  }, []);

  // El resultado del último sync completo decide si el badge puede decir
  // "al día". Un cooldown omitido no es error y no limpia un error previo.
  React.useEffect(() => {
    // Leer después de montar evita diferencias de hidratación: el módulo pudo
    // recibir un resultado mientras el HTML se estaba pre-renderizando.
    const ultimo = getUltimoResultadoSync();
    if (ultimo) setErrorSincronizacion(esResultadoSyncConError(ultimo));

    const alResultado = (evento: Event) => {
      const resultado = (evento as CustomEvent).detail;
      setErrorSincronizacion(esResultadoSyncConError(resultado));
    };
    window.addEventListener(EVENTO_SYNC_RESULTADO, alResultado);
    return () => window.removeEventListener(EVENTO_SYNC_RESULTADO, alResultado);
  }, []);

  // Al volver a la pestaña/PWA: solo con sesión activa, visible y online.
  // Sin `force`: si el cooldown está vigente, `sincronizarUnaVez` lo omite y
  // no se muestra un falso éxito.
  React.useEffect(() => {
    if (!configured || !userId) return;

    const alVolver = () => {
      const debe = debeSincronizarAlVolver({
        visible: document.visibilityState === "visible",
        sesionActiva: Boolean(userId),
        online: typeof navigator === "undefined" ? false : navigator.onLine,
      });
      if (!debe) return;
      void sincronizarUnaVez().catch(() => undefined);
    };

    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alVolver);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alVolver);
    };
  }, [configured, userId]);

  const pendientes = cola?.pendientes ?? 0;
  const fallidos = cola?.fallidos ?? 0;
  const loading = cola === undefined;
  const demorado = autoSync === "demorado";

  const label = !online
    ? "Sin conexión"
    : !configured
      ? "Local"
      : fallidos > 0
        ? `${fallidos} con error`
        : autoSync === "subiendo"
          ? "Subiendo cambios..."
          : errorSincronizacion
            ? "Error al actualizar"
            : autoSync === "ok"
              ? "Sincronizado"
              : demorado
                ? "Sincronización demorada"
                : loading
                  ? "En línea"
                  : pendientes > 0
                    ? `${pendientes} por enviar`
                    : "Al día aquí";

  const title = !online
    ? "Trabajando sin conexión: los cobros se guardan y se envían al reconectar."
    : !configured
      ? "Modo local: los datos viven en este dispositivo. Configurá Supabase en Acceso para sincronizar."
      : fallidos > 0
        ? `${fallidos} cambio(s) con error. Revisá la cola o probá Sincronizar.`
        : autoSync === "subiendo"
          ? "Estamos subiendo tus cambios a la nube."
          : errorSincronizacion
            ? "El último intento no pudo actualizar la nube. Probá Sincronizar."
            : autoSync === "ok"
              ? "Cambios sincronizados."
              : demorado
                ? "La sincronización no confirmó en 15 segundos. Revisá la conexión o probá Sincronizar."
                : pendientes > 0
                  ? `${pendientes} operación(es) esperando sincronización.`
                  : "Sin cambios pendientes en este dispositivo.";

  const color = !online
    ? "text-amber"
    : demorado
      ? "text-amber"
      : fallidos > 0 || errorSincronizacion
        ? "text-danger"
        : "text-ink-2";

  return (
    <span
      aria-live="polite"
      title={title}
      className={cn(
        "tabular inline-flex items-center gap-1.5 whitespace-nowrap text-micro font-medium tracking-[0.08em]",
        color,
        className,
      )}
    >
      {online ? (
        <span
          aria-hidden="true"
          className={cn(
            "h-1.5 w-1.5 shrink-0 rounded-full",
            !configured
              ? "bg-ink-3"
              : fallidos > 0 || errorSincronizacion
                ? "bg-danger"
                : autoSync === "subiendo" || demorado
                  ? "bg-amber"
                  : autoSync === "ok"
                    ? "bg-accent"
                    : loading
                      ? "bg-ink-3"
                      : pendientes > 0
                        ? "bg-amber"
                        : "bg-accent",
          )}
        />
      ) : (
        <WifiOff aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      )}
      {label}
    </span>
  );
}

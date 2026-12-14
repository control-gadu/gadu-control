"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";

import { useToast } from "@/components/ui/toast";
import { sincronizarUnaVez } from "@/lib/backgroundSync";
import {
  reiniciarEstadoVisualSync,
  useSyncAutomatico,
} from "@/hooks/useSyncAutomatico";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export function BotonSincronizar({ className }: { className?: string }) {
  const { toast } = useToast();
  const autoSync = useSyncAutomatico();
  const [sincronizando, setSincronizando] = useState(false);

  const sincronizar = async () => {
    if (!isSupabaseConfigured()) {
      toast({
        title: "Error al sincronizar",
        description: "Supabase no está configurado en esta instalación.",
        tone: "error",
      });
      return;
    }

    // El sync manual manda en la UI: limpia un "demorado" viejo para que el
    // badge y el botón no queden mostrando un estado anterior.
    reiniciarEstadoVisualSync();
    setSincronizando(true);
    try {
      const resultado = await sincronizarUnaVez({ force: true });
      if (resultado.skipped) {
        toast({
          title: "Sincronización en curso",
          description: "Ya había una sincronización ejecutándose o recién terminada.",
          tone: "info",
        });
        return;
      }
      if (resultado.failedCount > 0 || !resultado.pullOk) {
        toast({
          title: "Error al sincronizar",
          description:
            resultado.failedCount > 0 && resultado.lastError
              ? `${resultado.failedCount} cambio(s): ${resultado.lastError}`
              : resultado.failedCount > 0
                ? `${resultado.failedCount} cambio(s) no se pudieron subir.`
                : "No pudimos bajar los últimos cambios de la nube.",
          tone: "error",
        });
        return;
      }
      toast({
        title:
          resultado.successCount > 0
            ? "Cambios sincronizados"
            : "Sin cambios para subir",
        description:
          resultado.successCount > 0
            ? `${resultado.successCount} cambio(s) subido(s) a la nube.`
            : "Este dispositivo no tenía cambios pendientes. No se modificó la nube.",
        tone: "success",
      });
    } catch (error) {
      toast({
        title: "Error al sincronizar",
        description:
          error instanceof Error ? error.message : "Probá de nuevo.",
        tone: "error",
      });
    } finally {
      setSincronizando(false);
      reiniciarEstadoVisualSync();
    }
  };

  const etiqueta = sincronizando
    ? "Sincronizando"
    : autoSync === "subiendo"
      ? "Subiendo..."
      : autoSync === "ok"
        ? "Sincronizado"
        : autoSync === "demorado"
          ? "Demorado"
          : "Sincronizar";

  const descripcion =
    sincronizando
      ? "Sincronizando con Supabase"
      : autoSync === "subiendo"
        ? "Subiendo cambios automáticamente"
        : autoSync === "ok"
          ? "Cambios sincronizados"
          : autoSync === "demorado"
            ? "La sincronización no confirmó; revisá la conexión"
            : "Forzar sincronización";

  return (
    <button
      type="button"
      onClick={() => void sincronizar()}
      disabled={sincronizando}
      aria-label={descripcion}
      title={descripcion}
      className={cn(
        "focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs font-semibold text-ink-2 transition-colors hover:border-line-strong hover:text-ink disabled:cursor-wait disabled:opacity-60",
        className,
      )}
    >
      <RefreshCw
        aria-hidden="true"
        className={cn(
          "h-4 w-4 shrink-0",
          (sincronizando || autoSync === "subiendo") && "animate-spin",
        )}
      />
      {autoSync !== "idle" ? (
        <span
          aria-hidden="true"
          className={cn(
            "h-1.5 w-1.5 shrink-0 rounded-full",
            autoSync === "ok" ? "bg-accent" : "bg-amber",
          )}
        />
      ) : null}
      <span className="hidden sm:inline">{etiqueta}</span>
    </button>
  );
}

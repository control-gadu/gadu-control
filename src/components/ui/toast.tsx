"use client";

import * as React from "react";
import { Check, CircleAlert, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastTone = "success" | "error" | "info";

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** Milisegundos antes de cerrarse solo. Por defecto 4200. */
  duration?: number;
}

interface ToastItem extends Required<Pick<ToastOptions, "title">> {
  id: string;
  description?: string;
  tone: ToastTone;
  duration: number;
}

interface ToastContextValue {
  toast: (options: ToastOptions) => void;
  dismiss: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

const toneStyles: Record<
  ToastTone,
  { icon: typeof Check; iconClass: string; borderClass: string }
> = {
  success: {
    icon: Check,
    iconClass: "text-success",
    borderClass: "border-success/30",
  },
  error: {
    icon: CircleAlert,
    iconClass: "text-danger",
    borderClass: "border-danger/35",
  },
  info: {
    icon: Info,
    iconClass: "text-ink-2",
    borderClass: "border-line",
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const timers = React.useRef(new Map<string, number>());
  const nextId = React.useRef(0);

  const dismiss = React.useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = React.useCallback(
    ({ title, description, tone = "info", duration = 4200 }: ToastOptions) => {
      nextId.current += 1;
      const id = `toast-${nextId.current}`;
      const item: ToastItem = { id, title, description, tone, duration };

      setToasts((current) => [...current, item].slice(-4));

      const timer = window.setTimeout(() => dismiss(id), duration);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  React.useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      activeTimers.forEach((timer) => window.clearTimeout(timer));
      activeTimers.clear();
    };
  }, []);

  const value = React.useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-24 z-[70] flex flex-col items-center gap-2 px-4 lg:bottom-6"
      >
        {toasts.map((item) => {
          const styles = toneStyles[item.tone];
          const Icon = styles.icon;
          return (
            <div
              key={item.id}
              className={cn(
                "glass-panel animate-rise pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-lg border p-3.5 shadow-sheet",
                styles.borderClass,
              )}
            >
              <Icon
                aria-hidden="true"
                className={cn("mt-0.5 h-[18px] w-[18px] shrink-0", styles.iconClass)}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">{item.title}</p>
                {item.description ? (
                  <p className="mt-0.5 text-sm text-ink-2">{item.description}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Cerrar notificación"
                className="focus-ring -my-2 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-ink-3 transition-colors duration-[var(--dur)] ease-paper hover:bg-surface-2 hover:text-ink"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = React.useContext(ToastContext);
  if (!context) {
    throw new Error("useToast debe usarse dentro de <ToastProvider>.");
  }
  return context;
}

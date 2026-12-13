"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { cn } from "@/lib/utils";
import { isNavActive, navItemsVisibles } from "./nav-items";
import { useOverdueCount } from "./use-overdue-count";

export interface BottomNavProps {
  /** Si se pasa, pisa el conteo reactivo de cuotas vencidas. */
  overdueCount?: number;
}

/**
 * Barra inferior móvil: hasta 5 destinos de la libreta (según el rol).
 * El perfil queda en la cabecera para no saturar la barra.
 * El activo se marca con barra de tinta y color de acento. Zona táctil de 60px
 * + safe area.
 */
export function BottomNav({ overdueCount }: BottomNavProps) {
  const pathname = usePathname() ?? "/";
  const liveOverdue = useOverdueCount();
  const overdue = overdueCount ?? liveOverdue;
  const { cargando, negocio, rol } = useAcceso();
  // Mientras el rol se resuelve no mostramos una nav de admin "de mentira":
  // eso movía los ítems justo cuando la persona iba a tocar. Hasta tener rol
  // dejamos un esqueleto fijo, sin links ni pointer events.
  const esperandoRol = cargando && !rol;
  const items = rol
    ? navItemsVisibles(rol).filter(
        (item) => item.href !== "/productos" || negocio.modulos.catalogo,
      )
    : [];
  const columnas = esperandoRol ? 6 : Math.max(items.length, 1);

  return (
    <nav
      aria-label="Navegación principal"
      aria-busy={esperandoRol || undefined}
      className="safe-pb fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface lg:hidden"
    >
      <div
        className="mx-auto grid w-full max-w-content px-1"
        style={{
          gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))`,
        }}
      >
        {esperandoRol
          ? Array.from({ length: 6 }, (_, indice) => (
              <div
                key={`nav-skeleton-${indice}`}
                aria-hidden="true"
                className="pointer-events-none flex min-h-[56px] flex-col items-center justify-center gap-1 px-0 pb-1.5 pt-2 opacity-50"
              >
                <span className="h-6 w-6 animate-pulse rounded-full bg-surface-2" />
                <span className="h-2 w-8 animate-pulse rounded-full bg-surface-2" />
              </div>
            ))
          : items.map((item) => {
          const active = isNavActive(pathname, item.href);
          const Icon = item.icon;
          const showBadge = item.href === "/" && overdue > 0;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-[56px] flex-col items-center justify-center px-0 pb-1.5 pt-2 text-[10px] font-medium tracking-[0.01em] transition-colors duration-[var(--dur)] ease-paper focus-ring",
                items.length >= 6 ? "gap-0.5" : "gap-1",
                active ? "text-accent" : "text-ink-2 hover:text-ink",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-0 h-[2px] w-8 rounded-full bg-accent transition-opacity duration-[var(--dur)] ease-paper",
                  active ? "opacity-100" : "opacity-0",
                )}
              />
              <span className="relative flex flex-col items-center gap-0.5">
                <Icon
                  aria-hidden="true"
                  className={items.length >= 6 ? "h-5 w-5" : "h-6 w-6"}
                  strokeWidth={active ? 2.25 : 2}
                />
                {showBadge ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="tabular absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-xs bg-danger px-1 text-[10px] font-bold leading-none text-surface"
                    >
                      {overdue > 9 ? "9+" : overdue}
                    </span>
                    <span className="sr-only">
                      {overdue === 1
                        ? "1 cuota vencida"
                        : `${overdue} cuotas vencidas`}
                    </span>
                  </>
                ) : null}
              </span>
              <span
                className={cn(
                  "truncate leading-tight",
                  items.length >= 6 ? "text-[9px]" : "text-[10px]",
                )}
              >
                {item.shortLabel ?? item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, Globe2, Plus } from "lucide-react";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { buttonVariants } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { CampanaNotificaciones } from "@/components/notificaciones/campana";
import { rutaInicioPara } from "@/lib/navAcceso";
import { cn } from "@/lib/utils";
import { BotonSincronizar } from "./boton-sincronizar";
import { NegocioAvatar } from "./negocio-avatar";
import { isNavActive, navItemsVisibles } from "./nav-items";
import { RailLogoutButton, RailProfileLink } from "./profile-link";
import { RolBadge } from "./rol-badge";
import { useOverdueCount } from "./use-overdue-count";

export interface RailNavProps {
  /** Si se pasa, pisa el conteo reactivo de cuotas vencidas. */
  overdueCount?: number;
}

/**
 * Riel de escritorio (≥1024px): marca, acción primaria, navegación y cuenta.
 * Fijo a la izquierda, 248px, con barra de tinta en el destino activo.
 * Los destinos se filtran por rol; el superadmin solo ve su panel.
 */
export function RailNav({ overdueCount }: RailNavProps) {
  const pathname = usePathname() ?? "/";
  const liveOverdue = useOverdueCount();
  const overdue = overdueCount ?? liveOverdue;
  const { cargando, rol, negocio } = useAcceso();
  const nombreNegocio = negocio.nombre;
  // Sin rol resuelto no inventamos la nav de admin: esqueleto fijo, sin links.
  const esperandoRol = cargando && !rol;
  const items = rol
    ? navItemsVisibles(rol).filter(
        (item) => item.href !== "/productos" || negocio.modulos.catalogo,
      )
    : [];
  const inicio = rutaInicioPara(rol);
  const puedeCrearVenta = !esperandoRol && rol !== "superadmin";

  const subtitulo =
    rol === "superadmin" ? "Panel de soporte" : "Libreta de cobros";

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col overflow-y-auto border-r border-line bg-paper px-4 py-6 lg:flex">
      <Link
        href={inicio}
        aria-label={`${nombreNegocio?.trim() || "GADU Control"}, ir al inicio`}
        className="focus-ring flex items-center gap-2.5 rounded-md px-2"
      >
        <NegocioAvatar size={28} />
        <span className="min-w-0">
          <span className="block truncate font-display text-[1.0625rem] font-semibold leading-none tracking-tight text-ink">
            {nombreNegocio?.trim() || (rol === "superadmin" ? "Panel de soporte" : "GADU Control")}
          </span>
          <span className="eyebrow mt-1.5 block truncate text-ink-2">
            {subtitulo}
          </span>
          <RolBadge className="mt-1.5" />
        </span>
      </Link>

      {esperandoRol ? (
        <div
          aria-hidden="true"
          className="pointer-events-none mt-6 h-11 w-full animate-pulse rounded-md bg-surface-2"
        />
      ) : puedeCrearVenta ? (
        <Link
          href="/ventas/nueva"
          data-soporte-accion=""
          className={cn(
            buttonVariants({ variant: "primary", size: "md" }),
            "mt-6 w-full",
          )}
        >
          <Plus aria-hidden="true" className="h-4 w-4" />
          Nueva venta
        </Link>
      ) : null}

      <nav
        aria-label="Navegación principal"
        aria-busy={esperandoRol || undefined}
        className="mt-6 flex flex-col gap-0.5"
      >
        {esperandoRol
          ? Array.from({ length: 6 }, (_, indice) => (
              <div
                key={`rail-skeleton-${indice}`}
                aria-hidden="true"
                className="pointer-events-none flex min-h-[44px] items-center gap-3 rounded-md px-3"
              >
                <span className="h-[18px] w-[18px] animate-pulse rounded-sm bg-surface-2" />
                <span className="h-3 w-24 animate-pulse rounded-full bg-surface-2" />
              </div>
            ))
          : [
            { href: "/cuenta/manual", label: "Manual", icon: BookOpen },
            ...items
          ].map((item) => {
          const active = isNavActive(pathname, item.href);
          const Icon = item.icon;
          const showBadge = item.href === "/" && overdue > 0;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "focus-ring relative flex min-h-[44px] items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors duration-[var(--dur)] ease-paper",
                active
                  ? "bg-accent-soft/60 text-accent"
                  : "text-ink-2 hover:bg-surface-2/70 hover:text-ink",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full bg-accent transition-opacity duration-[var(--dur)] ease-paper",
                  active ? "opacity-100" : "opacity-0",
                )}
              />
              <Icon
                aria-hidden="true"
                className="h-[18px] w-[18px] shrink-0"
                strokeWidth={active ? 2 : 1.75}
              />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {showBadge ? (
                <>
                  <span
                    aria-hidden="true"
                    className="tabular rounded-xs bg-danger px-1.5 py-0.5 text-[10px] font-bold leading-none text-surface"
                  >
                    {overdue > 99 ? "99+" : overdue}
                  </span>
                  <span className="sr-only">
                    {overdue === 1
                      ? "1 cuota vencida"
                      : `${overdue} cuotas vencidas`}
                  </span>
                </>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto space-y-3 border-t border-line pt-4">
        <Link
          href="/inicio"
          className="focus-ring flex min-h-[44px] items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-2 transition-colors hover:bg-surface-2/70 hover:text-ink"
        >
          <Globe2
            aria-hidden="true"
            className="h-[18px] w-[18px] shrink-0"
            strokeWidth={1.75}
          />
          Ver landing y videos
        </Link>
        <RailProfileLink />
        <RailLogoutButton />

        <div className="flex items-center justify-end gap-2 px-1">
          <BotonSincronizar />
        </div>
        <div className="relative z-50 flex items-center justify-end gap-1.5 px-1">
          <ThemeToggle />
          <CampanaNotificaciones alineacion="izquierda" />
        </div>
      </div>
    </aside>
  );
}

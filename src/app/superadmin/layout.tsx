"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CreditCard,
  Crown,
  ExternalLink,
  Gift,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  LoaderCircle,
  LogOut,
  MessageSquare,
  Presentation,
  RotateCw,
  ScrollText,
  Settings,
  ShieldAlert,
  Store,
  Users,
  Wallet,
} from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { PitchMode } from "@/components/superadmin/pitch-mode";
import { SuperadminMfaGate } from "@/components/superadmin/seguridad/SuperadminMfaGate";
import {
  SuperadminDemoProvider,
  SuperadminDemoToggle,
  useSuperadminDemo,
} from "@/components/superadmin/demo";
import { DemoEditor } from "@/components/superadmin/demo-editor";
import { SuperadminThemeProvider, SuperadminThemeToggle } from "@/components/superadmin/theme";
import { useNovedadesSuperadmin } from "@/hooks/useNovedadesSuperadmin";
import { MARCA } from "@/lib/marca";
import { cerrarSesionCompleta } from "@/lib/sesionSalida";
import {
  origenDeBusqueda,
  rutaConOrigen,
  urlConOrigen,
} from "@/lib/turnosContexto";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/superadmin/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/superadmin/negocios", label: "Negocios", icon: Store },
  { href: "/superadmin/ingresos", label: "Ingresos", icon: Wallet },
  {
    href: "/superadmin/suscripciones",
    label: "Cobros Pro",
    icon: CreditCard,
  },
  { href: "/superadmin/founders", label: "Founders", icon: Crown },
  { href: "/superadmin/referidos", label: "Referidos", icon: Gift },
  { href: "/superadmin/cuentas", label: "Cuentas", icon: Users },
  { href: "/superadmin/solicitudes", label: "Solicitudes", icon: Inbox },
  { href: "/superadmin/tickets", label: "Tickets", icon: MessageSquare },
  { href: "/superadmin/auditoria", label: "Auditoría", icon: ScrollText },
  { href: "/superadmin/configuracion", label: "Configuración", icon: Settings },
  { href: "/superadmin/soporte", label: "Soporte", icon: LifeBuoy },
] as const;

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/superadmin/overview";
  const { acceso } = useAcceso();
  const [pitch, setPitch] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const actual = NAV.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  const { openEditor, demo } = useSuperadminDemo();
  const novedades = useNovedadesSuperadmin(!demo);
  const [desdeTurnos, setDesdeTurnos] = useState(false);

  // El layout es cliente: leemos el query después de montar para no romper la
  // prerenderización ni mostrar el banner en el HTML inicial. `popstate`
  // cubre el atrás/adelante cuando cambia solo el query y `pathname` no cambia.
  useEffect(() => {
    const actualizar = () => {
      setDesdeTurnos(origenDeBusqueda(window.location.search) === "turnos");
    };
    actualizar();
    window.addEventListener("popstate", actualizar);
    return () => window.removeEventListener("popstate", actualizar);
  }, [pathname]);

  // Salto Control → Turnos: solo origen, sin identidad ni tokens.
  const saltoTurnos = MARCA.turnosSuperadminUrl
    ? (urlConOrigen(MARCA.turnosSuperadminUrl, "control", null) ??
      MARCA.turnosSuperadminUrl)
    : null;
  // Vuelta Turnos → Control: preferimos el panel de Turnos; si no está
  // configurado, caemos a la home de Turnos.
  const volverUrl = MARCA.turnosSuperadminUrl ?? MARCA.turnosUrl;
  const volverTurnos = volverUrl
    ? (urlConOrigen(volverUrl, "control", null) ?? volverUrl)
    : null;
  const volverLabel = MARCA.turnosSuperadminUrl
    ? "Volver al SuperAdmin de GADU Turnos"
    : "Volver a GADU Turnos";

  const abrirPitch = () => {
    setPitch(true);
    if (typeof document !== "undefined" && document.documentElement.requestFullscreen) {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }
  };

  const salir = async () => {
    if (saliendo) return;
    setSaliendo(true);
    try {
      await cerrarSesionCompleta();
    } catch {
      setSaliendo(false);
    }
  };

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-white/10 bg-zinc-950 text-zinc-100 lg:flex">
        <div className="flex items-center gap-3 px-5 pb-8 pt-6">
          <LogoGadu alt="GADU Control" variant="noche" className="h-9 w-auto" />
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.18em] text-zinc-500">
              Command Center
            </p>
          </div>
        </div>

        <nav aria-label="Panel de superadmin" className="flex-1 space-y-1 px-3">
          {NAV.map(({ href, label, icon: Icon }) => {
            const activo = pathname === href || pathname.startsWith(`${href}/`);
            const hrefConOrigen = desdeTurnos
              ? rutaConOrigen(href, "turnos") ?? href
              : href;
            return (
              <Link
                key={href}
                href={hrefConOrigen}
                aria-current={activo ? "page" : undefined}
                className={cn(
                  "flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm transition",
                  activo
                    ? "bg-white/10 font-semibold text-white shadow-sm"
                    : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100",
                )}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "h-4 w-4 shrink-0",
                    activo ? "text-emerald-400" : "text-zinc-500",
                  )}
                  strokeWidth={1.8}
                />
                {label}
                {href === "/superadmin/solicitudes" &&
                novedades.novedades.leadsPendientes > 0 ? (
                  <span className="ml-auto rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    {novedades.novedades.leadsPendientes}
                  </span>
                ) : null}
              </Link>
            );
          })}

          {saltoTurnos ? (
            <a
              href={saltoTurnos}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 flex min-h-[44px] items-center gap-3 rounded-lg border border-white/10 px-3 text-sm text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
            >
              <ExternalLink
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-zinc-500"
                strokeWidth={1.8}
              />
              <span className="min-w-0 flex-1 truncate">GADU Turnos</span>
              <span className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold text-zinc-400">
                SuperAdmin
              </span>
            </a>
          ) : null}
        </nav>

        <div className="space-y-3 border-t border-white/10 p-4">
          <div className="rounded-lg bg-white/[0.06] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">
              Sesión
            </p>
            <p className="mt-1 truncate text-sm text-zinc-200">
              {acceso?.email ?? "Superadmin"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void salir()}
            disabled={saliendo}
            className="flex min-h-[40px] w-full items-center gap-2 rounded-md px-2 text-xs font-medium text-red-300 transition hover:bg-red-500/10 hover:text-red-200 disabled:opacity-60"
          >
            <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
            {saliendo ? "Cerrando sesión…" : "Cerrar sesión"}
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur-md lg:hidden">
        <div className="flex items-center gap-2 px-4 py-3">
          <LogoGadu alt="" variant="noche" className="h-6 w-auto" />
          <p className="min-w-0 flex-1 truncate font-display text-base">
            {actual?.label ?? "Command Center"}
          </p>
          <Badge tone="neutral">Superadmin</Badge>
          <button
            type="button"
            onClick={abrirPitch}
            aria-label="Abrir Pitch Mode"
            title="Pitch Mode"
            className="focus-ring inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-2"
          >
            <Presentation aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={openEditor}
            aria-label="Editar demo"
            title="Editar demo"
            className="focus-ring inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-2"
          >
            <RotateCw className="h-4 w-4" />
          </button>
          <SuperadminDemoToggle className="hidden sm:inline-flex" />
          <SuperadminThemeToggle className="ml-1" />
          <button
            type="button"
            onClick={() => void salir()}
            disabled={saliendo}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            className="focus-ring inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-danger disabled:opacity-60"
          >
            <LogOut aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
        <nav
          aria-label="Panel de superadmin"
          className="-mx-1 flex gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {NAV.map(({ href, label, icon: Icon }) => {
            const activo = pathname === href || pathname.startsWith(`${href}/`);
            const hrefConOrigen = desdeTurnos
              ? rutaConOrigen(href, "turnos") ?? href
              : href;
            return (
              <Link
                key={href}
                href={hrefConOrigen}
                aria-current={activo ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs transition",
                  activo
                    ? "bg-ink text-paper"
                    : "text-ink-2 hover:bg-surface-2 hover:text-ink",
                )}
              >
                <Icon aria-hidden="true" className="h-3.5 w-3.5" />
                {label}
                {href === "/superadmin/solicitudes" &&
                novedades.novedades.leadsPendientes > 0 ? (
                  <span className="ml-auto rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    {novedades.novedades.leadsPendientes}
                  </span>
                ) : null}
              </Link>
            );
          })}

          {saltoTurnos ? (
            <a
              href={saltoTurnos}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-xs font-semibold text-ink-2 transition hover:bg-surface-2 hover:text-ink"
            >
              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
              Turnos
            </a>
          ) : null}
        </nav>
      </header>

      <div className="lg:pl-64">
        <div className="sticky top-0 z-20 hidden border-b border-line bg-surface/90 backdrop-blur-md lg:flex lg:items-center lg:justify-between lg:px-10 lg:py-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-3">
            Superadmin / <span className="text-ink-2">{actual?.label ?? "Overview"}</span>
          </p>
          <div className="flex items-center gap-2">
            <SuperadminDemoToggle />
            <button
              type="button"
              onClick={openEditor}
              className="focus-ring inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink-2 transition hover:bg-surface-2 hover:text-ink"
              title="Editar demo"
            >
              <RotateCw className="h-4 w-4" />
              Editar demo
            </button>
            <button
              type="button"
              onClick={abrirPitch}
              className="focus-ring inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-surface transition hover:bg-accent-ink"
            >
              <Presentation aria-hidden="true" className="h-4 w-4" />
              Pitch Mode
            </button>
            <SuperadminThemeToggle />
          </div>
        </div>
        <main className="mx-auto w-full max-w-[1440px] px-4 pb-12 pt-6 sm:px-6 lg:px-10 lg:pt-8">
          {desdeTurnos ? (
            <div
              role="status"
              className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink-2"
            >
              <span>Llegaste desde el SuperAdmin de GADU Turnos.</span>
              {volverTurnos ? (
                <a
                  href={volverTurnos}
                  className="font-semibold text-accent underline-offset-4 hover:underline"
                >
                  {volverLabel}
                </a>
              ) : null}
            </div>
          ) : null}
          {children}
        </main>
      </div>

      <PitchMode open={pitch} onClose={() => setPitch(false)} />
    </div>
  );
}

export default function SuperadminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { cargando, esSuperadmin } = useAcceso();

  if (cargando) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper">
        <p className="flex items-center gap-2 text-sm text-ink-2">
          <LoaderCircle
            aria-hidden="true"
            className="h-4 w-4 animate-spin text-accent"
          />
          Verificando acceso de superadmin…
        </p>
      </div>
    );
  }

  if (!esSuperadmin) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper px-4">
        <div className="max-w-sm text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-soft text-amber">
            <ShieldAlert aria-hidden="true" className="h-6 w-6" />
          </span>
          <h1 className="mt-4 font-display text-2xl">Acceso restringido</h1>
          <p className="mt-2 text-sm text-ink-2">
            Esta sección es sólo para la cuenta superadmin de la plataforma.
          </p>
          <Link
            href="/"
            className={cn(buttonVariants({ variant: "primary", size: "md" }), "mt-5")}
          >
            Volver a mi cuenta
          </Link>
        </div>
      </div>
    );
  }

  return (
    <SuperadminMfaGate>
      <SuperadminDemoProvider>
        <SuperadminThemeProvider>
          <Shell>{children}</Shell>
          <DemoEditor />
        </SuperadminThemeProvider>
      </SuperadminDemoProvider>
    </SuperadminMfaGate>
  );
}

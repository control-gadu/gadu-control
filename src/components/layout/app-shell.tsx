"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { AuthGate } from "@/components/auth/AuthGate";
import { AccesoProvider } from "@/components/auth/AccesoProvider";
import { CargaInicialDatos } from "@/components/auth/CargaInicialDatos";
import { EnlaceLead } from "@/components/auth/EnlaceLead";
import { SuscripcionProvider } from "@/components/auth/SuscripcionProvider";
import { AvisoMultitenant } from "@/components/auth/AvisoMultitenant";
import { MigrationNotice } from "@/components/auth/MigrationNotice";
import { MonedaInicialGate } from "@/components/onboarding/moneda-inicial";
import { RutaPorRol } from "@/components/auth/RutaPorRol";
import { SessionGuard } from "@/components/auth/SessionGuard";
import { PerfilSync } from "@/components/perfil/PerfilSync";
import { BannerSoporte } from "@/components/superadmin/banner-soporte";
import { MotorNotificaciones } from "@/components/notificaciones/motor";
import { esRutaPublica, esSlugLandingPublico } from "@/lib/authRoutes";
import { AppHeader } from "./app-header";
import { BottomNav } from "./bottom-nav";
import { RailNav } from "./rail-nav";
import { IntroSplash } from "./IntroSplash";

export interface AppShellProps {
  children: React.ReactNode;
}

function FooterLegal({ mostrarLinkCatalogo = false }: { mostrarLinkCatalogo?: boolean }) {
  return (
    <footer className="mt-10 border-t border-line pt-4 text-center text-xs text-ink-3">
      <nav
        aria-label="Documentos legales"
        className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1"
      >
        <Link href="/terminos" className="hover:text-ink hover:underline">
          Términos y condiciones
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/privacidad" className="hover:text-ink hover:underline">
          Privacidad
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/cookies" className="hover:text-ink hover:underline">
          Cookies y almacenamiento
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/aviso-legal" className="hover:text-ink hover:underline">
          Aviso legal
        </Link>
      </nav>
      <p className="mt-2 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5">
        <a
          href="https://www.instagram.com/jacinto.cards"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-ink-3 transition-colors hover:text-ink hover:underline"
        >
          creado por @jacinto.cards
        </a>
        {mostrarLinkCatalogo ? (
          <>
            <span aria-hidden="true" className="text-ink-3">
              ·
            </span>
            <Link
              href="/inicio"
              className="focus-ring rounded-sm text-xs font-medium text-accent underline-offset-4 transition-colors hover:text-ink hover:underline"
            >
              Creá tu catálogo
            </Link>
          </>
        ) : null}
      </p>
    </footer>
  );
}

/** Pantallas que se pueden ver sin cuenta (login, legales, PWA). */
function PublicShell({
  children,
  mostrarFooter = true,
  mostrarLinkCatalogo = false,
}: AppShellProps & {
  mostrarFooter?: boolean;
  mostrarLinkCatalogo?: boolean;
}) {
  return (
    <div className="min-h-dvh bg-paper">
      <main
        id="contenido"
        className="mx-auto w-full max-w-content px-3 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pl-[calc(0.75rem+env(safe-area-inset-left))] pr-[calc(0.75rem+env(safe-area-inset-right))] pt-[calc(1.5rem+env(safe-area-inset-top))] sm:pl-[calc(1rem+env(safe-area-inset-left))] sm:pr-[calc(1rem+env(safe-area-inset-right))] lg:pl-[calc(1.5rem+env(safe-area-inset-left))] lg:pr-[calc(1.5rem+env(safe-area-inset-right))]"
      >
        {children}
        {mostrarFooter ? (
          <FooterLegal mostrarLinkCatalogo={mostrarLinkCatalogo} />
        ) : null}
      </main>
    </div>
  );
}

/**
 * Shell de la libreta autenticada.
 *
 * Móvil: cabecera compacta sticky + contenido en una columna + barra inferior.
 * Escritorio (≥lg): riel fijo de 248px + main centrado de 1200px con padding 32.
 * El `<main>` lo provee el shell: las pantallas nunca declaran sus propios
 * contenedores de ancho ni barras de navegación.
 */
function ProtectedShell({ children }: AppShellProps) {
  return (
    <AccesoProvider>
      <SuscripcionProvider>
        <div className="min-h-dvh bg-paper">
        <IntroSplash />
        <a
          href="#contenido"
          className="fixed left-4 top-4 z-[80] -translate-y-24 rounded-md bg-accent px-4 py-3 text-sm font-semibold text-surface shadow-sheet transition-transform duration-[var(--dur)] ease-paper focus:translate-y-0 focus-ring"
        >
          Saltar al contenido
        </a>

        <RailNav />

        <div className="flex min-h-dvh flex-col lg:pl-[248px]">
          <AppHeader className="lg:hidden" />

          <main
            id="contenido"
            className="mx-auto w-full max-w-content flex-1 px-3 pb-24 pt-4 sm:px-4 lg:px-6 lg:pb-8 lg:pt-6 safe-b"
          >
            <CargaInicialDatos />
            <EnlaceLead />
            <SessionGuard />
            <PerfilSync />
            <MotorNotificaciones />
            <MigrationNotice />
            <AvisoMultitenant />
            <BannerSoporte />
            <MonedaInicialGate />
            <RutaPorRol>{children}</RutaPorRol>
            <FooterLegal />
          </main>
        </div>

        <BottomNav />
        </div>
      </SuscripcionProvider>
    </AccesoProvider>
  );
}

/**
 * Shell de la app.
 *
 * La libreta solo se monta dentro de `AuthGate` (sesión de Google). Las rutas
 * públicas usan un shell mínimo, sin navegación ni datos de la cuenta.
 */
export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname() ?? "/";

  // El panel de superadmin tiene su propio shell (sidebar oscuro). Evitamos
  // montar el riel de la libreta para que la experiencia sea un command center.
  if (pathname.startsWith("/superadmin")) {
    return (
      <AuthGate>
        <AccesoProvider>
          <SuscripcionProvider>{children}</SuscripcionProvider>
        </AccesoProvider>
      </AuthGate>
    );
  }

  if (esRutaPublica(pathname)) {
    // Landing y demo traen su propio footer comercial; evitamos duplicarlo.
    const mostrarFooter = !["/login", "/inicio", "/demo"].includes(pathname);
    const esCatalogoPublico =
      pathname === "/catalogo" || pathname.startsWith("/catalogo/");
    return (
      <PublicShell
        mostrarFooter={mostrarFooter && !esSlugLandingPublico(pathname)}
        mostrarLinkCatalogo={esCatalogoPublico}
      >
        {children}
      </PublicShell>
    );
  }

  return (
    <AuthGate>
      <ProtectedShell>{children}</ProtectedShell>
    </AuthGate>
  );
}

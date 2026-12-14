import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ShieldCheck, Store } from "lucide-react";

import { DemoPanel } from "@/components/demo/demo-panel";
import { buttonVariants } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import { cargarPlanesLanding } from "@/lib/landingCache";
import { combinarPlanes } from "@/lib/planesComerciales";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Demo interactiva · GADU Control",
  description:
    "Probá el catálogo vivo de Couture Boutique: buscá por ocasión, armá tu consulta y mirá el mensaje que recibe la boutique por WhatsApp. Demo de solo lectura, sin crear cuenta.",
  robots: { index: false, follow: false },
};

// Fetch publicado desde la API con caché de 60s
async function obtenerDemoPublicado() {
  try {
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const response = await fetch(`${baseUrl}/api/superadmin/demo?public=true`, {
      next: { revalidate: 60 }, // ISR: revalidar cada 60s
      headers: { "Cache-Control": "public, max-age=60, s-maxage=60" },
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data || null;
  } catch {
    return null;
  }
}

export default async function DemoPage() {
  const planes = combinarPlanes(await cargarPlanesLanding());
  const planFreemium = planes.find((plan) => plan.id === "freemium");
  const planPro = planes.find((plan) => plan.id === "pro");
  const demoPublicado = await obtenerDemoPublicado();

  return (
    <div className="min-h-dvh bg-paper text-ink" data-neu="on">
      <header className="border-b border-line/70 bg-paper/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/inicio" className="focus-ring inline-flex items-center gap-2 rounded-md">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-ink font-display text-sm text-paper">
              P
            </span>
            <span className="font-display text-lg">GADU Control</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="hidden min-h-[40px] items-center rounded-md px-3 text-sm text-ink-2 transition hover:text-ink sm:inline-flex"
            >
              Ingresar
            </Link>
            <Link
              href="/registro"
              className={cn(buttonVariants({ variant: "primary", size: "sm" }), "gap-2")}
            >
              Empezar gratis
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            <Store aria-hidden="true" className="h-3.5 w-3.5" />
            Demo para boutiques
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs text-ink-2">
            <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
            Solo lectura · datos de ejemplo
          </span>
        </div>

        <div className="mb-7 max-w-2xl">
          <h1 className="font-display text-3xl leading-tight sm:text-4xl">
            Así vende una boutique con catálogo vivo.
          </h1>
          <p className="mt-3 text-base text-ink-2">
            Probá el catálogo como clienta: elegí una fecha simulada, buscá por
            ocasión, sumá productos a tu consulta y mirá el mensaje que recibe
            la boutique por WhatsApp. Todo es de ejemplo y no se guarda nada.
          </p>
        </div>

        <DemoPanel demoPublicado={demoPublicado} />

        <div className="mt-8 flex flex-col gap-4 rounded-xl border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-2xl">
            <p className="font-display text-xl">¿Querés tu propia boutique?</p>
            <p className="mt-1 text-sm text-ink-2">
              {planFreemium && planPro ? (
                <>
                  Plan Freemium gratis: {planFreemium.limiteProductos} productos,{" "}
                  {planFreemium.limiteEmpleados} empleado y{" "}
                  {planFreemium.limiteRevendedores} revendedor. Sin tarjeta ni
                  comisión por venta. Después, Pro desde{" "}
                  {formatMoney(planPro.precioArs)}/mes.
                </>
              ) : (
                "El tarifario no está disponible en este momento. Consultá los planes vigentes en la landing antes de contratar."
              )}
            </p>
            <p className="mt-1 text-xs text-ink-2">
              <Link href="/inicio#precios" className="font-semibold text-accent underline underline-offset-4">
                Ver los planes
              </Link>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/inicio"
              className={cn(buttonVariants({ variant: "outline", size: "md" }), "gap-2")}
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              Volver a la landing
            </Link>
            <Link
              href="/registro"
              className={cn(buttonVariants({ variant: "primary", size: "md" }), "gap-2")}
            >
              Empezar gratis
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>

      <footer className="border-t border-line/70 py-6 text-center text-xs text-ink-3">
        <p>GADU Control · demo de solo lectura · datos ficticios</p>
        <nav aria-label="Legales" className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1">
          <Link href="/terminos" className="hover:text-ink hover:underline">Términos</Link>
          <Link href="/privacidad" className="hover:text-ink hover:underline">Privacidad</Link>
          <Link href="/cookies" className="hover:text-ink hover:underline">Cookies</Link>
          <Link href="/aviso-legal" className="hover:text-ink hover:underline">Aviso legal</Link>
        </nav>
      </footer>
    </div>
  );
}
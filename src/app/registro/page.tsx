import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Check, ShieldCheck } from "lucide-react";

import { SolicitudAccesoForm } from "@/components/auth/SolicitudAccesoForm";
import { LogoGadu } from "@/components/layout/logo-gadu";
import { Card } from "@/components/ui/card";
import { PLANES_COMERCIALES } from "@/lib/planesComerciales";

/**
 * Paso previo al registro: filtra interesados y prepara la cuenta.
 *
 * El login de cuentas existentes sigue en `/login`; las invitaciones siguen
 * yendo a `/invitacion/<token>`. Acá sólo entran quienes quieren empezar la
 * arrancás con el Plan Freemium.
 */

export const metadata: Metadata = {
  title: "Empezá gratis con GADU Control — Plan Freemium",
  description:
    "Creá tu cuenta con Google y empezá con el Plan Freemium: 30 productos, 1 empleado y 1 revendedor. Sin tarjeta ni comisión por venta.",
  alternates: { canonical: "/registro" },
};

const INCLUYE = [
  "Catálogo público y link de venta",
  "Cuotas, cobros y recibos",
  "Comisiones y liquidaciones del equipo",
  "Cierre de caja y Bóveda",
  "Modo offline e instalación PWA",
] as const;

export default function RegistroPage() {
  const planFreemium = PLANES_COMERCIALES[0];
  const planPro = PLANES_COMERCIALES[1];
  const planPremium = PLANES_COMERCIALES[2];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <Link
          href="/inicio"
          className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-md px-1"
        >
          <LogoGadu alt="" className="h-7 w-auto shrink-0" />
          <span className="font-display text-[1.0625rem] font-semibold tracking-tight text-ink">
            GADU Control
          </span>
        </Link>

        <Link
          href="/login"
          className="focus-ring inline-flex min-h-[44px] items-center rounded-md px-3 text-sm font-semibold text-ink-2 hover:text-ink"
        >
          Iniciar sesión
        </Link>
      </header>

      <div className="mt-8 max-w-2xl">
        <Link
          href="/inicio"
          className="focus-ring inline-flex min-h-[40px] items-center gap-1.5 rounded-md text-sm font-semibold text-ink-2 hover:text-ink"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Volver a la landing
        </Link>
        <p className="mt-2 text-sm font-semibold text-accent">
          Plan Freemium
        </p>
        <h1 className="mt-2 font-display text-display-sm text-ink text-balance sm:text-display">
          Empezá con tu boutique.
        </h1>
        <p className="mt-3 max-w-prose text-body text-ink-2">
          Contanos lo básico antes de crear la cuenta: nos sirve para preparar
          tu espacio y entender cómo trabajás hoy. Después entrás con Google y
          arrancás con el Plan Freemium, sin tarjeta.
        </p>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)] lg:items-start">
        <SolicitudAccesoForm />

        <aside className="space-y-4">
          <Card>
            <div className="space-y-4 p-5">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  aria-hidden="true"
                  className="h-4 w-4 text-accent"
                  strokeWidth={2}
                />
                <h2 className="font-display text-h2 text-ink">
                  Tu plan Freemium incluye
                </h2>
              </div>

              <ul className="space-y-2 text-sm">
                {INCLUYE.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                      strokeWidth={2}
                    />
                    <span className="text-ink-2">{item}</span>
                  </li>
                ))}
              </ul>

              <hr className="rule" />

              <p className="text-sm text-ink-2">
                {planFreemium.limiteProductos} productos,{" "}
                {planFreemium.limiteEmpleados} empleado y{" "}
                {planFreemium.limiteRevendedores} revendedor. Gratis para
                siempre, sin tarjeta y sin comisión por venta.
              </p>
              <p className="text-xs text-ink-2">
                Cuando necesites más, pasá a {planPro.nombre} o{" "}
                {planPremium.nombre}. Consultá el tarifario vigente antes de
                contratar.{" "}
                <Link
                  href="/inicio#precios"
                  className="font-semibold text-accent underline underline-offset-4"
                >
                  Ver planes
                </Link>
              </p>
            </div>
          </Card>

          <Card>
            <div className="space-y-2 p-5">
              <h2 className="font-display text-h2 text-ink">
                Cuando necesites más
              </h2>
              <p className="text-sm text-ink-2">
                El Plan Freemium no vence y no se bloquea por falta de pago:
                solo aplican sus topes. Para publicar la landing o sumar más
                productos y equipo, pasás a Pro o Premium cuando quieras.
              </p>
              <p className="text-sm text-ink-2">
                Tus datos quedan en tu cuenta de Google y cada negocio está
                aislado del resto.
              </p>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}

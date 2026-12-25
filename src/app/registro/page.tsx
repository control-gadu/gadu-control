import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Check, ShieldCheck } from "lucide-react";

import { SolicitudAccesoForm } from "@/components/auth/SolicitudAccesoForm";
import { LogoGadu } from "@/components/layout/logo-gadu";
import { destinoDeIngreso } from "@/lib/authRoutes";
import { PLANES_COMERCIALES } from "@/lib/planesComerciales";
import { normalizarCodigoReferidoNegocio } from "@/lib/referidoNegocio";
import {
  normalizarOrigenGadu,
  origenDeBusqueda,
} from "@/lib/turnosContexto";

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
    "Creá tu cuenta con Google y empezá con el Plan Freemium: 30 productos, 1 empleado y 1 revendedor. Sin tarjeta.",
  alternates: { canonical: "/registro" },
};

const INCLUYE = [
  "Catálogo público y link de venta",
  "Cuotas, cobros y recibos",
  "Comisiones y liquidaciones del equipo",
  "Cierre de caja y Bóveda",
  "Modo offline e instalación PWA",
] as const;

function primerValor(valor: string | string[] | undefined): string | null {
  if (Array.isArray(valor)) return valor[0] ?? null;
  return valor ?? null;
}

export default async function RegistroPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const consulta = (await searchParams) ?? {};
  const nextBruto = primerValor(consulta.next);
  const origen =
    normalizarOrigenGadu(primerValor(consulta.origen)) ??
    origenDeBusqueda(nextBruto ?? "");
  const destinoNext = nextBruto ? destinoDeIngreso(nextBruto) : null;
  const nextSeguro =
    destinoNext && destinoNext !== "/" ? destinoNext : null;
  const referido = normalizarCodigoReferidoNegocio(
    primerValor(consulta.ref),
  );

  // Los enlaces internos no pierden el contexto del alta. `next` ya está
  // validado como ruta interna por `destinoDeIngreso`.
  const armarHref = (
    ruta: string,
    opciones: { next?: boolean; ref?: boolean } = {},
  ): string => {
    const url = new URL(ruta, "https://gadu.local");
    if (origen) url.searchParams.set("origen", origen);
    if (opciones.next && nextSeguro) {
      url.searchParams.set("next", nextSeguro);
    }
    if (opciones.ref && referido) url.searchParams.set("ref", referido);
    return `${url.pathname}${url.search}${url.hash}`;
  };
  const inicioHref = armarHref("/inicio", { ref: true });
  const preciosHref = armarHref("/inicio#precios", { ref: true });
  const loginHref = armarHref("/login", { next: true, ref: true });

  const planFreemium = PLANES_COMERCIALES[0];
  const planPro = PLANES_COMERCIALES[1];
  const planPremium = PLANES_COMERCIALES[2];

  return (
    <div className="relative isolate mx-auto w-full max-w-[1180px] pb-4 pt-2 sm:pt-4">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-10 -z-10 hidden h-[420px] w-[420px] rounded-full border-[44px] border-accent/10 lg:block"
      />

      <header className="border-b border-line pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href={inicioHref}
            className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-md px-1"
          >
            <LogoGadu alt="" className="h-9 w-auto shrink-0" />
            <span className="font-display text-lg font-semibold tracking-tight text-ink">
              GADU Control
            </span>
          </Link>

          <Link
            href={loginHref}
            className="focus-ring inline-flex min-h-[44px] items-center rounded-full border border-line-strong px-4 text-sm font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
          >
            Iniciar sesión
          </Link>
        </div>
      </header>

      <div className="mt-8 max-w-[820px] lg:mt-12">
        <Link
          href={inicioHref}
          className="focus-ring inline-flex min-h-[40px] items-center gap-1.5 rounded-md text-sm font-semibold text-ink-2 hover:text-ink"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Volver a la landing
        </Link>
        <p className="mt-3 flex items-center gap-2.5 text-[0.7rem] font-bold uppercase tracking-[0.18em] text-accent">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
          Plan Freemium
        </p>
        <h1 className="mt-3 max-w-[800px] font-display text-[clamp(2.8rem,5.6vw,4.7rem)] font-semibold leading-[0.94] tracking-[-0.045em] text-ink text-balance">
          Empezá con tu negocio.
        </h1>
        <p className="mt-4 max-w-[640px] text-[1.03rem] leading-[1.65] text-ink-2 sm:text-[1.12rem]">
          Contanos lo básico antes de crear la cuenta: nos sirve para preparar
          tu espacio y entender cómo trabajás hoy. Después entrás con Google y
          arrancás con el Plan Freemium, sin tarjeta.
        </p>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] lg:items-start lg:gap-8">
        <SolicitudAccesoForm
          origen={origen}
          next={nextSeguro}
          referido={referido}
        />

        <aside className="space-y-4 lg:sticky lg:top-6">
          <div className="relative overflow-hidden rounded-[24px] bg-ink p-6 text-paper">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-14 -top-16 h-44 w-44 rounded-full border-[22px] border-paper/10"
            />
            <div className="relative">
              <p className="flex items-center gap-2 text-[0.68rem] font-bold uppercase tracking-[0.18em] text-lime">
                <ShieldCheck aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
                Tu plan Freemium incluye
              </p>
              <h2 className="mt-3 font-display text-[2.1rem] font-semibold leading-[0.98] tracking-[-0.03em] text-paper">
                Empezás gratis.
                <br />
                Sin tarjeta.
              </h2>

              <ul className="mt-5 space-y-2.5 text-sm">
                {INCLUYE.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-lime"
                      strokeWidth={2}
                    />
                    <span className="text-paper/85">{item}</span>
                  </li>
                ))}
              </ul>

              <hr className="my-5 border-paper/15" />

              <p className="text-sm text-paper/85">
                {planFreemium.limiteProductos} productos,{" "}
                {planFreemium.limiteEmpleados} empleado y{" "}
                {planFreemium.limiteRevendedores} revendedor. Gratis para
                siempre y sin tarjeta.
              </p>
              <p className="mt-3 text-xs leading-relaxed text-paper/65">
                Cuando necesites más, pasá a {planPro.nombre} o{" "}
                {planPremium.nombre}. Consultá el tarifario vigente antes de
                contratar.{" "}
                <Link
                  href={preciosHref}
                  className="font-semibold text-lime underline underline-offset-4"
                >
                  Ver planes
                </Link>
              </p>
            </div>
          </div>

          <div className="rounded-[22px] border border-line bg-surface p-5">
            <div className="space-y-2.5">
              <h2 className="font-display text-[1.65rem] font-semibold leading-tight tracking-[-0.025em] text-ink">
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
          </div>
        </aside>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";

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
    <div className="mx-auto w-full max-w-[1180px] pb-6 pt-1 sm:pt-3">
      <header className="overflow-hidden rounded-[18px] bg-[#0b1311] text-[#f7f6f2]">
        <div className="flex min-h-[68px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-7">
          <Link
            href={inicioHref}
            className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-md"
          >
            <LogoGadu alt="" variant="noche" className="h-9 w-auto shrink-0" />
            <span className="font-display text-lg font-semibold tracking-tight text-[#f7f6f2]">
              GADU Control
            </span>
          </Link>

          <Link
            href={loginHref}
            className="focus-ring inline-flex min-h-[44px] items-center rounded-full border border-[#f7f6f2]/30 px-4 text-sm font-semibold text-[#f7f6f2] transition-colors hover:border-[#c9a45c] hover:text-[#c9a45c]"
          >
            Iniciar sesión
          </Link>
        </div>
      </header>

      <div className="mt-8 grid gap-8 lg:mt-11 lg:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] lg:items-start lg:gap-12">
        <div>
          <p className="flex items-center gap-2.5 text-[0.7rem] font-bold uppercase tracking-[0.18em] text-accent">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
            Plan Freemium
          </p>
          <h1 className="mt-3 font-display text-[clamp(2.55rem,4.8vw,4rem)] font-semibold leading-[0.9] tracking-[-0.05em] text-ink">
            Empezá gratis.
            <span className="block whitespace-nowrap text-accent">Dormí tranquilo.</span>
          </h1>
          <p className="mt-4 max-w-[360px] text-[1.02rem] leading-[1.58] text-ink-2">
            Contanos lo básico. El resto lo hacemos juntos.
          </p>

          <ul className="mt-6 space-y-2.5 text-sm">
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

          <hr className="my-5 max-w-[340px] border-line" />

          <p className="max-w-[340px] text-sm leading-[1.55] text-ink-2">
            {planFreemium.limiteProductos} productos,{" "}
            {planFreemium.limiteEmpleados} empleado y{" "}
            {planFreemium.limiteRevendedores} revendedor. Gratis para siempre y
            sin tarjeta.
          </p>
          <p className="mt-3 max-w-[340px] text-xs leading-relaxed text-ink-3">
            Cuando necesites más, pasá a {planPro.nombre} o {planPremium.nombre}.
            Consultá el tarifario vigente antes de contratar.{" "}
            <Link
              href={preciosHref}
              className="font-semibold text-accent underline underline-offset-4"
            >
              Ver planes
            </Link>
          </p>
          <p className="mt-6 text-sm text-ink-2">
            ¿Ya tenés cuenta?{" "}
            <Link
              href={loginHref}
              className="font-semibold text-accent underline underline-offset-4"
            >
              Iniciá sesión
            </Link>
          </p>
        </div>

        <div className="min-w-0">
          <SolicitudAccesoForm
            origen={origen}
            next={nextSeguro}
            referido={referido}
          />
        </div>
      </div>
    </div>
  );
}

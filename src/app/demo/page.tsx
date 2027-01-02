import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ShieldCheck, Store } from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { DemoPanel } from "@/components/demo/demo-panel";
import { destinoDeIngreso } from "@/lib/authRoutes";
import { formatMoney } from "@/lib/format";
import { cargarContadorPro } from "@/lib/contadorProServidor";
import { cargarPlanesLanding } from "@/lib/landingCache";
import { combinarPlanes } from "@/lib/planesComerciales";
import { precioMensualPro } from "@/lib/planProLanding";
import { normalizarCodigoReferidoNegocio } from "@/lib/referidoNegocio";
import {
  etiquetaOrigen,
  normalizarOrigenGadu,
  origenDeBusqueda,
  rutaConOrigen,
} from "@/lib/turnosContexto";

export const metadata: Metadata = {
  title: "Demo interactiva · GADU Control",
  description:
    "Probalo como cliente y entendelo como dueño: recorré un catálogo de ejemplo, sumá productos y mirá la consulta que llega por WhatsApp. Datos e imágenes de ejemplo, sin crear cuenta.",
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

function primerValor(valor: string | string[] | undefined): string | null {
  if (Array.isArray(valor)) return valor[0] ?? null;
  return valor ?? null;
}

export default async function DemoPage({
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
  const ref = normalizarCodigoReferidoNegocio(primerValor(consulta.ref));
  const hrefConOrigen = (ruta: string) =>
    (origen && rutaConOrigen(ruta, origen)) || ruta;
  const inicioHref = hrefConOrigen("/inicio");
  const preciosHref = hrefConOrigen("/inicio#precios");
  const contextoRegistro = new URLSearchParams();
  if (origen) contextoRegistro.set("origen", origen);
  if (nextSeguro) contextoRegistro.set("next", nextSeguro);
  if (ref) contextoRegistro.set("ref", ref);
  const contextoQuery = contextoRegistro.toString();
  const loginHref = contextoQuery ? `/login?${contextoQuery}` : "/login";
  const registroHref = contextoQuery
    ? `/registro?${contextoQuery}`
    : "/registro";
  const [planesNube, contador, demoPublicado] = await Promise.all([
    cargarPlanesLanding(),
    cargarContadorPro(),
    obtenerDemoPublicado(),
  ]);
  const planes = combinarPlanes(planesNube);
  const planFreemium = planes.find((plan) => plan.id === "freemium");
  const planPro = planes.find((plan) => plan.id === "pro");
  const precioPro = planPro ? precioMensualPro(contador, planPro) : null;

  return (
    <div
      data-bullion-publico="true"
      className="min-h-dvh overflow-x-clip bg-[#f7f6f2] font-sans text-[16px] leading-[1.6] text-[#121f1a]"
    >
      <header className="sticky top-0 z-40 border-b border-[#f7f6f2]/10 bg-[#0b1311]/95 text-[#f7f6f2] backdrop-blur-md">
        <div className="mx-auto flex h-[66px] w-[min(1200px,calc(100%-30px))] items-center justify-between gap-2 sm:w-[min(1200px,calc(100%-48px))] lg:h-[76px]">
          <Link
            href={inicioHref}
            className="focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-md"
            aria-label="GADU Control, volver al inicio"
          >
            <LogoGadu alt="" variant="noche" className="h-9 w-auto shrink-0" />
            <span className="whitespace-nowrap font-display text-[1.22rem] font-semibold leading-none tracking-[-0.02em] text-[#f7f6f2]">
              GADU{" "}
              <span className="font-sans text-[0.9rem] font-medium tracking-normal text-[#f7f6f2]/60">
                Control
              </span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href={loginHref}
              className="focus-ring hidden min-h-[44px] items-center rounded-md px-3 text-sm font-semibold text-[#f7f6f2]/65 transition-colors hover:text-[#f7f6f2] sm:inline-flex"
            >
              Ingresar
            </Link>
            <Link
              href={registroHref}
              className="focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[#c9a45c] px-3 py-2 text-[12px] font-bold text-[#121f1a] shadow-[0_3px_0_#07100d] transition hover:-translate-y-0.5 hover:bg-[#f7f6f2] motion-reduce:transition-none sm:px-4 sm:text-sm"
            >
              Crear mi cuenta gratis{" "}
              <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {etiquetaOrigen(origen) ? (
        <p
          role="status"
          className="border-b border-[#121f1a]/20 bg-[#c9a45c] px-4 py-2 text-center text-sm font-semibold text-[#121f1a]"
        >
          {etiquetaOrigen(origen)}
        </p>
      ) : null}

      <main>
        <section className="relative overflow-hidden bg-[#0b1311] text-[#f7f6f2]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-44 -top-56 h-[680px] w-[680px] rounded-full border border-[#c9a45c]/25"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-25 -top-35 h-[490px] w-[490px] rounded-full border border-[#c9a45c]/15"
          />

          <div className="relative mx-auto grid w-[min(1200px,calc(100%-30px))] gap-10 pb-24 pt-7 sm:w-[min(1200px,calc(100%-48px))] sm:gap-12 sm:pb-28 sm:pt-10 lg:grid-cols-[1.04fr_0.96fr] lg:items-center lg:pb-32 lg:pt-12">
            <div className="relative z-10">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold">
                <span className="inline-flex items-center gap-1.5 text-[#c9a45c]">
                  <Store aria-hidden="true" className="h-4 w-4" />
                  Demo para comercios
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#f7f6f2]/65">
                  <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                  Solo lectura · fotos y datos de ejemplo
                </span>
              </div>

              <h1 className="mt-5 max-w-[700px] font-display text-[clamp(2.8rem,5.9vw,5.4rem)] font-semibold leading-[0.9] tracking-[-0.05em] text-[#f7f6f2]">
                Probá la caja.
                <span className="block text-[#c9a45c]">Desde adentro.</span>
              </h1>
              <p className="mt-5 max-w-[430px] text-[1.04rem] leading-[1.58] text-[#f7f6f2]/72 sm:text-[1.15rem]">
                Catálogo, ventas y cierre en dos toques. Con datos de ejemplo,
                sin crear cuenta.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3 sm:gap-4">
                <a
                  href="#demo-interactiva"
                  className="focus-ring inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[10px] bg-[#c9a45c] px-5 py-3 text-sm font-bold text-[#121f1a] shadow-[0_3px_0_#07100d] transition hover:-translate-y-0.5 hover:bg-[#f7f6f2] motion-reduce:transition-none"
                >
                  Ir a la demo <span aria-hidden="true">↓</span>
                </a>
                <Link
                  href={inicioHref}
                  className="focus-ring inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[10px] border border-[#f7f6f2]/30 px-5 py-3 text-sm font-bold text-[#f7f6f2] transition-colors hover:border-[#c9a45c] hover:text-[#c9a45c] motion-reduce:transition-none"
                >
                  Volver al inicio
                </Link>
              </div>

              <p className="mt-5 text-sm text-[#f7f6f2]/55">
                Probá el catálogo como cliente. Nada se guarda ni se envía.
              </p>
            </div>

            <div className="relative z-10 mx-auto hidden w-full max-w-[480px] lg:block lg:justify-self-end">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-0 top-8 hidden h-[360px] w-[360px] rounded-full border border-dashed border-[#c9a45c]/35 sm:block"
              />
              <div className="relative mx-auto w-[min(100%,276px)] rotate-[2.8deg] rounded-[21px] bg-[#ffffff] p-1.5 shadow-[0_27px_50px_-19px_rgba(0,0,0,0.75)] sm:w-[292px]">
                <Image
                  src="/inicio/capturas/demo-ventas-390x520.png"
                  alt="Ventas de ejemplo en la demo: totales del día, efectivo, transferencias y movimientos."
                  width={390}
                  height={520}
                  priority
                  sizes="(min-width: 640px) 292px, 276px"
                  className="h-auto w-full rounded-[15px]"
                />
              </div>
              <div className="absolute -bottom-1 left-2 z-10 rotate-[-5deg] rounded-[3px] bg-[#c9a45c] px-4 py-3 font-display text-[1.2rem] font-semibold leading-none tracking-[-0.025em] text-[#121f1a] shadow-[0_14px_24px_-14px_rgba(0,0,0,0.55)] sm:left-6">
                Dos toques.
              </div>
            </div>
          </div>
        </section>

        <section
          id="demo-interactiva"
          aria-label="Demo interactiva de GADU Control"
          className="relative z-10 -mt-7 scroll-mt-24 rounded-t-[30px] bg-[#f7f6f2] pb-16 pt-10 sm:pb-20 sm:pt-12 lg:pb-[96px] lg:pt-14"
        >
          <div className="mx-auto w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
            <DemoPanel
              demoPublicado={demoPublicado}
              registroHref={registroHref}
            />
          </div>
        </section>
      </main>

      <section
        aria-labelledby="demo-cierre-titulo"
        className="relative overflow-hidden bg-[#0b1311] py-14 text-[#f7f6f2] sm:py-16 lg:py-20"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-28 -top-40 h-[380px] w-[380px] rounded-full border-[32px] border-[#f7f6f2]/10"
        />
        <div className="relative mx-auto grid w-[min(1200px,calc(100%-30px))] gap-8 sm:w-[min(1200px,calc(100%-48px))] lg:grid-cols-[1fr_auto] lg:items-end lg:gap-12">
          <div>
            <p className="inline-flex items-center gap-2 text-[0.72rem] font-bold uppercase tracking-[0.18em] text-[#c9a45c]">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#c9a45c]" />
              ¿Te gustó lo que viste?
            </p>
            <h2
              id="demo-cierre-titulo"
              className="mt-4 max-w-[760px] font-display text-[2.6rem] font-semibold leading-[0.93] tracking-[-0.045em] sm:text-[3.5rem] lg:text-[4.25rem]"
            >
              Tu negocio también puede verse así de ordenado.
            </h2>
            <p className="mt-4 max-w-[680px] text-[1.02rem] leading-[1.65] text-[#f7f6f2]/75">
              {planFreemium && planPro ? (
                <>
                  Plan Freemium gratis: {planFreemium.limiteProductos} productos,{" "}
                  {planFreemium.limiteEmpleados} empleado y{" "}
                  {planFreemium.limiteRevendedores} revendedor. Sin tarjeta.
                  Después, Pro desde{" "}
                  {formatMoney(precioPro ?? planPro.precioArs)}/mes.
                </>
              ) : (
                "El tarifario no está disponible en este momento. Consultá los planes vigentes en la landing antes de contratar."
              )}
            </p>
            {contador && planPro ? (
              <p className="mt-1.5 text-sm font-semibold text-[#f7f6f2]/80">
                Cupo {contador.siguienteCupo} · {contador.tramoEtiqueta}
                {precioPro !== null && precioPro < planPro.precioArs
                  ? ` · Tarifa estándar ${formatMoney(planPro.precioArs)}/mes`
                  : ""}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row lg:flex-col lg:items-stretch">
            <Link
              href={preciosHref}
              className="focus-ring inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-[#f7f6f2]/40 px-5 py-3 text-sm font-bold text-[#f7f6f2] transition-colors hover:border-[#f7f6f2] hover:bg-[#f7f6f2]/10 motion-reduce:transition-none"
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              Volver a los planes
            </Link>
            <Link
              href={registroHref}
              className="focus-ring inline-flex min-h-[52px] items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#c9a45c] px-6 py-3 text-sm font-bold text-[#121f1a] shadow-[0_4px_0_#07100d] transition hover:-translate-y-0.5 hover:bg-[#f7f6f2] motion-reduce:transition-none"
            >
              Crear mi cuenta gratis
              <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#121f1a]/15 bg-[#f7f6f2] py-7 text-center text-sm text-[#46534c]">
        <div className="mx-auto w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
          <p className="font-semibold text-[#121f1a]">
            GADU Control · demo de solo lectura · datos ficticios
          </p>
          <nav
            aria-label="Legales"
            className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1"
          >
            <Link href={hrefConOrigen("/terminos")} className="hover:text-[#121f1a] hover:underline">
              Términos
            </Link>
            <Link href={hrefConOrigen("/privacidad")} className="hover:text-[#121f1a] hover:underline">
              Privacidad
            </Link>
            <Link href={hrefConOrigen("/cookies")} className="hover:text-[#121f1a] hover:underline">
              Cookies
            </Link>
            <Link href={hrefConOrigen("/aviso-legal")} className="hover:text-[#121f1a] hover:underline">
              Aviso legal
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

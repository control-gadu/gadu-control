import type { Metadata } from "next";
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
    <div className="min-h-dvh overflow-x-clip bg-[#f4efe4] font-sans text-[16px] leading-[1.6] text-[#14251f]">
      <header className="sticky top-0 z-40 border-b border-[#d8cebb] bg-[#f4efe4]/95 backdrop-blur-md">
        <div className="mx-auto flex h-[66px] w-[min(1200px,calc(100%-30px))] items-center justify-between gap-2 sm:w-[min(1200px,calc(100%-48px))] lg:h-[76px]">
          <Link
            href={inicioHref}
            className="focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-md"
            aria-label="GADU Control, volver al inicio"
          >
            <LogoGadu alt="" className="h-9 w-auto shrink-0" />
            <span className="whitespace-nowrap font-display text-[1.22rem] font-semibold leading-none tracking-[-0.02em] text-[#14251f]">
              GADU{" "}
              <span className="font-sans text-[0.9rem] font-medium tracking-normal text-[#6c6c5f]">
                Control
              </span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href={loginHref}
              className="focus-ring hidden min-h-[44px] items-center rounded-md px-3 text-sm font-semibold text-[#3f5147] transition-colors hover:text-[#14251f] sm:inline-flex"
            >
              Ingresar
            </Link>
            <Link
              href={registroHref}
              className="focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#14251f] px-3 py-2 text-[12px] font-bold text-[#fffaf0] shadow-[0_3px_0_#b9ad99] transition hover:-translate-y-0.5 motion-reduce:transition-none sm:px-4 sm:text-sm"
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
          className="border-b border-[#14251f]/20 bg-[#2d4fe3] px-4 py-2 text-center text-sm font-semibold text-[#fffaf0]"
        >
          {etiquetaOrigen(origen)}
        </p>
      ) : null}

      <main>
        <section className="relative overflow-hidden bg-[#f4efe4] pt-10 sm:pt-14 lg:pt-[76px]">
          <div className="mx-auto grid w-[min(1200px,calc(100%-30px))] gap-9 pb-10 sm:w-[min(1200px,calc(100%-48px))] sm:pb-12 lg:grid-cols-[1.04fr_0.96fr] lg:items-end lg:gap-12 lg:pb-14">
            <div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold">
                <span className="inline-flex items-center gap-1.5 text-[#2442b8]">
                  <Store aria-hidden="true" className="h-4 w-4" />
                  Demo para comercios
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#5c6258]">
                  <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                  Solo lectura · fotos y datos de ejemplo
                </span>
              </div>

              <h1 className="mt-5 max-w-[740px] font-display text-[2.8rem] font-semibold leading-[0.92] tracking-[-0.05em] text-[#14251f] sm:text-[3.6rem] lg:text-[3.9rem] xl:text-[4.15rem]">
                Probalo como cliente.{" "}
                <span className="block text-[#2d4fe3]">
                  Entendelo como dueño.
                </span>
              </h1>
              <p className="mt-5 max-w-[640px] text-[1.06rem] leading-[1.65] text-[#5c6258] sm:text-[1.16rem]">
                Antes de crear tu cuenta, recorré un negocio de ejemplo. Elegí
                una fecha, buscá por ocasión, sumá productos y mirá la consulta
                que recibiría el comercio por WhatsApp. En Ventas y Caja ves el
                mismo día desde tu lado.
              </p>
              <p className="mt-3 max-w-[600px] text-sm font-medium leading-[1.6] text-[#6c6c5f]">
                Probá el catálogo como cliente. Nada se guarda ni se envía: es
                una demo de solo lectura.
              </p>
            </div>

            <div className="hidden border-t border-[#14251f]/20 pt-4 lg:block lg:w-[370px] lg:justify-self-end">
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.18em] text-[#2442b8]">
                Tu recorrido
              </p>
              <ol className="mt-3 grid gap-3.5">
                {[
                  [
                    "01",
                    "Elegí una fecha",
                    "Navidad, Día de la Madre, Reyes o esta semana.",
                  ],
                  [
                    "02",
                    "Armá tu consulta",
                    "Sumá productos y escribí lo que le preguntarías.",
                  ],
                  [
                    "03",
                    "Mirá el mensaje",
                    "Se arma igual que el WhatsApp real. Nada se envía.",
                  ],
                ].map(([numero, titulo, texto]) => (
                  <li key={numero} className="flex gap-3">
                    <span className="w-7 shrink-0 font-display text-[1.55rem] font-semibold leading-none text-[#2d4fe3]">
                      {numero}
                    </span>
                    <div>
                      <p className="text-sm font-bold leading-snug">{titulo}</p>
                      <p className="mt-0.5 text-sm leading-[1.5] text-[#5c6258]">
                        {texto}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section
          aria-label="Demo interactiva de GADU Control"
          className="bg-[#f4efe4] pb-16 sm:pb-20 lg:pb-[96px]"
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
        className="relative overflow-hidden bg-[#2d4fe3] py-14 text-[#fffaf0] sm:py-16 lg:py-20"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-28 -top-40 h-[380px] w-[380px] rounded-full border-[32px] border-[#fffaf0]/15"
        />
        <div className="relative mx-auto grid w-[min(1200px,calc(100%-30px))] gap-8 sm:w-[min(1200px,calc(100%-48px))] lg:grid-cols-[1fr_auto] lg:items-end lg:gap-12">
          <div>
            <p className="inline-flex items-center gap-2 text-[0.72rem] font-bold uppercase tracking-[0.18em] text-[#fffaf0]">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#d8f36a]" />
              ¿Te gustó lo que viste?
            </p>
            <h2
              id="demo-cierre-titulo"
              className="mt-4 max-w-[760px] font-display text-[2.6rem] font-semibold leading-[0.93] tracking-[-0.045em] sm:text-[3.5rem] lg:text-[4.25rem]"
            >
              Tu negocio también puede verse así de ordenado.
            </h2>
            <p className="mt-4 max-w-[680px] text-[1.02rem] leading-[1.65] text-[#eef1ff]">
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
              <p className="mt-1.5 text-sm font-semibold text-[#eef1ff]">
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
              className="focus-ring inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-[#fffaf0]/50 px-5 py-3 text-sm font-bold text-[#fffaf0] transition-colors hover:border-[#fffaf0] hover:bg-[#fffaf0]/10 motion-reduce:transition-none"
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              Volver a los planes
            </Link>
            <Link
              href={registroHref}
              className="focus-ring inline-flex min-h-[52px] items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#14251f] px-6 py-3 text-sm font-bold text-[#fffaf0] shadow-[0_4px_0_#b9ad99] transition hover:-translate-y-0.5 motion-reduce:transition-none"
            >
              Crear mi cuenta gratis
              <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#14251f]/15 bg-[#f4efe4] py-7 text-center text-sm text-[#5c6258]">
        <div className="mx-auto w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
          <p className="font-semibold text-[#14251f]">
            GADU Control · demo de solo lectura · datos ficticios
          </p>
          <nav
            aria-label="Legales"
            className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1"
          >
            <Link href={hrefConOrigen("/terminos")} className="hover:text-[#14251f] hover:underline">
              Términos
            </Link>
            <Link href={hrefConOrigen("/privacidad")} className="hover:text-[#14251f] hover:underline">
              Privacidad
            </Link>
            <Link href={hrefConOrigen("/cookies")} className="hover:text-[#14251f] hover:underline">
              Cookies
            </Link>
            <Link href={hrefConOrigen("/aviso-legal")} className="hover:text-[#14251f] hover:underline">
              Aviso legal
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

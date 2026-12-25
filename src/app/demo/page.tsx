import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ShieldCheck, Store } from "lucide-react";

import { DemoPanel } from "@/components/demo/demo-panel";
import { buttonVariants } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Demo interactiva · GADU Control",
  description:
    "Probá la demo interactiva de GADU Control: buscá por ocasión, armá tu consulta y mirá el mensaje que recibe el comercio por WhatsApp. Datos e imágenes de ejemplo, sin crear cuenta.",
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
    <div className="min-h-dvh bg-paper text-ink">
      <header className="border-b border-line/70 bg-paper/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-3 sm:px-6">
          <Link href={inicioHref} className="focus-ring inline-flex items-center gap-2 rounded-md">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-ink font-display text-sm text-paper">
              P
            </span>
            <span className="whitespace-nowrap font-display text-xl sm:text-h2">
              GADU Control
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href={loginHref}
              className="hidden min-h-[40px] items-center rounded-md px-3 text-sm text-ink-2 transition hover:text-ink sm:inline-flex"
            >
              Ingresar
            </Link>
            <Link
              href={registroHref}
              className={cn(
                buttonVariants({ variant: "primary", size: "sm" }),
                "gap-1.5 px-2.5 sm:gap-2 sm:px-3",
              )}
            >
              Crear mi cuenta gratis
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        {etiquetaOrigen(origen) ? (
          <p
            role="status"
            className="mb-4 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2 text-sm text-accent"
          >
            {etiquetaOrigen(origen)}
          </p>
        ) : null}

        <div className="mb-6 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-sm font-medium text-accent">
            <Store aria-hidden="true" className="h-3.5 w-3.5" />
            Demo para comercios
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-sm text-ink-2">
            <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
            Solo lectura · fotos y datos de ejemplo
          </span>
        </div>

        <div className="mb-7 max-w-2xl">
          <h1 className="font-display text-title">
            Así vende un comercio con catálogo vivo.
          </h1>
          <p className="mt-3 text-body text-ink-2">
            Probá el catálogo como cliente: elegí una fecha simulada, buscá por
            ocasión, sumá productos a tu consulta y mirá el mensaje que recibe
            el comercio por WhatsApp. Todo es de ejemplo y no se guarda nada.
          </p>
          <p className="mt-2 max-w-prose text-sm font-semibold text-ink">
            Así lo ve tu cliente. En Ventas y Caja ves lo que verías vos.
          </p>
        </div>

        <DemoPanel demoPublicado={demoPublicado} registroHref={registroHref} />

        <div className="mt-8 flex flex-col gap-4 border-y border-line py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-2xl">
            <p className="font-display text-h2">¿Querés tu propio negocio?</p>
            <p className="mt-1 text-sm text-ink-2">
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
              <p className="mt-1 text-sm text-ink-2">
                Cupo {contador.siguienteCupo} · {contador.tramoEtiqueta}
                {precioPro !== null && precioPro < planPro.precioArs
                  ? ` · Tarifa estándar ${formatMoney(planPro.precioArs)}/mes`
                  : ""}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={preciosHref}
              className={cn(buttonVariants({ variant: "outline", size: "md" }), "gap-2")}
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              Volver a los planes
            </Link>
            <Link
              href={registroHref}
              className={cn(buttonVariants({ variant: "primary", size: "md" }), "gap-2")}
            >
              Crear mi cuenta gratis
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>

      <footer className="border-t border-line/70 py-6 text-center text-sm text-ink-2">
        <p>GADU Control · demo de solo lectura · datos ficticios</p>
        <nav aria-label="Legales" className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1">
          <Link href={hrefConOrigen("/terminos")} className="hover:text-ink hover:underline">Términos</Link>
          <Link href={hrefConOrigen("/privacidad")} className="hover:text-ink hover:underline">Privacidad</Link>
          <Link href={hrefConOrigen("/cookies")} className="hover:text-ink hover:underline">Cookies</Link>
          <Link href={hrefConOrigen("/aviso-legal")} className="hover:text-ink hover:underline">Aviso legal</Link>
        </nav>
      </footer>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { LandingConModo } from "@/components/landing/landing-con-modo";
import { buttonVariants } from "@/components/ui/button";
import { imagenParaCompartir } from "@/components/catalogo/helpers";
import { descripcionLanding } from "@/lib/landing";
import { consultarLandingPublica } from "@/lib/landingNube";
import { MARCA, urlLandingComercio, urlPublica } from "@/lib/marca";
import { normalizarOrigenGadu, rutaConOrigen } from "@/lib/turnosContexto";
import { cn } from "@/lib/utils";

/**
 * Landing pública del comercio: `https://gaducontrol.vercel.app/<slug>`.
 *
 * Sólo se publica con Plan Pro (`landing_publica` valida en el servidor). En
 * Plan Gratis la ruta existe pero no muestra el contenido: invita a activar el
 * plan. La lectura usa la anon key y una RPC SECURITY DEFINER.
 */

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface LandingPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const leerLanding = cache(consultarLandingPublica);

export async function generateMetadata({
  params,
}: LandingPageProps): Promise<Metadata> {
  const { slug } = await params;
  const estado = await leerLanding(slug);

  if (!estado.ok || !estado.landing) {
    return {
      title: "Página no disponible — GADU Control",
      robots: { index: false, follow: false },
    };
  }

  const landing = estado.landing;
  const descripcion = descripcionLanding(
    landing.nombreNegocio,
    landing.descripcion,
  );
  const imagenNegocio = imagenParaCompartir(
    [landing.logoUrl, landing.portadaUrl].concat(
      landing.portadaMovilUrl ? [landing.portadaMovilUrl] : [],
    ),
    MARCA.siteUrl,
  );
  const imagen = imagenNegocio ?? urlPublica(MARCA.logoCompartir);
  const canonical = urlLandingComercio(landing.slug) ?? undefined;

  return {
    title: `${landing.nombreNegocio} — GADU Control`,
    description: descripcion,
    alternates: canonical ? { canonical } : undefined,
    openGraph: {
      title: landing.nombreNegocio,
      description: descripcion,
      type: "website",
      siteName: landing.nombreNegocio,
      locale: "es_AR",
      images: [
        {
          url: imagen,
          alt: landing.nombreNegocio,
          ...(imagenNegocio ? {} : { width: 1200, height: 630 }),
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: landing.nombreNegocio,
      description: descripcion,
      images: [imagen],
    },
  };
}

function NoDisponible({ motivo }: { motivo?: string }) {
  const esNoPublicada = motivo === "no_publicada";
  const esInexistente = motivo === "no_existe" || motivo === "slug_invalido";

  return (
    <div className="flex min-h-[62vh] flex-col items-center justify-center py-10 text-center">
      <LogoGadu alt="" className="h-12 w-auto" />
      <span className="mt-2 font-display text-lg font-semibold tracking-tight text-ink">
        GADU Control
      </span>

      <p className="eyebrow mt-6">Página web</p>
      <h1 className="mt-3 max-w-xl font-display text-display-sm text-ink">
        {esInexistente
          ? "No encontramos esta página"
          : esNoPublicada
            ? "Esta página todavía no está publicada"
            : "No pudimos cargar la página"}
      </h1>
      <p className="mt-3 max-w-md text-sm text-ink-2">
        {esInexistente
          ? "El link puede estar incompleto o haber cambiado. Pedile a quien te lo compartió que te lo mande de nuevo."
          : esNoPublicada
            ? "El comercio todavía no publicó su página web. Mientras tanto podés ver el catálogo desde el link que te compartieron."
            : "Fue un problema momentáneo de conexión. Probá de nuevo en unos segundos."}
      </p>

      <div className="mt-7 flex flex-wrap justify-center gap-2">
        <Link
          href="/inicio"
          className={cn(buttonVariants({ variant: "outline" }), "gap-2")}
        >
          Conocé GADU Control
        </Link>
      </div>
    </div>
  );
}

export default async function LandingPage({
  params,
  searchParams,
}: LandingPageProps) {
  const { slug } = await params;
  const consulta = await searchParams;
  const origen = normalizarOrigenGadu(consulta.origen);
  const estado = await leerLanding(slug);

  if (!estado.ok || !estado.landing) {
    return <NoDisponible motivo={estado.motivo} />;
  }

  const landing = origen
    ? {
        ...estado.landing,
        catalogoUrl:
          rutaConOrigen(estado.landing.catalogoUrl, origen) ??
          estado.landing.catalogoUrl,
      }
    : estado.landing;

  return (
    <div className="py-4 sm:py-6">
      <LandingConModo landing={landing} origen={origen} className="shadow-paper" />
    </div>
  );
}

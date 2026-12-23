import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { EncabezadoCatalogo } from "@/components/catalogo/encabezado-catalogo";
import { ErrorCatalogo } from "@/components/catalogo/error-catalogo";
import { SinProductos } from "@/components/catalogo/sin-productos";
import { TemaCatalogo } from "@/components/catalogo/tema-catalogo";
import { CatalogoConReservasLocales } from "@/components/catalogo/catalogo-con-reservas-locales";
import { BannerAvisoCatalogo } from "@/components/catalogo/banner-aviso-catalogo";
import type { PedidoInicialCatalogo } from "@/components/catalogo/vidriera-catalogo";
import {
  descripcionCatalogo,
  imagenParaCompartir,
} from "@/components/catalogo/helpers";
import {
  esVendedorPublico,
  limpiarNombreVendedor,
  linkWhatsappNegocio,
  normalizarReferido,
  productosVisibles,
  referenciaInternaDe,
  urlCatalogo,
} from "@/lib/catalogo";
import { consultarCatalogoPublico } from "@/lib/catalogoNube";
import { consultarCombosPublicos } from "@/lib/combosNube";
import { MARCA, urlPublica } from "@/lib/marca";
import { consultarFavoritosTop } from "@/lib/favoritosNube";
import { consultarSondeoActivo } from "@/lib/sondeosNube";
import { consultarPromoActiva, consultarPromosActivas } from "@/lib/promoNube";
import { consultarTesteoActivo } from "@/lib/testeosNube";
import { EventosCatalogo } from "@/components/catalogo/EventosCatalogo";
import { obtenerDatosVendedor } from "@/lib/vendedoresNube";
import { parsearItemsPrecarga } from "@/lib/ventaPrecarga";

/**
 * Catálogo público de un negocio: la vidriera que se comparte por WhatsApp.
 *
 * Es un Server Component puro: no usa estado ni APIs del navegador. La clienta
 * entra sin cuenta, ve la colección y consulta por WhatsApp. La lectura se hace
 * en cada request (`force-dynamic`) porque el stock y los precios cambian desde
 * el panel privado.
 *
 * `cache` memoiza la lectura por request: `generateMetadata` y la página piden
 * el mismo catálogo y se golpea la RPC una sola vez.
 */

export const dynamic = "force-dynamic";
// Sin caché de datos: los combos y el stock se ven al instante.
export const revalidate = 0;

interface CatalogoPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const leerCatalogo = cache(consultarCatalogoPublico);

export async function generateMetadata({
  params,
}: CatalogoPageProps): Promise<Metadata> {
  const { slug } = await params;
  const estado = await leerCatalogo(slug);

  if (estado.estado !== "ok") {
    // Ni un catálogo inexistente ni un error de carga deben indexarse ni
    // mostrarse lindo al compartirlos: el link no tiene contenido.
    return {
      title: "Catálogo no disponible",
      robots: { index: false, follow: false },
    };
  }

  const { negocio, productos } = estado.datos;
  const visibles = productosVisibles(productos);
  const titulo = `${negocio.nombre_negocio} — Catálogo`;
  const descripcion = descripcionCatalogo(
    negocio.nombre_negocio,
    visibles.length,
    // Si no hay un WhatsApp válido, la metadata no promete ese canal.
    linkWhatsappNegocio(negocio.telefono, negocio.nombre_negocio) !== null,
  );
  const imagen =
    imagenParaCompartir(
      [negocio.logo_url, ...visibles.map((producto) => producto.imagen_url)],
      MARCA.siteUrl,
    ) ?? urlPublica(MARCA.logoCompartir);

  return {
    title: titulo,
    description: descripcion,
    alternates: { canonical: urlCatalogo(negocio.slug) },
    openGraph: {
      title: titulo,
      description: descripcion,
      type: "website",
      siteName: negocio.nombre_negocio,
      locale: "es_AR",
      images: [{ url: imagen, alt: `Catálogo de ${negocio.nombre_negocio}` }],
    },
    twitter: {
      card: "summary_large_image",
      title: titulo,
      description: descripcion,
      images: [imagen],
    },
  };
}

export default async function CatalogoPublicoPage({
  params,
  searchParams,
}: CatalogoPageProps) {
  const { slug } = await params;
  const consulta = await searchParams;
  const referido = normalizarReferido(
    typeof consulta.ref === "string" ? consulta.ref : null,
  );
  // El enlace multi-ítem de WhatsApp entra por acá con `?items=…&vender=1`:
  // primero se muestra el pedido en la vidriera y recién desde su barra se
  // abre la app de ventas. Solo IDs/cantidades y params de plan/promo; sin PII.
  const pedidoParseado =
    consulta.vender === "1" && typeof consulta.items === "string"
      ? parsearItemsPrecarga(consulta.items)
      : null;
  const pedidoInicial: PedidoInicialCatalogo | null =
    pedidoParseado && pedidoParseado.items.length > 0
      ? {
          items: pedidoParseado.items,
          descartados: pedidoParseado.descartados,
          duplicados: pedidoParseado.duplicados,
          truncado: pedidoParseado.truncado,
          cuotas: typeof consulta.cuotas === "string" ? consulta.cuotas : null,
          monto: typeof consulta.monto === "string" ? consulta.monto : null,
          promo: consulta.promo === "1",
          promoCuotas:
            typeof consulta.promo_cuotas === "string"
              ? consulta.promo_cuotas
              : null,
          promoMonto:
            typeof consulta.promo_monto === "string"
              ? consulta.promo_monto
              : null,
        }
      : null;
  // F2: link directo a un combo (`?combo=<slug>`); se valida en la vidriera.
  const comboInicial =
    typeof consulta.combo === "string"
      ? consulta.combo.trim().slice(0, 80) || null
      : null;
  const ocasionInicial =
    typeof consulta.ocasion === "string"
      ? consulta.ocasion.trim().toLowerCase().slice(0, 40) || null
      : null;
  // Vista dedicada de novedades: se resuelve con el mismo payload, sin RPC extra.
  const nuevosInicial = consulta.nuevos === "1";
  const datos = await leerCatalogo(slug);

  // Fase 45: 404 sólo si el catálogo realmente no existe. Un fallo de la RPC
  // (columnas sin aplicar, red) se muestra como error, no como "no existe".
  if (datos.estado === "no_existe") notFound();
  if (datos.estado === "error") return <ErrorCatalogo />;

  const { negocio, productos } = datos.datos;
  const visibles = productosVisibles(productos);

  // Fase 51 / E1: si el link vino de una vendedora, se muestra su nombre en el
  // encabezado. La RPC valida que sea miembro activo del negocio; si no, null.
  // Fase 54: sólo la revendedora es pública; una empleada deja referencia
  // interna y el WhatsApp va al negocio.
  // Las consultas públicas son independientes entre sí: se piden en paralelo
  // (antes sumaban 7 round trips secuenciales al TTFB del catálogo).
  const [vendedor, combos, sondeo, testeo, promos, favoritosTop] = await Promise.all([
    referido
      ? obtenerDatosVendedor(negocio.slug, referido).catch((error) => {
          console.warn("[Catalogo] Error obteniendo datos de vendedor:", error);
          return null;
        })
      : Promise.resolve(null),
    (async () => {
      try {
        const combosPublicos = await consultarCombosPublicos(
          negocio.slug,
          visibles,
          negocio.id,
        );
        return combosPublicos.estado === "ok" ? combosPublicos.combos : [];
      } catch (error) {
        console.warn("[Catalogo] Error obteniendo combos:", error);
        return [];
      }
    })(),
    (async () => {
      try {
        const sondeoPublico = await consultarSondeoActivo(negocio.slug);
        return sondeoPublico.estado === "ok" ? sondeoPublico.sondeo : null;
      } catch (error) {
        console.warn("[Catalogo] Error obteniendo sondeo:", error);
        return null;
      }
    })(),
    (async () => {
      try {
        const testeoPublico = await consultarTesteoActivo(negocio.slug);
        return testeoPublico.estado === "ok" ? testeoPublico.testeo : null;
      } catch (error) {
        console.warn("[Catalogo] Error obteniendo testeo:", error);
        return null;
      }
    })(),
    (async () => {
      try {
        const promosPublicas = await consultarPromosActivas(negocio.slug);
        if (promosPublicas.estado === "ok") return promosPublicas.promos;
        if (promosPublicas.estado === "no_sql") {
          const promoAnterior = await consultarPromoActiva(negocio.slug);
          return promoAnterior.estado === "ok" && promoAnterior.promo
            ? [promoAnterior.promo]
            : [];
        }
        return [];
      } catch (error) {
        console.warn("[Catalogo] Error obteniendo promos:", error);
        return [];
      }
    })(),
    (async () => {
      try {
        const favoritosPublicos = await consultarFavoritosTop(negocio.slug);
        return favoritosPublicos.estado === "ok" ? favoritosPublicos.productos : [];
      } catch (error) {
        console.warn("[Catalogo] Error obteniendo favoritos:", error);
        return [];
      }
    })(),
  ] as const);

  // Fase 51 / E1 / 54: si el link vino de una vendedora, se muestra su nombre.
  const vendedorPublico = esVendedorPublico(vendedor?.rol);
  const vendedorNombre = vendedorPublico
    ? limpiarNombreVendedor(vendedor?.nombre)
    : null;
  const referenciaInterna = referenciaInternaDe(vendedor?.rol, vendedor?.nombre);

  return (
    <TemaCatalogo tema={negocio.tema_catalogo} modoInicial={negocio.modo_catalogo} slug={negocio.slug}>
      <div className="pb-4 sm:pb-6">
      <EncabezadoCatalogo
        negocio={negocio}
        cantidadProductos={visibles.length}
        vendedorNombre={vendedorNombre}
      />

      {/* Aviso importante del catálogo (si el dueño lo tiene activo) */}
      <BannerAvisoCatalogo
        texto={negocio.aviso_catalogo ?? ""}
        activo={negocio.aviso_catalogo_activo === true}
        slug={negocio.slug}
        modo={negocio.modo_catalogo}
      />

      {/* Eventos promocionales (solo si hay evento vigente) */}
      <EventosCatalogo
        negocioSlug={negocio.slug}
        maxItems={4}
        productosCatalogo={visibles}
      />

      {visibles.length === 0 ? (
        <SinProductos negocio={negocio} />
      ) : (
        <CatalogoConReservasLocales
          negocio={negocio}
          productos={visibles}
          referido={referido}
          vendedorTelefono={vendedorPublico ? vendedor?.telefono ?? null : null}
          vendedorNombre={vendedorNombre}
          referenciaInterna={referenciaInterna}
          combos={combos}
          favoritosTop={favoritosTop}
          comboInicial={comboInicial}
          ocasionInicial={ocasionInicial}
          nuevosInicial={nuevosInicial}
          sondeo={sondeo}
          testeo={testeo}
          promo={promos[0] ?? null}
          promos={promos}
          pedidoInicial={pedidoInicial}
        />
      )}
      </div>
      <footer className="border-t border-line px-4 py-5 text-center text-xs text-ink-3">
        <p>GADU Control · catálogo del comercio</p>
        <nav aria-label="Legales" className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1">
          <Link href="/terminos" className="hover:text-ink hover:underline">Términos</Link>
          <Link href="/privacidad" className="hover:text-ink hover:underline">Privacidad</Link>
          <Link href="/cookies" className="hover:text-ink hover:underline">Cookies</Link>
          <Link href="/aviso-legal" className="hover:text-ink hover:underline">Aviso legal</Link>
        </nav>
      </footer>
    </TemaCatalogo>
  );
}

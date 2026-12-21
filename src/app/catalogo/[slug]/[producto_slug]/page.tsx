import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { DetalleProductoPublico } from "@/components/catalogo/detalle-producto-publico";
import { BannerIntencionVenta } from "@/components/catalogo/banner-intencion-venta";
import { ErrorCatalogo } from "@/components/catalogo/error-catalogo";
import { LogoNegocio } from "@/components/catalogo/logo-negocio";
import { VolverAlCatalogo } from "@/components/catalogo/volver-al-catalogo";
import { TemaCatalogo } from "@/components/catalogo/tema-catalogo";
import { imagenParaCompartir } from "@/components/catalogo/helpers";
import {
  descripcionProducto,
  esUuidProducto,
  esVendedorPublico,
  limpiarNombreVendedor,
  normalizarReferido,
  precioCatalogo,
  productosVisibles,
  referenciaInternaDe,
  urlCatalogo,
  urlProducto,
} from "@/lib/catalogo";
import { consultarCatalogoPublico, consultarProductoPublico } from "@/lib/catalogoNube";
import { consultarFavoritosTop } from "@/lib/favoritosNube";
import { MARCA, urlPublica } from "@/lib/marca";
import { consultarPromoActiva, consultarPromosActivas } from "@/lib/promoNube";
import { obtenerDatosVendedor } from "@/lib/vendedoresNube";
import { ideasParaRegalar, relacionadosAmpliadosDe } from "@/lib/descubrimiento";
import { ocasionActiva, productosParaOcasion } from "@/lib/calendarioEstacional";
import { todayISO } from "@/lib/format";

/**
 * Ficha pública de un producto.
 *
 * Misma lógica que el catálogo: Server Component, lectura fresca y 404 elegante
 * si el producto no existe, es de otro negocio o ya no está publicado. En
 * escritorio la foto ocupa el 56% y la información el 44%; en móvil la foto va
 * primero, a ancho completo.
 */

export const dynamic = "force-dynamic";

interface ProductoPageProps {
  params: Promise<{ slug: string; producto_slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const leerProducto = cache(consultarProductoPublico);
const leerCatalogo = cache(consultarCatalogoPublico);

export async function generateMetadata({
  params,
}: ProductoPageProps): Promise<Metadata> {
  const { slug, producto_slug } = await params;
  const estado = await leerProducto(slug, producto_slug);

  if (estado.estado !== "ok") {
    return {
      title: "Producto no disponible",
      robots: { index: false, follow: false },
    };
  }

  const { negocio, producto } = estado.datos;
  const titulo = `${producto.nombre} · ${precioCatalogo(producto.precio_venta)} — ${negocio.nombre_negocio}`;
  const codigo = producto.codigo?.trim();
  const descripcion = `${precioCatalogo(producto.precio_venta)}${
    codigo ? ` · Código ${codigo}` : ""
  } · ${descripcionProducto(producto)}`;
  const imagen =
    imagenParaCompartir(
      [negocio.logo_url, producto.imagen_url, producto.imagenes?.[0]],
      MARCA.siteUrl,
    ) ?? urlPublica(MARCA.logoCompartir);

  return {
    title: titulo,
    description: descripcion,
    alternates: {
      canonical: urlProducto(negocio.slug, producto.slug ?? producto.id),
    },
    openGraph: {
      title: titulo,
      description: descripcion,
      type: "website",
      siteName: negocio.nombre_negocio,
      locale: "es_AR",
      images: [{ url: imagen, alt: producto.nombre }],
    },
    twitter: {
      card: "summary_large_image",
      title: titulo,
      description: descripcion,
      images: [imagen],
    },
  };
}

export default async function ProductoPublicoPage({
  params,
  searchParams,
}: ProductoPageProps) {
  const { slug, producto_slug } = await params;
  const consulta = await searchParams;
  const referido = normalizarReferido(
    typeof consulta.ref === "string" ? consulta.ref : null,
  );
  const datos = await leerProducto(slug, producto_slug);

  // Fase 45: 404 sólo si el producto no está publicado; un fallo de la RPC se
  // muestra como error de carga (reintentar) y no como "producto inexistente".
  if (datos.estado === "no_existe") notFound();
  if (datos.estado === "error") return <ErrorCatalogo />;

  // Compatibilidad SEO: una URL vieja con UUID redirige permanente a su slug.
  if (esUuidProducto(producto_slug) && datos.datos.producto.slug) {
    permanentRedirect(
      urlProducto(datos.datos.negocio.slug, datos.datos.producto.slug, referido),
    );
  }

  const { negocio, producto } = datos.datos;
  const urlVolver = urlCatalogo(negocio.slug, referido);

  // F1: nombre de la vendedora para "Te recomendó…" (nunca un UUID crudo).
  // Fase 54: sólo la revendedora es pública; una empleada no se muestra.
  const vendedor = referido ? await obtenerDatosVendedor(negocio.slug, referido) : null;
  const vendedorPublico = esVendedorPublico(vendedor?.rol);
  const vendedorNombre = vendedorPublico
    ? limpiarNombreVendedor(vendedor?.nombre)
    : null;
  const vendedorTelefono = vendedorPublico ? vendedor?.telefono ?? null : null;
  const referenciaInterna = referenciaInternaDe(vendedor?.rol, vendedor?.nombre);

  // E4: relacionados de la misma categoría (con stock real). Se reutiliza la
  // lectura del catálogo por request; si falla, la ficha sigue funcionando.
  // P2: el catálogo fresco también rehidrata el carrito compartido.
  const catalogo = await leerCatalogo(slug);
  const productosCatalogo =
    catalogo.estado === "ok"
      ? productosVisibles(catalogo.datos.productos)
      : [];
  const relacionados = relacionadosAmpliadosDe(productosCatalogo, producto, 8);
  const idsRelacionados = relacionados.map((fila) => fila.id);
  const ideasRegalo = ideasParaRegalar(
    productosCatalogo,
    producto,
    idsRelacionados,
    4,
  );
  const ocasion = ocasionActiva(todayISO());
  const ocasionProductos = productosParaOcasion(
    productosCatalogo,
    ocasion,
    producto.id,
    4,
    [...idsRelacionados, ...ideasRegalo.map((fila) => fila.id)],
  );

  // Bloque 4: total público de guardados para mostrarlo junto al corazón.
  const favoritosProducto = await consultarFavoritosTop(negocio.slug, 20, 1);
  const guardados =
    favoritosProducto.estado === "ok"
      ? favoritosProducto.productos.find(
          (fila) => fila.producto.id === producto.id,
        )?.favoritos ?? null
      : null;

  const promosEstado = await consultarPromosActivas(negocio.slug);
  let promosProducto =
    promosEstado.estado === "ok" ? promosEstado.promos : [];
  if (promosProducto.length === 0) {
    const promoAnterior = await consultarPromoActiva(negocio.slug);
    promosProducto =
      promoAnterior.estado === "ok" && promoAnterior.promo
        ? [promoAnterior.promo]
        : [];
  }
  const promo =
    promosProducto.find((fila) => fila.producto.id === producto.id) ?? null;

  return (
    <TemaCatalogo tema={negocio.tema_catalogo} modoInicial={negocio.modo_catalogo} slug={negocio.slug}>
      <article className="pb-4 sm:pb-6">
      <div className="mb-2">
        <VolverAlCatalogo fallbackHref={urlVolver} />
      </div>
      <nav aria-label="Catálogo" className="border-b border-line pb-4">
        <Link
          href={urlVolver}
          className="focus-ring inline-flex min-h-[44px] items-center gap-3 rounded-md py-1 pr-2"
        >
          <LogoNegocio negocio={negocio} tamano={40} />
          <span className="min-w-0">
            <span className="eyebrow block">Catálogo</span>
            <span className="mt-0.5 block truncate font-display text-[1.0625rem] font-semibold leading-tight text-ink">
              {negocio.nombre_negocio}
            </span>
          </span>
        </Link>
      </nav>

      <DetalleProductoPublico
        negocio={negocio}
        producto={producto}
        referido={referido}
        urlVolver={urlVolver}
        relacionados={relacionados}
        ideasRegalo={ideasRegalo}
        ocasion={ocasion}
        ocasionProductos={ocasionProductos}
        vendedorNombre={vendedorNombre}
        productos={productosCatalogo}
        vendedorTelefono={vendedorTelefono}
        referenciaInterna={referenciaInterna}
        guardados={guardados}
        promo={promo}
      />

      {consulta.vender === "1" ? (
        <BannerIntencionVenta
          productoId={producto.id}
          negocioId={negocio.id}
          negocioSlug={negocio.slug}
          referido={referido}
          clienteId={
            typeof consulta.cliente_id === "string"
              ? consulta.cliente_id
              : null
          }
          cuotas={
            typeof consulta.cuotas === "string" ? consulta.cuotas : null
          }
          monto={typeof consulta.monto === "string" ? consulta.monto : null}
          cantidad={
            typeof consulta.cantidad === "string" ? consulta.cantidad : null
          }
        />
      ) : null}

      </article>
    </TemaCatalogo>
  );
}

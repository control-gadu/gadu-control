"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CreditCard, Heart, RefreshCw, Ruler, Share2, ShoppingBag, Truck } from "lucide-react";

import { AccionesProducto } from "@/components/catalogo/acciones-producto";
import { CarritoConsulta } from "@/components/catalogo/carrito-consulta";
import { CompartirPlaca } from "@/components/catalogo/compartir-placa";
import { alternarFavorito, guardarFavoritos, leerFavoritos } from "@/components/catalogo/carrito";
import { leerIntereses } from "@/components/catalogo/intereses";
import { registrarFavoritoPublico, favoritoYaContadoEnEsteDispositivo } from "@/lib/favoritosNube";
import { contarFavoritos } from "@/lib/favoritosContador";
import { registrarAprendizaje } from "@/lib/aprendizajeLocal";
import { normalizarGaleria } from "@/lib/galeriaProducto";
import { problemasProducto } from "@/lib/producto";
import { SugerenciaDiscreta } from "@/components/catalogo/sugerencia-discreta";
import { sugerenciasDe } from "@/components/catalogo/sugerencias";
import { MasParaDescubrir } from "@/components/catalogo/mas-para-descubrir";
import { VolverAlCatalogo } from "@/components/catalogo/volver-al-catalogo";
import { InsigniaOcasion } from "@/components/catalogo/insignia-ocasion";
import type { OcasionEstacional } from "@/lib/calendarioEstacional";
import {
  motivoOcasion,
  productoPerteneceAOcasion,
} from "@/lib/calendarioEstacional";
import { useCarritoCatalogo } from "@/components/catalogo/useCarritoCatalogo";
import { ZoomImagenProducto } from "@/components/catalogo/zoom-imagen-producto";
import { AvisoPromoProducto } from "@/components/catalogo/aviso-promo-producto";
import { aplicarPromoAProducto, type PromoPublica } from "@/lib/promoRelampago";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import {
  aplicarReservasCatalogo,
  categoriaVisible as categoriaPublica,
  descripcionProducto,
  etiquetaDisponibilidad,
  precioCatalogo,
  preciosProducto,
  textoCuotas,
  textoEnvios,
  textoRecomendado,
  urlCatalogo,
  urlCompartirProducto,
  urlProducto,
  type NegocioCatalogo,
  type ProductoCatalogo,
} from "@/lib/catalogo";
import { useReservasEncargo } from "@/hooks/useReservasEncargo";
import { registrarEventoCatalogo } from "@/lib/traficoNube";
import { cn } from "@/lib/utils";

/**
 * Ficha pública interactiva.
 *
 * Vive en el cliente porque el color elegido cambia la foto principal y el
 * mensaje de WhatsApp. Los datos siguen viniendo del Server Component y los
 * colores se validan/normalizan en `catalogoNube`.
 */

const COLORES_SWATCH: Record<string, string> = {
  negro: "#171512",
  blanco: "#f7f4ed",
  crudo: "#e8ddc7",
  beige: "#d9c9ae",
  marron: "#7b5940",
  marrón: "#7b5940",
  camel: "#b58a5a",
  gris: "#8a8881",
  plata: "#c9c9c4",
  azul: "#2f5f8f",
  celeste: "#9fc8dd",
  verde: "#3f6b4f",
  oliva: "#7d8354",
  rojo: "#b63a3a",
  bordo: "#6f2d38",
  borgoña: "#6f2d38",
  rosa: "#d99aa5",
  fucsia: "#b33a78",
  violeta: "#6d4b8c",
  lila: "#b9a4d4",
  amarillo: "#e0bc4b",
  dorado: "#c5a24a",
};

function colorDeSwatch(color: string): string {
  return COLORES_SWATCH[color.trim().toLowerCase()] ?? "#a69a87";
}

export interface DetalleProductoPublicoProps {
  negocio: NegocioCatalogo;
  producto: ProductoCatalogo;
  referido?: string | null;
  urlVolver: string;
  /** E4: mismos productos de la categoría (con stock) para seguir mirando. */
  relacionados?: ProductoCatalogo[];
  /** Fase 72: ideas de regalo y campaña estacional. */
  ideasRegalo?: ProductoCatalogo[];
  ocasion?: OcasionEstacional | null;
  ocasionProductos?: ProductoCatalogo[];
  /** F1: nombre saneado de la vendedora del `?ref=` (o `null`). */
  vendedorNombre?: string | null;
  /** P2: catálogo fresco para rehidratar el carrito compartido. */
  productos?: ProductoCatalogo[];
  /** P2: destino del WhatsApp de la consulta (sólo si es público). */
  vendedorTelefono?: string | null;
  /** Fase 54: referencia interna cuando compartió una empleada. */
  referenciaInterna?: string | null;
  /** Bloque 4: total público de guardados (♥ N). */
  guardados?: number | null;
  /** Fase 74: promo relámpago vigente para este producto. */
  promo?: PromoPublica | null;
}

export function DetalleProductoPublico({
  negocio,
  producto: productoBase,
  referido,
  urlVolver,
  relacionados = [],
  ideasRegalo = [],
  ocasion = null,
  ocasionProductos = [],
  vendedorNombre,
  productos = [],
  vendedorTelefono,
  referenciaInterna,
  guardados,
  promo,
}: DetalleProductoPublicoProps) {
  // Las reservas por encargo viven en el IndexedDB local (sin SQL remoto):
  // se aplican en el cliente para mostrar disponibilidad visible y "Reservado".
  const { reservas } = useReservasEncargo();
  const productoBaseVisible = useMemo(
    () => aplicarReservasCatalogo([productoBase], reservas)[0] ?? productoBase,
    [productoBase, reservas],
  );
  const productosConReservas = useMemo(
    () => aplicarReservasCatalogo(productos, reservas),
    [productos, reservas],
  );
  const relacionadosConReservas = useMemo(
    () => aplicarReservasCatalogo(relacionados, reservas),
    [relacionados, reservas],
  );
  const ideasRegaloConReservas = useMemo(
    () => aplicarReservasCatalogo(ideasRegalo, reservas),
    [ideasRegalo, reservas],
  );
  const ocasionProductosConReservas = useMemo(
    () => aplicarReservasCatalogo(ocasionProductos, reservas),
    [ocasionProductos, reservas],
  );
  const producto = promo
    ? aplicarPromoAProducto(productoBaseVisible, promo)
    : productoBaseVisible;
  const variantes = producto.variantes ?? [];
  const [colorSeleccionado, setColorSeleccionado] = useState<string | null>(
    variantes[0]?.color ?? null,
  );
  const [guiaAbierta, setGuiaAbierta] = useState(false);
  const [placaAbierta, setPlacaAbierta] = useState(false);
  // Fase 62: índice de la foto visible en la galería de la ficha.
  const [fotoActiva, setFotoActiva] = useState(0);
  // B1b: si el plan de cuotas está incompleto no se genera la placa.
  const cuotasIncompletas = problemasProducto(producto).some(
    (problema) =>
      problema.clave === "sin_cuotas" || problema.clave === "cuotas_invalidas",
  );
  // P2: carrito y favoritos compartidos con la vidriera.
  const carrito = useCarritoCatalogo(negocio.id, productosConReservas);
  const [favoritos, setFavoritos] = useState<string[]>([]);
  const [incrementoFavoritos, setIncrementoFavoritos] = useState(0);
  const guardadosVisibles = contarFavoritos(guardados, incrementoFavoritos);
  const [interesesGuardados, setInteresesGuardados] = useState<string[]>([]);
  const router = useRouter();

  useEffect(() => {
    setFavoritos(leerFavoritos());
    setInteresesGuardados(leerIntereses().categorias);
  }, []);

  useEffect(() => {
    registrarAprendizaje("producto", producto.id);
    if (producto.categoria) {
      registrarAprendizaje("categoria", producto.categoria);
    }
    // Fase 83: una vista por producto por sesión (dedupe en sessionStorage).
    void registrarEventoCatalogo(negocio.slug, "vista", producto.id);
  }, [producto.id, producto.categoria, negocio.slug]);

  // Al cambiar de color, volver a la primera foto de la galería.
  useEffect(() => {
    setFotoActiva(0);
  }, [colorSeleccionado, producto.id]);

  // P5c-bis: sugerencia contextual de la ficha (relacionado, temporada, etc.).
  const sugerencia = useMemo(
    () =>
      sugerenciasDe({
        productos: [...productosConReservas, producto],
        productoActual: producto,
        intereses: { categorias: interesesGuardados },
      }),
    [productosConReservas, producto, interesesGuardados],
  );

  const favorito = favoritos.includes(producto.id);
  const alternarFav = (objetivo: ProductoCatalogo) => {
    const agregando = !favoritos.includes(objetivo.id);
    if (agregando) {
      // Fase 60: sólo contamos cuando se agrega (una vez por dispositivo).
      const yaContado = favoritoYaContadoEnEsteDispositivo(objetivo.id);
      void registrarFavoritoPublico(negocio.slug, objetivo.id);
      if (objetivo.id === producto.id && !yaContado) {
        setIncrementoFavoritos(1);
      }
    } else if (objetivo.id === producto.id) {
      setIncrementoFavoritos(0);
    }
    setFavoritos((actual) => {
      const siguiente = alternarFavorito(actual, objetivo.id);
      guardarFavoritos(siguiente);
      return siguiente;
    });
  };
  const cantidadEnCarrito =
    carrito.items.find((item) => item.producto.id === producto.id)?.cantidad ?? 0;

  const variante = variantes.find(
    (item) => item.color === colorSeleccionado,
  );
  const fotos = useMemo(() => {
    const base = normalizarGaleria(producto.imagenes, producto.imagen_url);
    const deVariante = String(variante?.imagen ?? "").trim();
    if (!deVariante) return base;
    return [deVariante, ...base.filter((url) => url !== deVariante)];
  }, [producto.imagenes, producto.imagen_url, variante?.imagen]);
  const imagen = fotos[fotoActiva] ?? producto.imagen_url;
  const productoConImagen = { ...producto, imagen_url: imagen };
  const disponibilidad = etiquetaDisponibilidad(producto.stock_actual);
  const categoria = categoriaPublica(producto.categoria) || "Catálogo";
  const ocasionDelProducto = productoPerteneceAOcasion(producto, ocasion)
    ? ocasion
    : null;
  const codigo = producto.codigo?.trim();
  const etiquetas = producto.etiquetas ?? [];
  // F1: nunca mostrar un UUID crudo; sólo el nombre resuelto o texto libre.
  const recomendado = textoRecomendado(referido, vendedorNombre);
  // Fase 42: contado (con oferta si corresponde) + plan propio N x $M.
  const {
    oferta,
    cuotas: totalCuotas,
    cantidadCuotas,
    resumenCuotas: resumenCuotasBase,
  } = preciosProducto(producto);
  // Fase 85: el resumen de cuotas se rearma en la moneda del negocio.
  const resumenCuotas =
    totalCuotas != null && cantidadCuotas != null
      ? textoCuotas(totalCuotas, cantidadCuotas, negocio.moneda)
      : resumenCuotasBase;

  return (
    <div className="mt-6 grid gap-6 lg:mt-9 lg:grid-cols-[minmax(0,56fr)_minmax(0,44fr)] lg:items-start lg:gap-12">
      <div className="space-y-3">
        <AvisoPromoProducto promo={promo} />
        <ZoomImagenProducto producto={productoConImagen} />
        {fotos.length > 1 ? (
          <div
            className="no-scrollbar flex gap-2 overflow-x-auto"
            role="group"
            aria-label="Fotos del producto"
          >
            {fotos.map((url, indice) => (
              <button
                key={url}
                type="button"
                onClick={() => setFotoActiva(indice)}
                aria-pressed={fotoActiva === indice}
                aria-label={`Ver foto ${indice + 1}`}
                className={
                  fotoActiva === indice
                    ? "focus-ring shrink-0 overflow-hidden rounded-md border-2 border-accent"
                    : "focus-ring shrink-0 overflow-hidden rounded-md border-2 border-transparent opacity-75 transition hover:opacity-100"
                }
              >
                <img
                  src={url}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  className="h-16 w-16 object-cover"
                />
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="lg:pt-1">
        <p className="eyebrow">{categoria}</p>
        {ocasionDelProducto ? (
          <InsigniaOcasion
            etiqueta={ocasionDelProducto.etiqueta}
            motivo={motivoOcasion(ocasionDelProducto.id)}
            className="mt-1.5"
          />
        ) : null}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {etiquetas.includes("nuevo") ? (
            <span className="rounded-full bg-accent px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-surface">
              ¡Nuevo!
            </span>
          ) : null}
          {oferta ? (
            <span className="rounded-full bg-danger px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-surface">
              ¡Oferta!
            </span>
          ) : null}
          {etiquetas.includes("temporada") ? (
            <span className="rounded-full bg-[#1E4E79] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
              Nueva temporada
            </span>
          ) : null}
          {etiquetas.includes("mas_vendido") ? (
            <span className="rounded-full bg-amber px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-ink">
              🔥 Más vendido
            </span>
          ) : null}
        </div>
        <div className="mt-2 flex items-start justify-between gap-3">
          <h1 className="font-display text-display-sm text-ink">
            {producto.nombre}
          </h1>
          <button
            type="button"
            onClick={() => alternarFav(producto)}
            aria-pressed={favorito}
            aria-label={
              favorito
                ? `Quitar ${producto.nombre} de guardados`
                : `Guardar ${producto.nombre} para después`
            }
            title={favorito ? "Quitar de guardados" : "Guardar para después"}
            className="focus-ring mt-1 inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-full border border-line bg-surface px-2 text-ink transition hover:border-line-strong"
          >
            <Heart
              aria-hidden="true"
              className={favorito ? "h-5 w-5 fill-danger text-danger" : "h-5 w-5"}
              strokeWidth={1.9}
            />
            {guardadosVisibles != null ? (
              <span className="tabular text-xs font-semibold">
                {guardadosVisibles}
              </span>
            ) : null}
          </button>
        </div>

        <div className="mt-4 space-y-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
              Pago de contado
            </p>
            {oferta ? (
              <p className="mt-1 flex flex-wrap items-baseline gap-3">
                <span className="text-lg text-ink-3 line-through">
                  {precioCatalogo(producto.precio_venta, negocio.moneda)}
                </span>
                <span className="amount text-[2.25rem] font-bold text-danger lg:text-[2.75rem]">
                  {precioCatalogo(oferta, negocio.moneda)}
                </span>
                {promo ? (
                  <span className="rounded-full bg-danger-soft px-2 py-1 text-[10px] font-bold text-danger">
                    -
                    {Math.max(
                      0,
                      Math.round(
                        (1 - oferta / Math.max(1, producto.precio_venta)) * 100,
                      ),
                    )}
                    % OFF
                  </span>
                ) : null}
              </p>
            ) : (
              <p className="amount mt-1 text-[2.25rem] font-bold text-ink lg:text-[2.75rem]">
                {precioCatalogo(producto.precio_venta, negocio.moneda)}
              </p>
            )}
          </div>

          {resumenCuotas ? (
            <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                Pago en cuotas
              </p>
              <p className="mt-0.5 text-sm text-ink">
                <span className="font-semibold tabular">{resumenCuotas}</span>
                {cantidadCuotas && totalCuotas ? (
                  <span className="text-ink-3">
                    {" "}
                    · Total {precioCatalogo(totalCuotas, negocio.moneda)}
                  </span>
                ) : null}
              </p>
            </div>
          ) : null}
        </div>

        {disponibilidad ? (
          <Badge stamp tilt tone="danger" className="mt-4">
            {disponibilidad}
          </Badge>
        ) : (
          <p className="mt-4 flex items-center gap-2 text-sm text-ink-2">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-accent"
            />
            Disponible
          </p>
        )}
        {Math.trunc(Number(producto.reservado ?? 0)) > 0 ? (
          <p className="mt-2 text-xs font-semibold text-amber">
            {Math.trunc(Number(producto.reservado ?? 0)) === 1
              ? "1 unidad reservada por encargo"
              : `${Math.trunc(Number(producto.reservado ?? 0))} unidades reservadas por encargo`}
          </p>
        ) : null}

        {codigo ? (
          <p className="mt-3 text-sm text-ink-2">
            Código: <span className="font-mono text-ink">{codigo}</span>
          </p>
        ) : null}

        {/* P2: agregar a la consulta (carrito compartido con la vidriera). */}
        <Button
          type="button"
          variant="primary"
          size="lg"
          fullWidth
          className="mt-4"
          onClick={() => carrito.agregar(producto)}
          iconLeft={
            <ShoppingBag aria-hidden="true" className="h-4 w-4" strokeWidth={1.9} />
          }
        >
          {cantidadEnCarrito > 0
            ? `En la consulta · ${cantidadEnCarrito}`
            : "Agregar a la consulta"}
        </Button>

        {variantes.length > 0 ? (
          <div className="mt-6">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-semibold text-ink">Color</p>
              <p
                className="text-sm text-ink-2"
                aria-live="polite"
                aria-atomic="true"
              >
                {colorSeleccionado ?? "Elegí un color"}
              </p>
            </div>

            <div
              role="radiogroup"
              aria-label="Elegir color del producto"
              className="mt-2 flex flex-wrap gap-2"
            >
              {variantes.map((varianteDisponible) => {
                const activa = varianteDisponible.color === colorSeleccionado;
                return (
                  <button
                    key={varianteDisponible.color}
                    type="button"
                    role="radio"
                    aria-checked={activa}
                    aria-label={`Color ${varianteDisponible.color}`}
                    onClick={() =>
                      setColorSeleccionado(varianteDisponible.color)
                    }
                    className={cn(
                      "focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3 text-sm font-medium transition",
                      activa
                        ? "border-ink bg-ink text-paper"
                        : "border-line bg-surface text-ink-2 hover:border-ink-3 hover:text-ink",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-5 w-5 rounded-full border shadow-inner",
                        activa ? "border-paper/60" : "border-ink/15",
                      )}
                      style={{ backgroundColor: colorDeSwatch(varianteDisponible.color) }}
                    />
                    {varianteDisponible.color}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <p className="mt-5 max-w-prose text-body text-ink-2">
          {descripcionProducto(producto)}
        </p>

        <div className="mt-7 space-y-3">
          <AccionesProducto
            negocio={negocio}
            producto={producto}
            referido={referido}
            colorSeleccionado={colorSeleccionado}
          />

          <Button
            type="button"
            variant="outline"
            size="md"
            fullWidth
            onClick={() => setPlacaAbierta(true)}
            disabled={cuotasIncompletas}
            title={
              cuotasIncompletas
                ? "Completá el plan de cuotas para generar la placa."
                : undefined
            }
            iconLeft={<Share2 className="h-4 w-4" aria-hidden="true" />}
          >
            Placa para Historias / Feed
          </Button>
          {cuotasIncompletas ? (
            <p className="text-center text-xs font-medium text-amber">
              Para generar la placa, el producto necesita cantidad de cuotas y
              monto por cuota.
            </p>
          ) : null}

          <CompartirPlaca
            open={placaAbierta}
            onClose={() => setPlacaAbierta(false)}
            datos={{
              tipo: "producto",
              nombre: producto.nombre,
              precio: precioCatalogo(oferta ?? producto.precio_venta, negocio.moneda),
              detalle: resumenCuotas ? `En cuotas: ${resumenCuotas}` : null,
              imagenUrl: imagen ?? producto.imagen_url,
              negocio: negocio.nombre_negocio,
              vendedor: recomendado,
              whatsapp: vendedorTelefono ?? negocio.telefono ?? null,
              logoUrl: negocio.logo_url,
              cta: "Consultá por WhatsApp",
              ocasion: ocasionDelProducto
                ? {
                    etiqueta: ocasionDelProducto.etiqueta,
                    motivo: motivoOcasion(ocasionDelProducto.id),
                  }
                : null,
            }}
            rutaCompartir={urlCompartirProducto(
              negocio.slug,
              producto.slug ?? producto.id,
              referido,
            )}
            negocioSlug={negocio.slug}
            productoId={producto.id}
          />

          <div className="grid grid-cols-3 gap-2 rounded-lg border border-line bg-surface-2/50 px-2 py-3 text-center">
            <div className="flex flex-col items-center gap-1">
              <Truck aria-hidden="true" className="h-4 w-4 text-accent" />
              <span className="text-[11px] leading-tight text-ink-2">
                {textoEnvios(negocio)}
              </span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <CreditCard aria-hidden="true" className="h-4 w-4 text-accent" />
              <span className="text-[11px] leading-tight text-ink-2">
                {resumenCuotas ?? "Consultá por cuotas"}
              </span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <RefreshCw aria-hidden="true" className="h-4 w-4 text-accent" />
              <span className="text-[11px] leading-tight text-ink-2">Cambios sin problemas</span>
            </div>
          </div>

          {producto.guia_talles ? (
            <button
              type="button"
              onClick={() => setGuiaAbierta(true)}
              className="focus-ring inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink transition hover:border-line-strong hover:bg-surface-2"
            >
              <Ruler aria-hidden="true" className="h-4 w-4" />
              Ver Guía de Talles
            </button>
          ) : null}

          {recomendado ? (
            <p className="text-center text-xs text-ink-3">
              Te recomendó{" "}
              <span className="font-semibold text-ink-2">{recomendado}</span>
            </p>
          ) : null}

          <Link
            href={urlVolver}
            className={cn(
              buttonVariants({ variant: "outline", size: "md" }),
              "w-full gap-2",
            )}
          >
            Ir al inicio del catálogo
            <ArrowRight
              aria-hidden="true"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
          </Link>
        </div>
      </div>

      <MasParaDescubrir
        negocio={negocio}
        relacionados={relacionadosConReservas}
        ideasRegalo={ideasRegaloConReservas}
        ocasion={ocasion}
        ocasionProductos={ocasionProductosConReservas}
        referido={referido}
        onAgregar={carrito.agregar}
        onRestar={(fila) => carrito.restar(fila.id)}
        onQuitar={(fila) => carrito.quitar(fila.id)}
        cantidadEnCarrito={(fila) =>
          carrito.items.find((item) => item.producto.id === fila.id)?.cantidad ??
          0
        }
        favoritos={favoritos}
        onFavorito={alternarFav}
      />

      <div className="mt-8 flex flex-col items-center gap-1 border-t border-line pt-5 text-center">
        <VolverAlCatalogo fallbackHref={urlVolver} />
        <Link
          href={urlCatalogo(negocio.slug, referido)}
          className="focus-ring inline-flex min-h-[44px] items-center text-xs font-medium text-ink-3 hover:text-ink hover:underline"
        >
          Ir al inicio del catálogo
        </Link>
      </div>

      {/* P2: barra del carrito compartido + consulta. */}
      {carrito.items.length > 0 ? (
        <div className="fixed inset-x-3 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-2xl sm:inset-x-auto sm:left-1/2 sm:w-[min(36rem,calc(100vw-2rem))] sm:-translate-x-1/2">
          <button
            type="button"
            onClick={carrito.abrir}
            className="focus-ring flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border border-white/15 bg-ink px-4 text-paper shadow-2xl transition hover:opacity-95"
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <ShoppingBag aria-hidden="true" className="h-5 w-5" />
              {carrito.resumen.unidades}{" "}
              {carrito.resumen.unidades === 1 ? "unidad" : "unidades"}
              <span className="text-paper/60">·</span>
              <span className="tabular">{precioCatalogo(carrito.resumen.total, negocio.moneda)}</span>
            </span>
            <span className="rounded-full bg-accent px-3 py-1.5 text-sm font-semibold text-surface">
              Ver consulta
            </span>
          </button>
        </div>
      ) : null}

      <CarritoConsulta
        open={carrito.abierto}
        onClose={carrito.cerrar}
        items={carrito.items}
        onCantidad={carrito.cambiarCantidad}
        onQuitar={carrito.quitar}
        onVaciar={carrito.vaciar}
        modalidad={carrito.modalidad}
        onModalidad={carrito.setModalidad}
        negocio={negocio}
        vendedorTelefono={vendedorTelefono}
        vendedorNombre={vendedorNombre}
        referenciaInterna={referenciaInterna}
        referido={referido}
      />

      <SugerenciaDiscreta
        sugerencia={sugerencia}
        elevada={carrito.items.length > 0}
        pausada={carrito.abierto}
        onNavegar={(elegida) => {
          if (elegida.productoSlug) {
            router.push(
              urlProducto(negocio.slug, elegida.productoSlug, referido),
            );
            return;
          }
          router.push(urlCatalogo(negocio.slug, referido));
        }}
      />

      <Sheet
        open={guiaAbierta}
        onClose={() => setGuiaAbierta(false)}
        title="Guía de Talles"
        description={`${producto.nombre} · medidas de referencia`}
      >
        <p className="whitespace-pre-line text-body text-ink-2">
          {producto.guia_talles}
        </p>
      </Sheet>
    </div>
  );
}

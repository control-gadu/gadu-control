"use client";

import Link from "next/link";
import {
  Heart,
  Plus,
  Minus,
  ShoppingBag,
  Gift,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { ControlCantidadConsulta } from "./control-cantidad-consulta";
import {
  precioCatalogo,
  preciosProducto,
  resumenCuotasCoherente,
  textoCuotas,
  urlProducto,
  ETIQUETAS_PRODUCTO,
  type NegocioCatalogo,
  type ProductoCatalogo,
} from "@/lib/catalogo";
import { textoEscasez } from "./carrito";
import { ImagenProducto } from "./imagen-producto";
import { InsigniaOcasion } from "./insignia-ocasion";
import type { MotivoOcasion } from "@/lib/calendarioEstacional";

export interface TarjetaProductoProps {
  negocio: NegocioCatalogo;
  producto: ProductoCatalogo;
  /** Nombre de quien recomendó (llega por `?ref=` y se propaga a la ficha). */
  referido?: string | null;
  /** E3: agrega al carrito (sin salir de la vidriera). */
  onAgregar?: (producto: ProductoCatalogo) => void;
  /** Fase 73: resta una unidad sin abrir la consulta. */
  onRestar?: (producto: ProductoCatalogo) => void;
  /** Fase 73: quita el producto de la consulta. */
  onQuitar?: (producto: ProductoCatalogo) => void;
  /** Fase 74: insignia sólo para tarjetas dentro del bloque de ocasión. */
  insigniaOcasion?: {
    etiqueta: string;
    motivo: MotivoOcasion;
  } | null;
  /** E3: unidades ya elegidas en el carrito. */
  cantidadEnCarrito?: number;
  /** E4: favoritos guardados en el dispositivo. */
  favorito?: boolean;
  /** Bloque 4: total público de guardados (♥ N). */
  guardados?: number | null;
  onFavorito?: (producto: ProductoCatalogo) => void;
}

export function TarjetaProducto({
  negocio,
  producto,
  referido,
  onAgregar,
  onRestar,
  onQuitar,
  insigniaOcasion,
  cantidadEnCarrito = 0,
  favorito = false,
  guardados,
  onFavorito,
}: TarjetaProductoProps) {
  const escasez = textoEscasez(producto.stock_actual);
  const reservado = Math.max(0, Math.trunc(Number(producto.reservado ?? 0)));
  const guardadosNumero = Math.trunc(Number(guardados));
  const etiquetas = producto.etiquetas ?? [];
  const etiquetasPersonalizadas = etiquetas.filter(
    (etiqueta) =>
      !(ETIQUETAS_PRODUCTO as readonly string[]).includes(etiqueta) &&
      !etiqueta.startsWith("ocasion:"),
  );
  // Fase 41: una sola regla para los dos precios (contado con oferta + cuotas).
  const { oferta } = preciosProducto(producto, negocio.moneda);
  const resumenCuotas = resumenCuotasCoherente(producto, negocio.moneda);
  const href = urlProducto(
    negocio.slug,
    producto.slug ?? producto.id,
    referido,
  );

  const badges = [
    etiquetas.includes("nuevo") && {
      label: "¡NUEVO!",
      className: "bg-accent text-surface",
    },
    oferta && {
      label: "¡OFERTA!",
      className: "bg-danger text-surface",
    },
    etiquetas.includes("temporada") && {
      label: "NUEVA TEMPORADA",
      className: "bg-[#1E4E79] text-white",
    },
    etiquetas.includes("mas_vendido") && {
      label: "🔥 MÁS VENDIDO",
      className: "bg-amber text-ink",
    },
    reservado > 0 && {
      label: reservado > 1 ? `${reservado} reservados` : "Reservado",
      className: "bg-amber text-ink",
    },
    ...etiquetasPersonalizadas.slice(0, 2).map((etiqueta) => ({
      label: etiqueta,
      className: "border border-line bg-surface-2 text-ink-2",
    })),
  ].filter(Boolean) as Array<{ label: string; className: string }>;

  const cantidad = cantidadEnCarrito ?? 0;

  const tieneCantidad = cantidad > 0;

  return (
    <article className="catalogo-card compacto group relative flex h-full flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition-[border-color,box-shadow,transform] duration-200 ease-paper hover:border-line-strong hover:shadow-md active:scale-[0.98] transition-transform duration-200">
      {/* Contenedor de imagen con badges y botones flotantes */}
      <div className="relative overflow-hidden">
        <Link
          href={href}
          onClick={(evento) => {
            evento.preventDefault();
            window.location.assign(href);
          }}
          className="focus-ring block overflow-hidden"
        >
          <div className="relative overflow-hidden transition-transform duration-500 ease-out group-hover:scale-105">
            <ImagenProducto
              producto={producto}
              alt=""
              className="rounded-t-2xl group-hover:scale-105 transition-transform duration-500 ease-out"
              aspecto="4/5"
              encuadre="cover"
            />
          </div>
        </Link>
        {/* Badges: línea compacta en móvil */}
        {badges.length > 0 ? (
          <div className="pointer-events-none absolute left-2 top-2 z-20 flex w-full max-w-[calc(100%-1rem)] flex-wrap items-start gap-1">
            {badges.map((badge) => (
              <span
                key={badge.label}
                className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wide shadow-sm ${badge.className}`}
              >
                {badge.label}
              </span>
            ))}
          </div>
        ) : null}

        {/* Botón favorito: esquina superior derecha de la foto - centrado perfecto */}
        {onFavorito ? (
          <button
            type="button"
            onClick={() => onFavorito(producto)}
            aria-pressed={favorito}
            aria-label={
              favorito
                ? `Quitar ${producto.nombre} de guardados`
                : `Guardar ${producto.nombre} para después`
            }
            title={favorito ? "Quitar de guardados" : "Guardar para después"}
            className="focus-ring absolute right-2 top-2 z-20 flex h-11 min-w-11 items-center justify-center gap-1 rounded-full bg-white/80 backdrop-blur-sm shadow-sm px-2 text-ink transition-transform duration-150 active:scale-[0.98] hover:bg-white"
          >
            <div className="flex h-4 w-4 items-center justify-center leading-none">
              <Heart
                aria-hidden="true"
                className={favorito ? "h-4 w-4 fill-danger text-danger" : "h-4 w-4"}
                strokeWidth={2}
              />
            </div>
            {Number.isFinite(guardadosNumero) && guardadosNumero > 0 ? (
              <span className="tabular text-[11px] font-bold leading-none">
                {guardadosNumero}
              </span>
            ) : null}
          </button>
        ) : null}

        {/* Ícono de regalo sutil en blanco sobre foto */}
        {insigniaOcasion ? (
          <Gift
            aria-hidden="true"
            className="absolute bottom-2.5 left-2.5 z-20 h-5 w-5 text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]"
            strokeWidth={2}
          />
        ) : null}

        {/* Botón de cantidad: si hay producto en consulta, muestra stepper; si no, botón de agregar */}
        {(onRestar || onAgregar) ? (
          tieneCantidad ? (
            <div className="absolute right-2 bottom-2 z-20">
              <ControlCantidadConsulta
                producto={producto}
                cantidad={cantidad}
                onAgregar={onAgregar!}
                onRestar={onRestar!}
                compacto
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onAgregar?.(producto)}
              aria-label="Agregar a la consulta"
              title="Agregar a la consulta"
              className="focus-ring absolute right-2 bottom-2 z-20 flex h-11 min-w-11 items-center justify-center rounded-full bg-white/90 backdrop-blur-sm shadow-sm border border-gray-100 px-2 text-ink transition-transform duration-150 active:scale-[0.98] hover:bg-gray-50"
            >
              <ShoppingBag aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
            </button>
          )
        ) : null}
      </div>

      {/* Contenido inferior de la tarjeta */}
      <div className="flex flex-1 flex-col p-2.5 sm:p-3">
        <Link
          href={href}
          onClick={(evento) => {
            evento.preventDefault();
            window.location.assign(href);
          }}
          className="focus-ring"
        >
          <h3 className="line-clamp-2 min-h-[2rem] font-display text-[0.92rem] font-semibold leading-snug text-ink group-hover:underline group-hover:underline-offset-4">
            {producto.nombre}
          </h3>
        </Link>

        <div className="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.25">
          {oferta ? (
            <span className="flex flex-wrap items-baseline gap-1">
              <span className="text-xs text-ink-3 line-through">
                {precioCatalogo(producto.precio_venta, negocio.moneda)}
              </span>
              <span className="amount text-[1.15rem] font-bold leading-none text-danger">
                {precioCatalogo(oferta, negocio.moneda)}
              </span>
            </span>
          ) : (
            <span className="amount text-[1rem] font-bold leading-none text-ink">
              {precioCatalogo(producto.precio_venta, negocio.moneda)}
            </span>
          )}
          {escasez ? (
            <Badge tone="danger" className="shrink-0 text-[0.65rem]">
              {escasez}
            </Badge>
          ) : null}
        </div>

        {resumenCuotas ? (
          <p className="mt-1 text-[0.7rem] font-medium leading-tight text-zinc-500">
            En cuotas:{" "}
            <span className="whitespace-nowrap tabular-nums">{resumenCuotas}</span>
          </p>
        ) : null}

        {producto.variantes && producto.variantes.length > 0 ? (
          <p className="mt-1 hidden truncate text-[0.7rem] text-ink-2 sm:block">
            {producto.variantes.length}{" "}
            {producto.variantes.length === 1 ? "color" : "colores"} disponibles
          </p>
        ) : null}
      </div>
    </article>
);
}

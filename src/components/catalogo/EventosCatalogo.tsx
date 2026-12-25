"use client";

import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCatalogoPublico } from "@/hooks/useCatalogoPublico";
import type { EventoPromocional, EventoProducto, ProductoCatalogo } from "@/lib/eventosCatalogo";
import { precioCatalogo } from "@/lib/catalogo";

interface EventosCatalogoProps {
  negocioSlug?: string | null;
  maxItems?: number; // Máximo número de items a mostrar (default: 4)
  /** Lista de productos del catálogo para enriquecer los productos del evento */
  productosCatalogo?: ProductoCatalogo[];
  /**
   * Evento ya resuelto (demo). Si viene, no se consulta la API ni Supabase.
   * Con `null` explícito tampoco se consulta: el bloque simplemente no aparece.
   */
  evento?: EventoPromocional | null;
  /** La demo usa el lenguaje editorial; el catálogo real conserva el clásico. */
  variante?: "clasico" | "editorial";
}

export function EventosCatalogo({
  negocioSlug,
  maxItems = 4,
  productosCatalogo = [],
  evento: eventoDado,
  variante = "clasico",
}: EventosCatalogoProps) {
  // Sin evento por prop se lee el catálogo real; con prop, no se toca la red.
  const delCatalogo = useCatalogoPublico(
    eventoDado !== undefined ? null : negocioSlug,
  );
  const evento = eventoDado !== undefined ? eventoDado : delCatalogo.evento;
  const cargando = eventoDado !== undefined ? false : delCatalogo.cargando;

  const productosMap = useMemo(
    () => new Map(productosCatalogo.map((p) => [p.id, p])),
    [productosCatalogo],
  );

  /**
   * Sólo los productos que existen en el catálogo. Antes, un id borrado (o
   * fuera del filtro vigente) generaba una tarjeta fantasma con el nombre
   * "Producto 11111111" y precio $0.
   */
  const productosEvento = useMemo(() => {
    if (!evento?.productos) return [];

    return evento.productos
      .map((pe) => ({ ...pe, producto: productosMap.get(pe.producto_id) }))
      .filter(
        (pe): pe is EventoProducto & { producto: ProductoCatalogo } =>
          Boolean(pe.producto),
      );
  }, [evento, productosMap]);

  if (cargando) return null;

  if (!evento) return null;

  // Sin productos válidos no se muestra un bloque vacío.
  if (productosEvento.length === 0) return null;

  const visibles = productosEvento.slice(0, maxItems);
  const editorial = variante === "editorial";
  const abrirEventoCompleto = () => {
    window.dispatchEvent(
      new CustomEvent("evento:abrir-completo", {
        detail: { evento, productosCatalogo },
      }),
    );
  };

  return (
    <section
      className={editorial ? "min-w-0" : "mb-6"}
      aria-labelledby="evento-titulo"
    >
      <div
        className={
          editorial
            ? "mb-3 flex flex-wrap items-end justify-between gap-3"
            : "mb-4 flex items-center justify-between gap-2"
        }
      >
        <div>
          {editorial ? (
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#233fb1]">
              Evento activo
            </p>
          ) : null}
          <h2
            id="evento-titulo"
            className={
              editorial
                ? "mt-1 font-display text-[1.7rem] font-semibold leading-none tracking-[-0.02em] text-[#191712]"
                : "font-display text-lg text-ink"
            }
          >
            {evento.nombre}
            {evento.fecha_fin && (
              <span
                className={
                  editorial
                    ? "mt-1 block text-sm font-normal text-[#57534a]"
                    : "block text-sm font-normal text-ink-2"
                }
              >
                Vence el {evento.fecha_fin.split("-").reverse().join("/")}
              </span>
            )}
          </h2>
        </div>
        {editorial ? (
          <span className="shrink-0 rounded-full bg-[#191712] px-2.5 py-1 text-[0.65rem] font-bold uppercase tracking-[0.1em] text-[#fcfaf5]">
            {evento.tipo.replace("-", " ")}
          </span>
        ) : (
          <Badge tone="accent">{evento.tipo.replace("-", " ")}</Badge>
        )}
      </div>

      <div
        className={
          editorial
            ? "grid grid-cols-2 gap-4 sm:grid-cols-4"
            : "grid grid-cols-2 gap-3 sm:grid-cols-3"
        }
      >
        {visibles.map((pe) => (
          <TarjetaEvento
            key={pe.producto_id}
            evento={evento}
            productoEvento={pe}
            editorial={editorial}
          />
        ))}
      </div>

      {productosEvento.length > maxItems && (
        <div className={editorial ? "mt-4" : "mt-3 text-center"}>
          {editorial ? (
            <button
              type="button"
              onClick={abrirEventoCompleto}
              className="focus-ring inline-flex min-h-[44px] items-center rounded-full border border-[#191712]/25 px-4 text-sm font-bold text-[#191712] transition-colors hover:border-[#191712] hover:bg-[#f4f1e9] motion-reduce:transition-none"
            >
              Ver todos los {productosEvento.length} productos de {evento.nombre}
            </button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={abrirEventoCompleto}
            >
              Ver todos los {productosEvento.length} productos de {evento.nombre}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

interface TarjetaEventoProps {
  evento: EventoPromocional;
  productoEvento: EventoProducto & { producto: ProductoCatalogo };
  editorial?: boolean;
}

function TarjetaEvento({ evento, productoEvento, editorial = false }: TarjetaEventoProps) {
  const producto = productoEvento.producto;
  const precioBase = producto.precio_venta;
  const precioPromo =
    productoEvento.precio_promocional ??
    (evento.porcentaje_descuento
      ? Math.round(precioBase * (1 - evento.porcentaje_descuento / 100))
      : null);

  return (
    <article
      className={
        editorial
          ? "flex flex-col overflow-hidden rounded-[16px] border border-[#d5d2cb] bg-[#fcfaf5] p-2.5"
          : "rounded-lg border border-line bg-surface p-3 flex flex-col"
      }
    >
      <div
        className={
          editorial
            ? "relative aspect-[4/3] w-full overflow-hidden rounded-[10px] bg-[#f0ece1]"
            : "relative h-24 w-full rounded-md bg-surface-2 overflow-hidden"
        }
      >
        {producto.imagen_url ? (
          <img
            src={producto.imagen_url}
            alt={producto.nombre}
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div
            className={
              editorial
                ? "flex h-full w-full items-center justify-center font-display text-2xl text-[#2d4fe3]/25"
                : "flex h-full w-full items-center justify-center text-ink-3 text-lg"
            }
          >
            {producto.nombre.slice(0, 1).toUpperCase()}
          </div>
        )}
        {evento.porcentaje_descuento && (
          editorial ? (
            <span className="absolute left-2 top-2 z-10 rounded-full bg-[#2d4fe3] px-2 py-0.5 text-[0.65rem] font-bold text-[#fcfaf5]">
              -{evento.porcentaje_descuento}%
            </span>
          ) : (
            <span className="absolute left-2 top-2 z-10">
              <Badge tone="accent" className="text-xs">
                -{evento.porcentaje_descuento}%
              </Badge>
            </span>
          )
        )}
      </div>
      <div
        className={
          editorial
            ? "mt-2.5 flex min-w-0 flex-1 flex-col"
            : "mt-2 flex-1 min-w-0 flex flex-col"
        }
      >
        <h3
          className={
            editorial
              ? "line-clamp-1 font-display text-[1.05rem] font-semibold leading-snug text-[#191712]"
              : "font-display text-sm text-ink line-clamp-1"
          }
        >
          {producto.nombre}
        </h3>
        <div
          className={
            editorial
              ? "mt-auto flex flex-wrap items-baseline gap-1.5 pt-1"
              : "mt-auto flex items-baseline gap-1.5"
          }
        >
          {precioPromo != null && precioPromo < precioBase && (
            <>
              <span
                className={
                  editorial
                    ? "text-sm text-[#6d685d] line-through"
                    : "text-xs text-ink-2 line-through"
                }
              >
                {precioCatalogo(precioBase)}
              </span>
              <span
                className={
                  editorial
                    ? "font-display text-[1.25rem] font-semibold leading-none text-[#191712]"
                    : "font-display text-sm text-ink"
                }
              >
                {precioCatalogo(precioPromo)}
              </span>
            </>
          )}
          {precioPromo == null && (
            <span
              className={
                editorial
                  ? "font-display text-[1.25rem] font-semibold leading-none text-[#191712]"
                  : "font-display text-sm text-ink"
              }
            >
              {precioCatalogo(precioBase)}
            </span>
          )}
          {evento.porcentaje_descuento && (
            editorial ? (
              <span className="rounded-full bg-[#e7e9f3] px-2 py-0.5 text-[0.65rem] font-bold text-[#233fb1]">
                -{evento.porcentaje_descuento}%
              </span>
            ) : (
              <Badge tone="accent" className="text-xs">
                -{evento.porcentaje_descuento}%
              </Badge>
            )
          )}
        </div>
      </div>
    </article>
  );
}

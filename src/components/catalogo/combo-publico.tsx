"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Minus, MessageCircle, Plus, Search, Share2, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { CompartirPlaca } from "@/components/catalogo/compartir-placa";
import { ImagenConRespaldo } from "@/components/catalogo/imagen-con-respaldo";
import {
  destinoWhatsapp,
  linkWhatsapp,
  precioCatalogo,
  urlCatalogo,
  urlAbsoluta,
  urlCargaVenta,
  urlCombo,
  type NegocioCatalogo,
  type ProductoCatalogo,
} from "@/lib/catalogo";
import {
  agregarExtra,
  ajustarLinea,
  disponiblesParaAgregar,
  fotoProductoCombo,
  inicialesProductoCombo,
  lineasDesdeCombo,
  mensajeCombo,
  quitarLinea,
  totalCombo,
  type ComboCatalogo,
  type LineaCombo,
} from "@/lib/combos";
import { registrarEventoCatalogo } from "@/lib/traficoNube";

function copiarConSeleccion(texto: string): boolean {
  if (typeof document === "undefined") return false;
  try {
    const area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copiado = document.execCommand("copy");
    document.body.removeChild(area);
    return copiado;
  } catch {
    return false;
  }
}

async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    /* permiso denegado: fallback */
  }
  return copiarConSeleccion(texto);
}

/**
 * Modal público del combo (Fase 58).
 *
 * La clienta ajusta cantidades, quita ítems y suma extras del catálogo (con
 * buscador/filtro dentro del mismo modal). El descuento aplica sólo a los
 * ítems base; los extras van a precio de lista. No crea ventas: envía consulta.
 */
export function ComboPublicoModal({
  negocio,
  combo,
  catalogo,
  referido,
  vendedorTelefono,
  vendedorNombre,
  referenciaInterna,
  onClose,
}: {
  negocio: NegocioCatalogo;
  combo: ComboCatalogo;
  catalogo: ProductoCatalogo[];
  referido?: string | null;
  vendedorTelefono?: string | null;
  vendedorNombre?: string | null;
  referenciaInterna?: string | null;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [lineas, setLineas] = useState<LineaCombo[]>(() =>
    lineasDesdeCombo(combo, catalogo),
  );
  const [busqueda, setBusqueda] = useState("");
  const [categoria, setCategoria] = useState("Todas");
  const [copiado, setCopiado] = useState(false);
  const [placaAbierta, setPlacaAbierta] = useState(false);

  useEffect(() => {
    setLineas(lineasDesdeCombo(combo, catalogo));
  }, [combo, catalogo]);

  useEffect(() => {
    if (!copiado) return;
    const timer = window.setTimeout(() => setCopiado(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copiado]);

  const pct = combo.descuento_pct;
  const total = useMemo(() => totalCombo(lineas, pct), [lineas, pct]);
  // B1b: avisar si algún ítem base no tiene plan de cuotas completo.
  const itemsSinCuotas = combo.items.filter((item) => {
    const n = Number(item.cantidad_cuotas);
    const monto = Number(item.precio_cuotas);
    return !(Number.isInteger(n) && n >= 1 && n <= 48 && monto > 0);
  });
  // A6: sin líneas no hay nada que consultar.
  const valido = lineas.length > 0;

  const categorias = useMemo(() => {
    const set = new Set<string>();
    for (const producto of catalogo) {
      if (producto.categoria?.trim()) set.add(producto.categoria.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b, "es"));
  }, [catalogo]);

  const disponibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return disponiblesParaAgregar(lineas, catalogo).filter((producto) => {
      if (categoria !== "Todas" && (producto.categoria ?? "").trim() !== categoria) {
        return false;
      }
      if (!texto) return true;
      return (
        producto.nombre.toLowerCase().includes(texto) ||
        (producto.codigo ?? "").toLowerCase().includes(texto)
      );
    });
  }, [lineas, catalogo, busqueda, categoria]);

  const destino = destinoWhatsapp(
    { telefono: negocio.telefono, nombre_negocio: negocio.nombre_negocio },
    { telefono: vendedorTelefono, nombre: vendedorNombre },
  );

  const rutaCatalogo = urlCatalogo(negocio.slug, referido);
  const url =
    typeof window !== "undefined"
      ? urlAbsoluta(rutaCatalogo, window.location.origin)
      : rutaCatalogo;

  // B3: link directo para cargar la venta con los productos del combo.
  const linkVenta = urlCargaVenta({
    negocioSlug: negocio.slug,
    items: lineas
      .filter((linea) => linea.cantidad > 0)
      .map((linea) => ({
        productoId: linea.producto.id,
        productoSlug: linea.producto.slug ?? null,
        cantidad: linea.cantidad,
      })),
    referido,
  });

  const mensaje = mensajeCombo({
    combo,
    lineas,
    negocio: negocio as { nombre_negocio: string },
    vendedor: { nombre: vendedorNombre },
    referenciaInterna,
    url,
    urlVenta: linkVenta,
  });
  const whatsapp = destino ? linkWhatsapp(destino.telefono, mensaje) : null;

  const enviarCopiando = async () => {
    const ok = await copiarTexto(mensaje);
    if (ok) {
      setCopiado(true);
      toast({
        title: "Consulta copiada",
        description: "Pegala en WhatsApp y enviála.",
        tone: "success",
      });
    } else {
      toast({
        title: "No pudimos copiar",
        description: "Copiá el mensaje a mano.",
        tone: "error",
      });
    }
  };

  return (
    <>
    <Sheet
      open
      onClose={onClose}
      title={combo.nombre}
      description={
        pct > 0
          ? `Combo con −${pct}% en los productos base. Ajustá cantidades o sumá extras.`
          : "Ajustá cantidades o sumá productos extra a tu consulta."
      }
    >
      <div className="space-y-4">
        {combo.descripcion ? (
          <p className="text-sm text-ink-2">{combo.descripcion}</p>
        ) : null}

        <div className="relative mx-auto aspect-square w-full max-w-[320px] overflow-hidden rounded-lg border border-line bg-surface-2">
          {combo.imagen_url ? (
            <ImagenConRespaldo
              src={combo.imagen_url}
              alt={combo.nombre}
              respaldo={inicialesProductoCombo(combo.nombre)}
              loading="lazy"
              className="h-full w-full object-cover"
              respaldoClassName="flex h-full w-full items-center justify-center font-display text-4xl font-semibold text-ink-3"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center font-display text-4xl font-semibold text-ink-3">
              {inicialesProductoCombo(combo.nombre)}
            </span>
          )}
        </div>

        {itemsSinCuotas.length > 0 ? (
          <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-xs font-medium text-amber">
            {itemsSinCuotas.length} producto
            {itemsSinCuotas.length === 1 ? "" : "s"} del combo no tiene
            {itemsSinCuotas.length === 1 ? "" : "n"} el plan de cuotas completo.
            Completalo para mostrar sus cuotas.
          </p>
        ) : null}

        <div className="space-y-1.5">
          {lineas.map((linea) => {
            const precio = linea.producto.precio_oferta ?? linea.producto.precio_venta;
            const foto = fotoProductoCombo(linea.producto);
            return (
              <div
                key={linea.id}
                className="rounded-lg border border-line p-2.5"
              >
                <div className="flex items-start gap-2">
                  <span className="relative flex aspect-square h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line bg-surface-2 text-xs font-bold text-ink-3">
                    {foto ? (
                      <ImagenConRespaldo
                        src={foto}
                        alt=""
                        respaldo={inicialesProductoCombo(linea.producto.nombre)}
                        loading="lazy"
                        className="h-full w-full object-cover"
                        respaldoClassName="flex h-full w-full items-center justify-center text-xs font-bold text-ink-3"
                      />
                    ) : (
                      inicialesProductoCombo(linea.producto.nombre)
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {linea.producto.nombre}
                    </p>
                    <p className="text-xs text-ink-2 tabular">
                      {precioCatalogo(precio, negocio.moneda)}
                      {linea.base && pct > 0 ? ` · −${pct}%` : " · extra"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLineas((actual) => quitarLinea(actual, linea.id))}
                    aria-label={`Quitar ${linea.producto.nombre}`}
                    className="focus-ring inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-danger"
                  >
                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() =>
                        setLineas((actual) =>
                          ajustarLinea(actual, linea.id, linea.cantidad - 1),
                        )
                      }
                      disabled={linea.cantidad <= 1}
                      aria-label={`Quitar una unidad de ${linea.producto.nombre}`}
                    >
                      <Minus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    </Button>
                    <span className="tabular w-8 text-center text-sm font-semibold">
                      {linea.cantidad}
                    </span>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() =>
                        setLineas((actual) =>
                          ajustarLinea(actual, linea.id, linea.cantidad + 1),
                        )
                      }
                      disabled={
                        lineas
                          .filter(
                            (fila) => fila.producto.id === linea.producto.id,
                          )
                          .reduce((suma, fila) => suma + fila.cantidad, 0) >=
                        linea.producto.stock_actual
                      }
                      aria-label={`Agregar una unidad de ${linea.producto.nombre}`}
                    >
                      <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    </Button>
                  </div>
                  <span className="tabular text-sm font-semibold text-ink">
                    {precioCatalogo(precio * linea.cantidad, negocio.moneda)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-2.5 text-sm">
          <div className="flex justify-between text-ink-2">
            <span>Subtotal</span>
            <span className="tabular">{precioCatalogo(total.subtotalBase, negocio.moneda)}</span>
          </div>
          {total.descuento > 0 ? (
            <div className="flex justify-between text-accent">
              <span>Descuento combo ({pct}%)</span>
              <span className="tabular">−{precioCatalogo(total.descuento, negocio.moneda)}</span>
            </div>
          ) : null}
          {total.subtotalExtras > 0 ? (
            <div className="flex justify-between text-ink-2">
              <span>Extras</span>
              <span className="tabular">{precioCatalogo(total.subtotalExtras, negocio.moneda)}</span>
            </div>
          ) : null}
          <div className="mt-1 flex justify-between border-t border-line pt-1 font-semibold text-ink">
            <span>Total</span>
            <span className="tabular">{precioCatalogo(total.total, negocio.moneda)}</span>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium text-ink-2">Agregar productos extra</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                aria-hidden="true"
              />
              <input
                value={busqueda}
                onChange={(evento) => setBusqueda(evento.target.value)}
                placeholder="Buscar en el catálogo"
                aria-label="Buscar producto para agregar al combo"
                className="focus-ring h-10 w-full rounded-md border border-line bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-3"
              />
            </div>
            <select
              value={categoria}
              onChange={(evento) => setCategoria(evento.target.value)}
              aria-label="Filtrar por categoría"
              className="focus-ring h-10 rounded-md border border-line bg-surface px-3 text-sm text-ink sm:w-44"
            >
              <option value="Todas">Todas</option>
              {categorias.map((fila) => (
                <option key={fila} value={fila}>
                  {fila}
                </option>
              ))}
            </select>
          </div>
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {disponibles.length === 0 ? (
              <li className="px-2 py-2 text-sm text-ink-3">
                No hay productos para agregar con ese filtro.
              </li>
            ) : (
              disponibles.slice(0, 25).map((producto) => {
                const foto = fotoProductoCombo(producto);
                return (
                <li
                  key={producto.id}
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-surface-2"
                >
                  <span className="relative flex aspect-square h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line bg-surface-2 text-[10px] font-bold text-ink-3">
                    {foto ? (
                      <ImagenConRespaldo
                        src={foto}
                        alt=""
                        respaldo={inicialesProductoCombo(producto.nombre)}
                        loading="lazy"
                        className="h-full w-full object-cover"
                        respaldoClassName="flex h-full w-full items-center justify-center text-[10px] font-bold text-ink-3"
                      />
                    ) : (
                      inicialesProductoCombo(producto.nombre)
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">
                    {producto.nombre}
                    <span className="ml-1.5 text-xs text-ink-3 tabular">
                      {precioCatalogo(producto.precio_oferta ?? producto.precio_venta, negocio.moneda)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setLineas((actual) => agregarExtra(actual, producto))}
                    className="focus-ring inline-flex h-8 items-center gap-1 rounded-md border border-line bg-surface px-2 text-xs font-semibold text-ink hover:border-line-strong"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Agregar
                  </button>
                </li>
                );
              })
            )}
          </ul>
        </div>

        {!valido ? (
          <div className="space-y-1">
            <Button
              type="button"
              variant="primary"
              size="lg"
              fullWidth
              disabled
              iconLeft={
                <MessageCircle aria-hidden="true" className="h-4 w-4" />
              }
            >
              Enviar consulta por WhatsApp
            </Button>
            <p className="text-center text-xs text-ink-3">
              Agregá al menos un producto para consultar el combo.
            </p>
          </div>
        ) : whatsapp ? (
          <a
            href={whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              void registrarEventoCatalogo(negocio.slug, "click_whatsapp");
            }}
            className="focus-ring inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-[1.0625rem] font-semibold text-surface transition hover:opacity-90"
          >
            <MessageCircle aria-hidden="true" className="h-5 w-5" strokeWidth={1.9} />
            Enviar consulta por WhatsApp
          </a>
        ) : (
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            onClick={() => void enviarCopiando()}
            disabled={!valido}
            iconLeft={
              copiado ? (
                <Check aria-hidden="true" className="h-4 w-4" />
              ) : (
                <Copy aria-hidden="true" className="h-4 w-4" />
              )
            }
          >
            {copiado ? "¡Consulta copiada!" : "Copiar consulta"}
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          size="md"
          fullWidth
          onClick={() => setPlacaAbierta(true)}
          iconLeft={<Share2 className="h-4 w-4" aria-hidden="true" />}
        >
          Placa para Historias / Feed
        </Button>

        <p className="text-center text-xs text-ink-3">
          Es una consulta: el combo no se cobra desde el catálogo.
        </p>
      </div>
    </Sheet>

    <CompartirPlaca
      open={placaAbierta}
      onClose={() => setPlacaAbierta(false)}
      datos={{
        tipo: "combo",
        nombre: combo.nombre,
        precio: `Desde ${precioCatalogo(
          totalCombo(lineasDesdeCombo(combo, catalogo), combo.descuento_pct).total,
          negocio.moneda,
        )}${combo.descuento_pct > 0 ? ` · −${combo.descuento_pct}%` : ""}`,
        items: combo.items.map((item) =>
          `${item.cantidad > 1 ? `${item.cantidad}× ` : ""}${item.nombre}`,
        ),
        detalle: null,
        imagenUrl: combo.imagen_url ?? combo.items[0]?.imagen_url ?? null,
        negocio: negocio.nombre_negocio,
        vendedor: vendedorNombre,
        whatsapp: vendedorTelefono ?? negocio.telefono ?? null,
        logoUrl: negocio.logo_url,
        cta: "Consultá por WhatsApp",
      }}
      rutaCompartir={urlCombo(negocio.slug, combo.slug ?? combo.id, referido)}
      negocioSlug={negocio.slug}
    />
    </>
  );
}

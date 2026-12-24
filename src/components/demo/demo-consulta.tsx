"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Copy,
  Gift,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  UserRound,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import {
  formatearFechaDemo,
  type EscenarioDemo,
} from "@/lib/demoCatalogo";
import {
  DEMO_DUENA,
  DEMO_NEGOCIO,
  DEMO_VENDEDORA,
} from "@/lib/demoData";
import {
  preciosProducto,
  urlCargaVenta,
  urlCatalogo,
} from "@/lib/catalogo";
import {
  MAX_CONSULTA,
  hayPlanEnCarrito,
  mensajeConsultaCatalogo,
  resumenCarrito,
  validarConsulta,
  type ItemCarrito,
  type ModalidadCarrito,
} from "@/components/catalogo/carrito";
import { formatMoney } from "@/lib/format";
import { ImagenConRespaldo } from "@/components/catalogo/imagen-con-respaldo";
import { cn } from "@/lib/utils";

export type DestinatarioDemo = "duena" | "revendedora";

export interface DemoConsultaProps {
  open: boolean;
  onClose: () => void;
  escenario: EscenarioDemo;
  items: ItemCarrito[];
  onCantidad: (productoId: string, cantidad: number) => void;
  onQuitar: (productoId: string) => void;
  onVaciar: () => void;
  modalidad: ModalidadCarrito;
  onModalidad: (modalidad: ModalidadCarrito) => void;
  consulta: string;
  onConsulta: (texto: string) => void;
  destinatario: DestinatarioDemo;
  onDestinatario: (destinatario: DestinatarioDemo) => void;
}

/**
 * Hoja de consulta de la demo (solo lectura).
 *
 * Arma el mismo mensaje que el catálogo real (`mensajeConsultaCatalogo`) y lo
 * muestra literal. No abre WhatsApp ni navega al link de venta: en la app real
 * esos botones existen, acá solo se copian.
 */
export function DemoConsulta({
  open,
  onClose,
  escenario,
  items,
  onCantidad,
  onQuitar,
  onVaciar,
  modalidad,
  onModalidad,
  consulta,
  onConsulta,
  destinatario,
  onDestinatario,
}: DemoConsultaProps) {
  const [copiado, setCopiado] = useState<"mensaje" | "link" | null>(null);
  const [errorCopia, setErrorCopia] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopiado(null);
      setErrorCopia(false);
    }
  }, [open]);

  useEffect(() => {
    if (!copiado) return;
    const timer = window.setTimeout(() => setCopiado(null), 2200);
    return () => window.clearTimeout(timer);
  }, [copiado]);

  const resumen = resumenCarrito(items, modalidad);
  const validacion = validarConsulta(consulta);
  const conPlan = hayPlanEnCarrito(items);
  const primero = items[0]?.producto ?? null;

  const origen =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://gaducontrol.vercel.app";

  const url = `${origen}${urlCatalogo(DEMO_NEGOCIO.slug)}`;
  const linkVentaDemo = primero
    ? urlCargaVenta({
        negocioSlug: DEMO_NEGOCIO.slug,
        items: items
          .filter((item) => item.cantidad > 0)
          .map((item) => ({
            productoId: item.producto.id,
            productoSlug: item.producto.slug ?? null,
            cantidad: item.cantidad,
          })),
        referido:
          destinatario === "revendedora" ? DEMO_VENDEDORA.ref : null,
      })
    : null;
  const urlVentaDemo = linkVentaDemo ? `${origen}${linkVentaDemo}` : null;

  const vendedor =
    destinatario === "revendedora"
      ? { nombre: DEMO_VENDEDORA.nombre }
      : { nombre: DEMO_DUENA.nombre };

  const mensaje = mensajeConsultaCatalogo({
    items,
    consulta: validacion.ok ? validacion.texto : "",
    negocio: DEMO_NEGOCIO,
    vendedor,
    modalidad,
    url,
    urlVenta: urlVentaDemo,
  });

  async function copiar(texto: string, tipo: "mensaje" | "link") {
    setErrorCopia(false);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(texto);
        setCopiado(tipo);
        return;
      }
      throw new Error("sin portapapeles");
    } catch {
      setErrorCopia(true);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Tu consulta"
      description="Así se arma el mensaje que recibe el comercio. Fotos y datos de ejemplo: en la demo nada se envía ni se guarda."
      size="lg"
      footer={
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-ink-2">
            En la app real, este mensaje se envía por WhatsApp a{" "}
            <strong className="font-semibold text-ink">
              {vendedor.nombre}
            </strong>
            .
          </p>
          <Button
            type="button"
            onClick={() => void copiar(mensaje, "mensaje")}
            disabled={!validacion.ok || items.length === 0}
            className="gap-2"
          >
            <Copy aria-hidden="true" className="h-4 w-4" />
            {copiado === "mensaje" ? "Copiado" : "Copiar mensaje"}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {errorCopia ? (
          <p
            role="alert"
            className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2"
          >
            El navegador no nos dio permiso para copiar. Seleccioná el texto y
            copialo a mano.
          </p>
        ) : null}

        <div className="rounded-md border border-line bg-surface-2/40 p-3">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-2">
            ¿Quién recibe la consulta?
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={destinatario === "duena"}
              onClick={() => onDestinatario("duena")}
              className={cn(
                "focus-ring flex min-h-[44px] items-center gap-2 rounded-md border px-3 text-left text-sm",
                destinatario === "duena"
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-surface text-ink-2 hover:border-line-strong",
              )}
            >
              <UserRound aria-hidden="true" className="h-4 w-4" />
              <span>
                Dueña · {DEMO_DUENA.nombre}
                <span className="block text-xs font-normal">
                  La venta queda a su nombre.
                </span>
              </span>
            </button>
            <button
              type="button"
              aria-pressed={destinatario === "revendedora"}
              onClick={() => onDestinatario("revendedora")}
              className={cn(
                "focus-ring flex min-h-[44px] items-center gap-2 rounded-md border px-3 text-left text-sm",
                destinatario === "revendedora"
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-surface text-ink-2 hover:border-line-strong",
              )}
            >
              <Gift aria-hidden="true" className="h-4 w-4" />
              <span>
                Revendedora · {DEMO_VENDEDORA.nombre}
                <span className="block text-xs font-normal">
                  El link viaja con su ref.
                </span>
              </span>
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <p className="rounded-md border border-dashed border-line px-4 py-8 text-center text-sm text-ink-2">
            Tu consulta quedó vacía. Cerrá esta hoja y agregá productos desde el
            catálogo.
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line">
            {items.map((item) => {
              const precio = preciosProducto(item.producto);
              const unitario =
                modalidad === "cuotas" && precio.cuotas
                  ? precio.cuotas
                  : precio.contadoVigente;
              return (
                <li key={item.producto.id} className="flex gap-3 p-3">
                  <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-md border border-line bg-surface-2">
                    <ImagenConRespaldo
                      src={item.producto.imagen_url ?? ""}
                      alt={`Foto demo: ${item.producto.nombre}`}
                      respaldo={item.producto.nombre.slice(0, 1)}
                      className="h-full w-full object-cover"
                      respaldoClassName="flex h-full w-full items-center justify-center font-display text-xl text-accent/40"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">
                      {item.producto.nombre}
                    </p>
                    <p className="text-xs text-ink-2">
                      {formatMoney(unitario)} · {item.producto.codigo}
                    </p>
                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          item.cantidad <= 1
                            ? onQuitar(item.producto.id)
                            : onCantidad(item.producto.id, item.cantidad - 1)
                        }
                        aria-label={
                          item.cantidad <= 1
                            ? `Quitar ${item.producto.nombre} de la consulta`
                            : `Restar una unidad de ${item.producto.nombre}`
                        }
                        className="focus-ring inline-flex h-10 w-10 items-center justify-center rounded-md border border-line text-ink-2 hover:bg-surface-2"
                      >
                        <Minus aria-hidden="true" className="h-4 w-4" />
                      </button>
                      <span className="min-w-7 text-center text-sm font-semibold tabular text-ink">
                        {item.cantidad}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onCantidad(item.producto.id, item.cantidad + 1)
                        }
                        aria-label={`Sumar una unidad de ${item.producto.nombre}`}
                        className="focus-ring inline-flex h-10 w-10 items-center justify-center rounded-md border border-line text-ink-2 hover:bg-surface-2"
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuitar(item.producto.id)}
                        aria-label={`Quitar ${item.producto.nombre} de la consulta`}
                        className="focus-ring ml-auto inline-flex h-10 w-10 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-danger"
                      >
                        <Trash2 aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular text-ink">
                    {formatMoney(unitario * item.cantidad)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}

        {conPlan ? (
          <div className="flex items-center justify-between gap-3 rounded-md border border-line bg-surface px-3 py-2">
            <p className="text-sm text-ink-2">Modalidad</p>
            <div className="flex gap-1.5">
              <button
                type="button"
                aria-pressed={modalidad === "contado"}
                onClick={() => onModalidad("contado")}
                className={cn(
                  "focus-ring min-h-[36px] rounded-full border px-3 text-xs",
                  modalidad === "contado"
                    ? "border-ink bg-ink text-paper"
                    : "border-line text-ink-2",
                )}
              >
                Contado
              </button>
              <button
                type="button"
                aria-pressed={modalidad === "cuotas"}
                onClick={() => onModalidad("cuotas")}
                className={cn(
                  "focus-ring min-h-[36px] rounded-full border px-3 text-xs",
                  modalidad === "cuotas"
                    ? "border-ink bg-ink text-paper"
                    : "border-line text-ink-2",
                )}
              >
                En cuotas
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid gap-2 rounded-md border border-line bg-surface-2/40 p-3 text-sm sm:grid-cols-2">
          <p className="flex items-center justify-between gap-2">
            <span className="text-ink-2">Total contado</span>
            <strong className="tabular text-ink">
              {formatMoney(resumen.totalContado)}
            </strong>
          </p>
          <p className="flex items-center justify-between gap-2">
            <span className="text-ink-2">Total en cuotas</span>
            <strong className="tabular text-ink">
              {resumen.conPlan ? formatMoney(resumen.totalCuotas) : "—"}
            </strong>
          </p>
        </div>

        <div>
          <label
            htmlFor="demo-consulta-texto"
            className="text-sm font-medium text-ink-2"
          >
            Tu consulta
          </label>
          <textarea
            id="demo-consulta-texto"
            value={consulta}
            onChange={(evento) => onConsulta(evento.target.value)}
            maxLength={MAX_CONSULTA}
            rows={3}
            placeholder="Ej. ¿Me lo reservás para el sábado? ¿Tenés talle M?"
            className="focus-ring mt-1.5 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3"
          />
          <div className="mt-1 flex items-center justify-between gap-2">
            {validacion.ok ? (
              <p className="text-xs text-accent">Consulta lista para enviar.</p>
            ) : (
              <p role="alert" className="text-xs text-danger">
                {validacion.error}
              </p>
            )}
            <span className="text-xs text-ink-2">
              {consulta.length}/{MAX_CONSULTA}
            </span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-ink-2">
              Vista previa del mensaje
            </p>
            <span className="rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-wide text-ink-2">
              Ejemplo
            </span>
          </div>
          <pre className="mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-surface p-3 font-sans text-xs leading-relaxed text-ink">
            {mensaje}
          </pre>
          {urlVentaDemo ? (
            <div className="mt-2 rounded-md border border-accent/25 bg-accent-soft/30 p-3">
              <p className="text-xs font-semibold text-accent">
                Link de venta para cargarla en el sistema
              </p>
              <p className="mt-1 break-all text-[11px] text-ink-2">
                {urlVentaDemo}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void copiar(urlVentaDemo, "link")}
                className="mt-1.5 gap-1.5"
              >
                <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                {copiado === "link" ? "Link copiado" : "Copiar link de venta"}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onVaciar}
            disabled={items.length === 0}
            className="gap-1.5 text-danger"
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
            Vaciar consulta
          </Button>
          <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
            <ShoppingBag aria-hidden="true" className="h-3.5 w-3.5" />
            Solo en esta sesión · {formatearFechaDemo(escenario.fechaISO)}
          </span>
        </div>
      </div>
    </Sheet>
  );
}

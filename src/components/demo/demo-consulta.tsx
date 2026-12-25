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
          <p className="text-sm leading-[1.55] text-[#5c6258]">
            En la app real, este mensaje se envía por WhatsApp a{" "}
            <strong className="font-semibold text-[#14251f]">
              {vendedor.nombre}
            </strong>
            .
          </p>
          <button
            type="button"
            onClick={() => void copiar(mensaje, "mensaje")}
            disabled={!validacion.ok || items.length === 0}
            className="focus-ring inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#14251f] px-5 py-3 text-sm font-bold text-[#fffaf0] transition-colors hover:bg-[#1f3b31] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
          >
            <Copy aria-hidden="true" className="h-4 w-4" />
            {copiado === "mensaje" ? "Copiado" : "Copiar mensaje"}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {errorCopia ? (
          <p
            role="alert"
            className="rounded-[14px] border border-[#e7b7b1] bg-[#fdecea] px-3 py-2 text-sm text-[#b42318]"
          >
            El navegador no nos dio permiso para copiar. Seleccioná el texto y
            copialo a mano.
          </p>
        ) : null}

        <div className="rounded-[18px] border border-[#d8cebb] bg-[#f4efe4] p-4">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#2442b8]">
            ¿Quién recibe la consulta?
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={destinatario === "duena"}
              onClick={() => onDestinatario("duena")}
              className={cn(
                "focus-ring flex min-h-[52px] items-start gap-2 rounded-[14px] border px-3 py-2.5 text-left text-sm transition-colors motion-reduce:transition-none",
                destinatario === "duena"
                  ? "border-[#14251f] bg-[#d8f36a] text-[#14251f]"
                  : "border-[#d8cebb] bg-[#fffdf7] text-[#3f5147] hover:border-[#14251f]",
              )}
            >
              <UserRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Dueña · {DEMO_DUENA.nombre}
                <span className="block text-sm font-normal">
                  La venta queda a su nombre.
                </span>
              </span>
            </button>
            <button
              type="button"
              aria-pressed={destinatario === "revendedora"}
              onClick={() => onDestinatario("revendedora")}
              className={cn(
                "focus-ring flex min-h-[52px] items-start gap-2 rounded-[14px] border px-3 py-2.5 text-left text-sm transition-colors motion-reduce:transition-none",
                destinatario === "revendedora"
                  ? "border-[#14251f] bg-[#d8f36a] text-[#14251f]"
                  : "border-[#d8cebb] bg-[#fffdf7] text-[#3f5147] hover:border-[#14251f]",
              )}
            >
              <Gift aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Revendedora · {DEMO_VENDEDORA.nombre}
                <span className="block text-sm font-normal">
                  El link viaja con su ref.
                </span>
              </span>
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <p className="rounded-[18px] border border-dashed border-[#14251f]/25 px-4 py-8 text-center text-sm text-[#5c6258]">
            Tu consulta quedó vacía. Cerrá esta hoja y agregá productos desde el
            catálogo.
          </p>
        ) : (
          <ul className="divide-y divide-[#e7dfd1] overflow-hidden rounded-[18px] border border-[#d8cebb] bg-[#fffdf7]">
            {items.map((item) => {
              const precio = preciosProducto(item.producto);
              const unitario =
                modalidad === "cuotas" && precio.cuotas
                  ? precio.cuotas
                  : precio.contadoVigente;
              return (
                <li key={item.producto.id} className="flex gap-3 p-3.5">
                  <div className="relative h-[72px] w-[60px] shrink-0 overflow-hidden rounded-[10px] border border-[#d8cebb] bg-[#f0e9db]">
                    <ImagenConRespaldo
                      src={item.producto.imagen_url ?? ""}
                      alt={`Foto demo: ${item.producto.nombre}`}
                      respaldo={item.producto.nombre.slice(0, 1)}
                      className="h-full w-full object-cover"
                      respaldoClassName="flex h-full w-full items-center justify-center font-display text-xl text-[#2d4fe3]/30"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#14251f]">
                      {item.producto.nombre}
                    </p>
                    <p className="text-sm text-[#5c6258]">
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
                        className="focus-ring inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#d8cebb] text-[#14251f] hover:border-[#14251f] hover:bg-[#f4efe4]"
                      >
                        <Minus aria-hidden="true" className="h-4 w-4" />
                      </button>
                      <span className="min-w-7 text-center text-sm font-bold tabular-nums text-[#14251f]">
                        {item.cantidad}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onCantidad(item.producto.id, item.cantidad + 1)
                        }
                        aria-label={`Sumar una unidad de ${item.producto.nombre}`}
                        className="focus-ring inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#d8cebb] text-[#14251f] hover:border-[#14251f] hover:bg-[#f4efe4]"
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuitar(item.producto.id)}
                        aria-label={`Quitar ${item.producto.nombre} de la consulta`}
                        className="focus-ring ml-auto inline-flex h-10 w-10 items-center justify-center rounded-full text-[#b42318] hover:bg-[#fdecea]"
                      >
                        <Trash2 aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-[#14251f]">
                    {formatMoney(unitario * item.cantidad)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}

        {conPlan ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#d8cebb] bg-[#fffdf7] px-4 py-3">
            <p className="text-sm font-semibold text-[#14251f]">Modalidad</p>
            <div className="flex gap-1.5">
              <button
                type="button"
                aria-pressed={modalidad === "contado"}
                onClick={() => onModalidad("contado")}
                className={cn(
                  "focus-ring min-h-[44px] rounded-full border px-4 text-sm font-bold transition-colors motion-reduce:transition-none",
                  modalidad === "contado"
                    ? "border-[#14251f] bg-[#14251f] text-[#fffaf0]"
                    : "border-[#d8cebb] text-[#5c6258] hover:border-[#14251f]",
                )}
              >
                Contado
              </button>
              <button
                type="button"
                aria-pressed={modalidad === "cuotas"}
                onClick={() => onModalidad("cuotas")}
                className={cn(
                  "focus-ring min-h-[44px] rounded-full border px-4 text-sm font-bold transition-colors motion-reduce:transition-none",
                  modalidad === "cuotas"
                    ? "border-[#14251f] bg-[#14251f] text-[#fffaf0]"
                    : "border-[#d8cebb] text-[#5c6258] hover:border-[#14251f]",
                )}
              >
                En cuotas
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid gap-2 rounded-[16px] bg-[#f4efe4] p-4 text-sm sm:grid-cols-2">
          <p className="flex items-center justify-between gap-2">
            <span className="text-[#5c6258]">Total contado</span>
            <strong className="tabular-nums text-[#14251f]">
              {formatMoney(resumen.totalContado)}
            </strong>
          </p>
          <p className="flex items-center justify-between gap-2">
            <span className="text-[#5c6258]">Total en cuotas</span>
            <strong className="tabular-nums text-[#14251f]">
              {resumen.conPlan ? formatMoney(resumen.totalCuotas) : "—"}
            </strong>
          </p>
        </div>

        <div>
          <label
            htmlFor="demo-consulta-texto"
            className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#6c6c5f]"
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
            className="focus-ring mt-1.5 w-full rounded-[14px] border border-[#d8cebb] bg-[#fffdf7] px-3 py-2.5 text-sm text-[#14251f] placeholder:text-[#746f62]"
          />
          <div className="mt-1 flex items-center justify-between gap-2">
            {validacion.ok ? (
              <p className="text-sm text-[#2f6b4f]">Consulta lista para enviar.</p>
            ) : (
              <p role="alert" className="text-sm text-[#b42318]">
                {validacion.error}
              </p>
            )}
            <span className="text-sm text-[#5c6258]">
              {consulta.length}/{MAX_CONSULTA}
            </span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#6c6c5f]">
              Vista previa del mensaje
            </p>
            <span className="rounded-full bg-[#2d4fe3] px-2.5 py-0.5 text-[0.62rem] font-bold uppercase tracking-[0.1em] text-[#fffaf0]">
              Ejemplo
            </span>
          </div>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-[16px] border border-[#14251f]/20 bg-[#fffdf7] p-4 font-sans text-sm leading-[1.65] text-[#14251f]">
            {mensaje}
          </pre>
          {urlVentaDemo ? (
            <div className="mt-2 rounded-[16px] border border-[#14251f]/20 bg-[#d8f36a] p-4">
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-[#14251f]">
                Link de venta para cargarla en el sistema
              </p>
              <p className="mt-1 break-all text-sm text-[#3b4d2a]">
                {urlVentaDemo}
              </p>
              <button
                type="button"
                onClick={() => void copiar(urlVentaDemo, "link")}
                className="focus-ring mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#14251f] px-4 text-sm font-bold text-[#14251f] transition-colors hover:bg-[#e6fa8b] motion-reduce:transition-none"
              >
                <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                {copiado === "link" ? "Link copiado" : "Copiar link de venta"}
              </button>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2dacb] pt-4">
          <button
            type="button"
            onClick={onVaciar}
            disabled={items.length === 0}
            className="focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-2 text-sm font-bold text-[#b42318] transition-colors hover:bg-[#fdecea] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
            Vaciar consulta
          </button>
          <span className="inline-flex items-center gap-1.5 text-sm text-[#5c6258]">
            <ShoppingBag aria-hidden="true" className="h-3.5 w-3.5" />
            Solo en esta sesión · {formatearFechaDemo(escenario.fechaISO)}
          </span>
        </div>
      </div>
    </Sheet>
  );
}

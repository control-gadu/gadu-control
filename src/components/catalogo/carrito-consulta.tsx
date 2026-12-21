"use client";

import { useEffect, useState } from "react";
import { Copy, Gift, MessageCircle, Minus, Plus, ShoppingBag, Sparkles, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  MAX_CONSULTA,
  MIN_CONSULTA,
  parametrosPlanParaVenta,
  mensajeConsultaCatalogo,
  resumenCarrito,
  validarConsulta,
  type ItemCarrito,
  type ModalidadCarrito,
} from "./carrito";
import {
  destinoWhatsapp,
  linkWhatsapp,
  precioCatalogo,
  preciosProducto,
  urlAbsoluta,
  urlCargaVenta,
  urlCatalogo,
  type NegocioCatalogo,
} from "@/lib/catalogo";
import { proponerComboNube } from "@/lib/combosNube";
import {
  DATOS_COMPRADOR_VACIO,
  type DatosComprador,
} from "@/lib/comprador";
import { registrarEventoCatalogo } from "@/lib/traficoNube";
import {
  DESCUENTO_COMBO_SUGERIDO,
  nombrePropuestoCombo,
  resumenPropuestaCombo,
} from "@/lib/propuestasCombo";
import { DatosCompradorCampos } from "./datos-comprador-campos";

export interface CarritoConsultaProps {
  open: boolean;
  onClose: () => void;
  items: ItemCarrito[];
  onCantidad: (productoId: string, cantidad: number) => void;
  onQuitar: (productoId: string) => void;
  onVaciar: () => void;
  /** Fase 57: modalidad de la consulta (contado o plan en cuotas). */
  modalidad: ModalidadCarrito;
  onModalidad: (modalidad: ModalidadCarrito) => void;
  negocio: NegocioCatalogo;
  vendedorTelefono?: string | null;
  vendedorNombre?: string | null;
  /** Fase 54: referencia interna ("Link de: …") cuando compartió una empleada. */
  referenciaInterna?: string | null;
  referido?: string | null;
}

/** Copia al portapapeles con fallback silencioso. */
async function copiar(texto: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    /* sin permiso */
  }
  return false;
}

/**
 * Carrito + consulta del catálogo público (Fase 51 / E3).
 *
 * El catálogo NO vende ni cobra: arma un mensaje estructurado y lo manda por
 * WhatsApp a la vendedora (si el link trae su `?ref=`) o al negocio. La
 * consulta escrita es obligatoria antes de habilitar el envío.
 */
export function CarritoConsulta({
  open,
  onClose,
  items,
  onCantidad,
  onQuitar,
  onVaciar,
  modalidad,
  onModalidad,
  negocio,
  vendedorTelefono,
  vendedorNombre,
  referenciaInterna,
  referido,
}: CarritoConsultaProps) {
  const { toast } = useToast();
  const [texto, setTexto] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [proponiendo, setProponiendo] = useState(false);
  const [propuestaEnviada, setPropuestaEnviada] = useState(false);
  const [comprador, setComprador] = useState<DatosComprador>(DATOS_COMPRADOR_VACIO);
  /** Honeypot: si un bot lo completa, descartamos el envío sin error visible. */
  const [trampa, setTrampa] = useState("");

  useEffect(() => {
    if (!open) {
      setTexto("");
      setCopiado(false);
      setProponiendo(false);
      setPropuestaEnviada(false);
      setComprador(DATOS_COMPRADOR_VACIO);
    }
  }, [open]);

  useEffect(() => {
    if (!copiado) return;
    const timer = window.setTimeout(() => setCopiado(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copiado]);

  const resumen = resumenCarrito(items, modalidad);
  const propuestaResumen = resumenPropuestaCombo(items);
  const validacion = validarConsulta(texto);
  const destino = destinoWhatsapp(
    { telefono: negocio.telefono, nombre_negocio: negocio.nombre_negocio },
    { telefono: vendedorTelefono, nombre: vendedorNombre },
  );
  const nombreDestino =
    (vendedorNombre ?? "").trim() || (negocio.nombre_negocio ?? "").trim() || "el negocio";

  const rutaCatalogo = urlCatalogo(negocio.slug, referido);
  const url =
    typeof window !== "undefined"
      ? urlAbsoluta(rutaCatalogo, window.location.origin)
      : rutaCatalogo;

  // B3: link directo con los productos y el plan para cargar la venta.
  // B3-extended: incluye modalidad (cuotas/contado) y plan acordado.
  // Convertir a URL absoluta para que sea clickeable en WhatsApp.
  const linkVentaRelativa = urlCargaVenta({
    negocioSlug: negocio.slug,
    items: items
      .filter((item) => item.cantidad > 0)
      .map((item) => ({
        productoId: item.producto.id,
        productoSlug: item.producto.slug ?? null,
        cantidad: item.cantidad,
      })),
    referido,
    promo: items.some((item) => Boolean(item.producto.precio_oferta)),
    ...(modalidad === "cuotas"
      ? parametrosPlanParaVenta(items, modalidad)
      : {}),
  });

  const linkVenta =
    linkVentaRelativa &&
    typeof window !== "undefined" &&
    linkVentaRelativa.startsWith("/")
      ? `${window.location.origin}${linkVentaRelativa}`
      : linkVentaRelativa;

  const mensaje = validacion.ok
    ? `${mensajeConsultaCatalogo({
        items,
        consulta: validacion.texto,
        negocio,
        vendedor: { nombre: vendedorNombre },
        referenciaInterna,
        modalidad,
        url,
        urlVenta: linkVenta,
        moneda: negocio.moneda,
        comprador,
      })}`
    : "";
  const whatsapp = validacion.ok && destino ? linkWhatsapp(destino.telefono, mensaje) : null;

  const cambiarComprador = (campo: keyof DatosComprador, valor: string) => {
    setComprador((actual) => ({ ...actual, [campo]: valor }));
  };

  const enviarCopiando = async () => {
    if (trampa.trim().length > 0) return;
    const ok = await copiar(mensaje);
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
        description: "Seleccioná el texto del mensaje y copialo a mano.",
        tone: "error",
      });
    }
  };

  const proponerCombo = async () => {
    if (items.length < 2 || proponiendo) return;
    setProponiendo(true);
    const nombre = nombrePropuestoCombo(items);
    const resultado = await proponerComboNube({
      slug: negocio.slug,
      nombre,
      items: items.map((item) => ({
        productoId: item.producto.id,
        cantidad: item.cantidad,
      })),
      descuentoPct: DESCUENTO_COMBO_SUGERIDO,
    });
    setProponiendo(false);

    if (!resultado.ok) {
      toast({
        title: "No pudimos enviar la propuesta",
        description: resultado.error ?? "Probá de nuevo en unos segundos.",
        tone: "error",
      });
      return;
    }

    setPropuestaEnviada(true);
    toast({
      title: resultado.repetida ? "Propuesta ya enviada" : "Propuesta enviada",
      description:
        "La dueña revisa stock, imagen y precio. No se publica ni se cobra automáticamente.",
      tone: "success",
    });
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Tu consulta"
      description="Revisá los productos y escribinos qué necesitás."
    >
      <div className="space-y-4">
        {items.length === 0 ? (
          <p className="text-sm text-ink-2">Todavía no agregaste productos.</p>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => {
              const { contadoVigente, cuotas, resumenCuotas } = preciosProducto(
                item.producto,
                negocio.moneda,
              );
              const unitario =
                modalidad === "cuotas" && cuotas ? cuotas : contadoVigente;
              return (
                <li
                  key={item.producto.id}
                  className="rounded-lg border border-line p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">
                        {item.producto.nombre}
                      </p>
                      <p className="text-sm text-ink-2 tabular">
                        {precioCatalogo(unitario, negocio.moneda)}
                        {resumenCuotas ? ` · ${resumenCuotas}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onQuitar(item.producto.id)}
                      aria-label={`Quitar ${item.producto.nombre}`}
                      className="focus-ring inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-3 transition hover:bg-surface-2 hover:text-danger"
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => onCantidad(item.producto.id, item.cantidad - 1)}
                        disabled={item.cantidad <= 1}
                        aria-label={`Quitar una unidad de ${item.producto.nombre}`}
                      >
                        <Minus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                      </Button>
                      <span className="tabular w-10 text-center font-semibold text-ink">
                        {item.cantidad}
                      </span>
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => onCantidad(item.producto.id, item.cantidad + 1)}
                        disabled={item.cantidad >= item.producto.stock_actual}
                        aria-label={`Agregar una unidad de ${item.producto.nombre}`}
                      >
                        <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                      </Button>
                    </div>
                    <span className="tabular font-semibold text-ink">
                      {precioCatalogo(unitario * item.cantidad, negocio.moneda)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {items.length > 0 ? (
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Modalidad de la consulta"
          >
            <span className="text-sm text-ink-2">Consultar por:</span>
            <button
              type="button"
              aria-pressed={modalidad === "contado"}
              onClick={() => onModalidad("contado")}
              className={
                modalidad === "contado"
                  ? "focus-ring rounded-full border border-accent bg-accent px-3 py-1.5 text-sm font-semibold text-surface"
                  : "focus-ring rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-medium text-ink-2 hover:border-line-strong"
              }
            >
              Contado
            </button>
            <button
              type="button"
              aria-pressed={modalidad === "cuotas"}
              onClick={() => onModalidad("cuotas")}
              disabled={!resumen.conPlan}
              title={
                !resumen.conPlan
                  ? "Ningún producto del carrito tiene plan en cuotas"
                  : "Consultar el plan en cuotas"
              }
              className={
                !resumen.conPlan
                  ? "cursor-not-allowed rounded-full border border-line bg-surface-2/60 px-3 py-1.5 text-sm font-medium text-ink-3"
                  : modalidad === "cuotas"
                    ? "focus-ring rounded-full border border-accent bg-accent px-3 py-1.5 text-sm font-semibold text-surface"
                    : "focus-ring rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-medium text-ink-2 hover:border-line-strong"
              }
            >
              En cuotas
            </button>
            {!resumen.conPlan ? (
              <span className="text-xs text-ink-3">
                Ningún producto tiene plan en cuotas.
              </span>
            ) : null}
          </div>
        ) : null}

        {items.length > 0 ? (
          <div className="flex items-baseline justify-between gap-3 rounded-md border border-line bg-surface-2/50 px-3 py-2.5">
            <span className="text-sm text-ink-2">
              {resumen.items} producto{resumen.items === 1 ? "" : "s"} ·{" "}
              {resumen.unidades} unidad{resumen.unidades === 1 ? "" : "es"}
            </span>
            <span className="amount text-h2 text-ink tabular">
              {precioCatalogo(resumen.total, negocio.moneda)}
            </span>
          </div>
        ) : null}

        {items.length > 0 && resumen.conPlan ? (
          <p className="text-right text-xs text-ink-3 tabular">
            {modalidad === "cuotas"
              ? `Contado: ${precioCatalogo(resumen.totalContado, negocio.moneda)}`
              : `En cuotas: ${precioCatalogo(resumen.totalCuotas, negocio.moneda)}`}
          </p>
        ) : null}

        {items.length >= 2 ? (
          <div className="rounded-lg border border-accent/30 bg-accent-soft/30 p-3">
            <div className="flex items-start gap-2">
              <Sparkles
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              />
              <div>
                <p className="text-sm font-semibold text-ink">
                  ¿Armamos un combo con estos productos?
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
                  Podés proponer un{" "}
                  <strong>{DESCUENTO_COMBO_SUGERIDO}% de descuento</strong> a
                  acordar. La dueña revisa stock, imagen y precio antes de
                  publicarlo. <strong>No se publica ni se cobra automáticamente.</strong>
                </p>
                <p className="mt-1 text-[11px] text-ink-3 tabular">
                  Subtotal {precioCatalogo(propuestaResumen.subtotal, negocio.moneda)} ·{" "}
                  {DESCUENTO_COMBO_SUGERIDO}%{" "}
                  {precioCatalogo(propuestaResumen.descuento, negocio.moneda)} · estimado{" "}
                  {precioCatalogo(propuestaResumen.total, negocio.moneda)}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2 w-full gap-1.5"
              onClick={() => void proponerCombo()}
              loading={proponiendo}
              disabled={propuestaEnviada}
              iconLeft={<Gift className="h-4 w-4" aria-hidden="true" />}
            >
              {propuestaEnviada
                ? "Propuesta enviada a la dueña"
                : "Proponer combo a la dueña"}
            </Button>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="consulta-texto" className="text-sm font-medium text-ink-2">
            Tu consulta (opcional)
          </label>
          <textarea
            id="consulta-texto"
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
            maxLength={MAX_CONSULTA}
            rows={4}
            placeholder="Ej. ¿Hacen envío a Rosario? ¿Qué colores tenés?"
            className="focus-ring w-full resize-y rounded-md border border-line bg-surface px-3 py-2.5 text-body text-ink placeholder:text-ink-3"
          />
          <div className="flex items-center justify-between gap-2 text-xs text-ink-3">
            <span>
              Máximo {MAX_CONSULTA} caracteres
            </span>
            <span className="tabular">
              {texto.trim().length}/{MAX_CONSULTA}
            </span>
          </div>
          {!validacion.ok && texto.length > 0 ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {validacion.error}
            </p>
          ) : null}
        </div>

        <DatosCompradorCampos
          idPrefix="carrito"
          value={comprador}
          onChange={cambiarComprador}
        />

        <div className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2.5 text-sm text-ink-2">
          <p className="font-semibold text-ink">El catálogo no vende ni cobra</p>
          <p className="mt-1">
            Esto es una consulta: coordinás el pago y la entrega por WhatsApp con{" "}
            <span className="font-semibold text-ink">{nombreDestino}</span>.
          </p>
        </div>

        <div className="space-y-2">
          {whatsapp ? (
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className={`focus-ring inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-[1.0625rem] font-semibold text-surface transition hover:opacity-90 ${
                validacion.ok ? "" : "pointer-events-none opacity-50"
              }`}
              aria-disabled={!validacion.ok}
              onClick={(evento) => {
                if (!validacion.ok) {
                  evento.preventDefault();
                  return;
                }
                void registrarEventoCatalogo(negocio.slug, "click_whatsapp");
              }}
            >
              <MessageCircle aria-hidden="true" className="h-5 w-5" strokeWidth={1.9} />
              Enviar consulta por WhatsApp
            </a>
          ) : (
            <>
              <Button
                type="button"
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => void enviarCopiando()}
                disabled={!validacion.ok}
                iconLeft={
                  copiado ? (
                    <Copy aria-hidden="true" className="h-4 w-4" />
                  ) : (
                    <MessageCircle aria-hidden="true" className="h-4 w-4" />
                  )
                }
              >
                {copiado ? "¡Consulta copiada!" : "Copiar consulta"}
              </Button>
              <p className="text-center text-xs text-ink-3">
                El negocio no tiene teléfono cargado: copiá la consulta y enviala a mano.
              </p>
            </>
          )}

          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onVaciar}
              disabled={items.length === 0}
              className="gap-1.5 text-danger"
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Vaciar carrito
            </Button>
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
              <ShoppingBag aria-hidden="true" className="h-3.5 w-3.5" />
              Carrito de este dispositivo
            </span>
          </div>
        </div>
      </div>
    </Sheet>
  );
}

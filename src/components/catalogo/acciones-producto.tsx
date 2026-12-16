"use client";

import { useEffect, useState } from "react";
import { Check, Copy, MessageCircle, Share2 } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { registrarEventoCatalogo } from "@/lib/traficoNube";
import {
  destinoWhatsapp,
  esVendedorPublico,
  limpiarNombreVendedor,
  linkWhatsapp,
  mensajeCompraProducto,
  precioCatalogo,
  preciosProducto,
  referenciaInternaDe,
  textoCuotas,
  urlAbsoluta,
  urlProductoModo,
  type NegocioCatalogo,
  type ProductoCatalogo,
} from "@/lib/catalogo";
import { cn } from "@/lib/utils";
import {
  DATOS_COMPRADOR_VACIO,
  type DatosComprador,
} from "@/lib/comprador";
import { DatosCompradorCampos } from "@/components/catalogo/datos-comprador-campos";
import {
  esRefVendedor,
  obtenerDatosVendedor,
  type DatosVendedor,
} from "@/lib/vendedoresNube";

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
    /* permiso denegado: probamos el fallback */
  }
  return copiarConSeleccion(texto);
}

export interface AccionesProductoProps {
  negocio: NegocioCatalogo;
  producto: ProductoCatalogo;
  /** Nombre de quien recomendó (se usa solo en el mensaje, no en la URL). */
  referido?: string | null;
  /** Color elegido en la ficha (Fase 17); viaja en el mensaje de WhatsApp. */
  colorSeleccionado?: string | null;
}

/**
 * Cierre de compra de la ficha pública (Fase 10).
 *
 * Es cliente porque necesita `window.location.origin` para armar el link
 * absoluto que viaja por WhatsApp. El mensaje lleva nombre, SKU, precio, link y
 * la atribución si la clienta llegó por `?ref=`. La URL canónica de la ficha
 * (sin `ref`) se usa tanto acá como en `generateMetadata`.
 *
 * "Copiar Link" usa `navigator.clipboard` y, si el navegador lo bloquea, cae al
 * `execCommand` clásico; si tampoco se puede, deja la URL visible para copiarla
 * a mano. Si el negocio no cargó teléfono, se oculta el CTA de WhatsApp pero el
 * link igual se puede copiar.
 */
export function AccionesProducto({
  negocio,
  producto,
  referido,
  colorSeleccionado,
}: AccionesProductoProps) {
  const { toast } = useToast();
  const [origen, setOrigen] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [mensajeCopiado, setMensajeCopiado] = useState(false);
  const [errorCopia, setErrorCopia] = useState(false);
  const [vendedor, setVendedor] = useState<DatosVendedor | null>(null);
  /** Barrera: WhatsApp no se abre hasta que la clienta confirma. */
  const [confirmandoCompra, setConfirmandoCompra] = useState(false);
  const [comprador, setComprador] = useState<DatosComprador>(DATOS_COMPRADOR_VACIO);

  useEffect(() => {
    setOrigen(window.location.origin);
  }, []);

  useEffect(() => {
    let activo = true;
    if (!esRefVendedor(referido)) {
      setVendedor(null);
      return;
    }
    void obtenerDatosVendedor(negocio.slug, referido).then((datos) => {
      if (activo) setVendedor(datos);
    });
    return () => {
      activo = false;
    };
  }, [negocio.slug, referido]);

  useEffect(() => {
    if (!copiado) return;
    const timer = window.setTimeout(() => setCopiado(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copiado]);

  useEffect(() => {
    if (!mensajeCopiado) return;
    const timer = window.setTimeout(() => setMensajeCopiado(false), 2200);
    return () => window.clearTimeout(timer);
  }, [mensajeCopiado]);

  // El modo decide el `?vender=1`: la ficha para copiar/compartir queda limpia;
  // el mensaje de compra usa la ficha con intención de venta. Ambas conservan
  // el `?ref=` si corresponde.
  const rutaCanonica = urlProductoModo(
    negocio.slug,
    producto.slug ?? producto.id,
    referido,
    "cliente",
  );
  const rutaVenta = urlProductoModo(
    negocio.slug,
    producto.slug ?? producto.id,
    referido,
    "vendedora",
  );
  const referidoVisible = esRefVendedor(referido)
    ? esVendedorPublico(vendedor?.rol)
      ? limpiarNombreVendedor(vendedor?.nombre)
      : null
    : referido;
  // El nombre visible no sirve como atribución: `/ventas/nueva` sólo acepta
  // `ref` con UUID. Se conserva el UUID para la venta y el nombre sólo para
  // el texto de WhatsApp.
  const url = origen ? urlAbsoluta(rutaVenta, origen) : rutaVenta;
  // P5c: URL pública para copiar/compartir (sin `vender=1`).
  const urlCompartir = origen ? urlAbsoluta(rutaCanonica, origen) : rutaCanonica;
  // El mensaje usa el precio que ve la clienta: la oferta si está vigente.
  const {
    contadoVigente,
    cuotas: totalCuotas,
    cantidadCuotas,
    resumenCuotas: resumenBase,
  } = preciosProducto(producto);
  // Fase 85: el resumen de cuotas se escribe en la moneda del negocio.
  const resumenCuotas =
    totalCuotas != null && cantidadCuotas != null
      ? textoCuotas(totalCuotas, cantidadCuotas, negocio.moneda)
      : resumenBase;
  // Fase 54: sólo la revendedora se muestra como vendedora pública; una
  // empleada dirige el WhatsApp al negocio y deja la referencia interna.
  const publico = esVendedorPublico(vendedor?.rol);
  const destino = destinoWhatsapp(negocio, publico ? vendedor : null);
  const nombreVendedor = publico ? limpiarNombreVendedor(vendedor?.nombre) : null;
  const referenciaInterna = referenciaInternaDe(vendedor?.rol, vendedor?.nombre);
  // B3: link directo para que la vendedora/dueña cargue la venta.
  // Fase 119: se usa la ficha pública con `vender=1`; la ruta interna
  // `/ventas/nueva` nunca viaja al WhatsApp de la clienta.
  const mensaje = mensajeCompraProducto(
    producto.nombre,
    producto.codigo,
    contadoVigente,
    url,
    referidoVisible,
    colorSeleccionado,
    nombreVendedor,
    resumenCuotas,
    referenciaInterna,
    null,
    negocio.moneda,
    comprador,
  );
  const whatsapp = destino ? linkWhatsapp(destino.telefono, mensaje) : null;

  const cambiarComprador = (campo: keyof DatosComprador, valor: string) => {
    setComprador((actual) => ({ ...actual, [campo]: valor }));
  };

  function abrirWhatsapp() {
    if (!whatsapp) return;
    setConfirmandoCompra(false);
    void registrarEventoCatalogo(negocio.slug, "click_whatsapp", producto.id);
    window.open(whatsapp, "_blank", "noopener,noreferrer");
  }

  async function copiarMensaje() {
    const ok = await copiarTexto(mensaje);
    setMensajeCopiado(ok);
  }

  async function copiarLink() {
    const absoluta =
      typeof window !== "undefined"
        ? urlAbsoluta(
            // P5c: compartir/copiar usa la URL limpia (nunca `vender=1`).
            rutaCanonica,
            window.location.origin,
          )
        : rutaCanonica;

    const ok = await copiarTexto(absoluta);

    if (ok) {
      setErrorCopia(false);
      setCopiado(true);
      void registrarEventoCatalogo(negocio.slug, "click_compartir", producto.id);
    } else {
      setCopiado(false);
      setErrorCopia(true);
    }
  }

  /**
   * P5c: compartir nativo (WhatsApp/SMS/etc.). Si el navegador no lo soporta o
   * falla, copia el link limpio. Cancelar (`AbortError`) no es un error.
   */
  async function compartir() {
    // A14: URL limpia resuelta en el handler con el origen real (nunca
    // `vender=1`, aunque el componente todavía no haya montado el estado).
    const absoluta =
      typeof window !== "undefined"
        ? urlAbsoluta(rutaCanonica, window.location.origin)
        : rutaCanonica;

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      try {
        await navigator.share({
          title: producto.nombre,
          text: `Mirá ${producto.nombre} en el catálogo`,
          url: absoluta,
        });
        void registrarEventoCatalogo(negocio.slug, "click_compartir", producto.id);
        return;
      } catch (fallo) {
        const cancelado =
          fallo instanceof DOMException && fallo.name === "AbortError";
        if (cancelado) return;
      }
    }

    const ok = await copiarTexto(absoluta);
    if (ok) {
      setErrorCopia(false);
      setCopiado(true);
      toast({
        title: "Link copiado",
        description: "Ya podés pegarlo en WhatsApp o donde quieras.",
        tone: "success",
      });
    } else {
      setCopiado(false);
      setErrorCopia(true);
      toast({
        title: "No pudimos compartir",
        description: "Copiá el link a mano desde el aviso.",
        tone: "error",
      });
    }
  }

  return (
    <div className="space-y-3">
      <DatosCompradorCampos
        idPrefix="producto"
        value={comprador}
        onChange={cambiarComprador}
      />

      {whatsapp ? (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(evento) => {
            // Barrera anti-toque accidental: primero se confirma. Cmd/Ctrl/Shift/
            // Alt + click (abrir en otra pestaña) y el click con rueda pasan de largo.
            if (
              evento.metaKey ||
              evento.ctrlKey ||
              evento.shiftKey ||
              evento.altKey ||
              evento.button !== 0
            ) {
              void registrarEventoCatalogo(
                negocio.slug,
                "click_whatsapp",
                producto.id,
              );
              return;
            }
            evento.preventDefault();
            setConfirmandoCompra(true);
          }}
          className={cn(
            buttonVariants({ variant: "primary", size: "lg" }),
            "w-full min-h-[56px] gap-2 text-[1.0625rem]",
          )}
        >
          <MessageCircle
            aria-hidden="true"
            className="h-5 w-5"
            strokeWidth={1.9}
          />
          Comprar por WhatsApp
        </a>
      ) : (
        <div className="space-y-2">
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            onClick={() => void copiarMensaje()}
            className="min-h-[56px] gap-2 text-[1.0625rem]"
            iconLeft={
              mensajeCopiado ? (
                <Check aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
              ) : (
                <MessageCircle
                  aria-hidden="true"
                  className="h-5 w-5"
                  strokeWidth={1.9}
                />
              )
            }
          >
            {mensajeCopiado ? "¡Mensaje copiado!" : "Copiar mensaje para WhatsApp"}
          </Button>
          <p className="text-center text-xs text-ink-3">
            {destino
              ? "Copiá el mensaje y envialo por WhatsApp."
              : "El negocio no tiene un teléfono cargado: copiá el mensaje y envialo a mano."}
          </p>
        </div>
      )}

      <Button
        type="button"
        variant="outline"
        size="md"
        fullWidth
        onClick={() => void copiarLink()}
        iconLeft={
          copiado ? (
            <Check aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
          ) : (
            <Copy aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          )
        }
        className={cn("gap-2", copiado && "text-accent")}
      >
        {copiado ? "¡Copiado!" : "Copiar Link"}
      </Button>

      {/* P5c: compartir nativo con fallback a copiar el link limpio. */}
      <Button
        type="button"
        variant="ghost"
        size="md"
        fullWidth
        onClick={() => void compartir()}
        iconLeft={
          <Share2 aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        }
        className="gap-2"
      >
        Compartir
      </Button>

      {copiado ? (
        <p role="status" className="text-center text-sm font-medium text-accent">
          ¡Copiado! Ya podés pegarlo en WhatsApp.
        </p>
      ) : null}

      {errorCopia ? (
        <div
          role="alert"
          className="space-y-1.5 rounded-md border border-amber/40 bg-amber-soft/60 px-3 py-2 text-sm text-ink-2"
        >
          <p>No pudimos copiarlo. Copiá el link a mano:</p>
          <code className="block select-all break-all rounded-sm bg-surface px-2 py-1 font-mono text-xs text-ink">
            {urlCompartir}
          </code>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmandoCompra}
        title="¿Querés comprar este producto?"
        description={`${producto.nombre} · ${precioCatalogo(contadoVigente, negocio.moneda)}`}
        confirmLabel="Sí, abrir WhatsApp"
        cancelLabel="No, volver al catálogo"
        onConfirm={abrirWhatsapp}
        onClose={() => setConfirmandoCompra(false)}
      >
        <p className="text-sm text-ink-2">
          Te vamos a abrir WhatsApp con el mensaje de compra ya escrito. Podés
          revisarlo antes de enviarlo.
        </p>
      </ConfirmDialog>
    </div>
  );
}

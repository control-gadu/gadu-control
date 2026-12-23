"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardPaste, Search, UserPlus, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import { crearClienteLocal } from "@/hooks/useData";
import {
  DATOS_COMPRADOR_VACIO,
  MAX_TEXTO_COMPRADOR,
  buscarClientesSimilares,
  nombreCompletoComprador,
  normalizarDatosComprador,
  parsearDatosComprador,
  tieneDatosComprador,
  type DatosComprador,
} from "@/lib/comprador";
import {
  emparejarProductosDetectados,
  parsearProductosWhatsApp,
  type ProductoDetectadoWhatsApp,
} from "@/lib/ventaWhatsApp";
import { formatPhone } from "@/lib/format";
import type { Cliente } from "@/types/models";

export interface ProductoDetectablePedido {
  id: string;
  nombre: string;
}

export interface ClienteDelPedidoProps {
  /** Clientes visibles para el rol actual (la revendedora sólo ve los suyos). */
  clientes: readonly Cliente[];
  /** Se llama con el cliente elegido o recién creado. */
  onClienteListo: (cliente: Cliente) => void;
  /** Catálogo visible para emparejar los productos que aparezcan en el mensaje. */
  productos?: readonly ProductoDetectablePedido[];
  /** Aplica al pedido los productos detectados que coincidieron con el catálogo. */
  onAplicarProductos?: (
    items: Array<{ productoId: string; nombre: string; cantidad: number }>,
  ) => void;
  /** Avisa los datos detectados/editados para reutilizarlos en el alta rápida. */
  onDatosChange?: (datos: DatosComprador) => void;
}

const SIN_PRODUCTOS: readonly ProductoDetectablePedido[] = [];

const ID_PREFIJO = "cliente-del-pedido";

/**
 * Panel de recepción de un pedido de WhatsApp.
 *
 * El vendedor puede pegar el mensaje que envió la clienta (que incluye el
 * bloque `Datos del comprador:`) y extraer Nombre/Apellido/WhatsApp. Antes de
 * crear un cliente se buscan coincidencias por teléfono y nombre normalizados;
 * si no hay, se guarda en un toque con `crearClienteLocal` (mismo camino
 * local-first que el resto de la libreta).
 */
export function ClienteDelPedido({
  clientes,
  onClienteListo,
  productos = SIN_PRODUCTOS,
  onAplicarProductos,
  onDatosChange,
}: ClienteDelPedidoProps) {
  const { toast } = useToast();
  const { abrirAviso, bloqueado } = useSuscripcion();
  const [mensaje, setMensaje] = useState("");
  const [datos, setDatos] = useState<DatosComprador>(DATOS_COMPRADOR_VACIO);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [notaExtraccion, setNotaExtraccion] = useState("");
  const [productosDetectados, setProductosDetectados] = useState<
    ProductoDetectadoWhatsApp[]
  >([]);
  const textareaMensajeRef = useRef<HTMLTextAreaElement | null>(null);
  const [leyendoPortapapeles, setLeyendoPortapapeles] = useState(false);
  const [avisoPortapapeles, setAvisoPortapapeles] =
    useState<string | null>(null);

  useEffect(() => {
    onDatosChange?.(datos);
  }, [datos, onDatosChange]);

  const coincidencias = useMemo(
    () => buscarClientesSimilares(clientes, datos),
    [clientes, datos],
  );
  const emparejamiento = useMemo(
    () => emparejarProductosDetectados(productosDetectados, productos),
    [productosDetectados, productos],
  );
  const nombre = nombreCompletoComprador(datos);
  const hayDatos = tieneDatosComprador(datos);
  const puedeGuardar = nombre.length >= 2 && !guardando;

  const extraerDelMensaje = (texto: string, silencioso = false) => {
    const encontrados = parsearDatosComprador(texto);
    const detectados = parsearProductosWhatsApp(texto);
    setProductosDetectados(detectados);

    if (!tieneDatosComprador(encontrados) && detectados.length === 0) {
      setNotaExtraccion("");
      if (!silencioso) {
        toast({
          title: "No encontramos datos del comprador",
          description:
            "El mensaje tiene que incluir líneas como “Nombre:”, “Apellido:” y “WhatsApp:” (o productos con cantidad, por ejemplo “2 × Aritos”).",
          tone: "info",
        });
      }
      return;
    }

    if (!tieneDatosComprador(encontrados)) {
      setNotaExtraccion(
        `Se detectaron ${detectados.length} producto${detectados.length === 1 ? "" : "s"} en el mensaje. Revisalos y aplicalos al pedido.`,
      );
      if (!silencioso) {
        toast({
          title: "Productos detectados en el mensaje",
          description: "Revisá cantidades y nombres antes de aplicarlos al pedido.",
          tone: "info",
        });
      }
      return;
    }

    setDatos((actual) => ({
      nombre: encontrados.nombre || actual.nombre,
      apellido: encontrados.apellido || actual.apellido,
      whatsapp: encontrados.whatsapp || actual.whatsapp,
    }));
    setError("");

    const faltan: string[] = [];
    if (!encontrados.nombre) faltan.push("Nombre");
    if (!encontrados.apellido) faltan.push("Apellido");
    if (!encontrados.whatsapp) faltan.push("WhatsApp");
    const completa = faltan.length === 0;

    setNotaExtraccion(
      completa
        ? "Datos completos encontrados: Nombre, Apellido y WhatsApp."
        : `Extracción parcial. Faltan: ${faltan.join(", ")}.`,
    );
    if (!silencioso) {
      toast({
        title: completa
          ? "Datos del comprador cargados"
          : "Datos parciales del comprador",
        description: completa
          ? "Revisalos y elegí un cliente existente o guardalo en la libreta."
          : `Revisá los campos que faltan (${faltan.join(", ")}).`,
        tone: completa ? "success" : "info",
      });
    }
  };

  /**
   * En móviles algunos WebViews no disparan `onChange` de React al pegar o
   * dictar: leemos siempre el valor nativo del textarea en `onInput` y también
   * al tocar “Extraer”. El estado sigue siendo la única fuente para el render.
   */
  const tomarMensajeNativo = (valorCrudo: string) => {
    const recortado = valorCrudo.slice(0, MAX_TEXTO_COMPRADOR);
    setMensaje((actual) => (actual === recortado ? actual : recortado));
    if (recortado.trim()) setAvisoPortapapeles(null);
  };

  // En móvil el pegado puede llegar como `input` (teclado) sin evento `paste`:
  // al editar/pegar el textarea volvemos a extraer tras una pausa breve.
  useEffect(() => {
    if (!mensaje.trim()) return;
    const temporizador = window.setTimeout(() => {
      extraerDelMensaje(mensaje, true);
    }, 450);
    return () => window.clearTimeout(temporizador);
  }, [mensaje]);

  const pegarDesdePortapapeles = async () => {
    if (leyendoPortapapeles || guardando) return;

    let texto = "";
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.readText) {
        throw new Error("sin portapapeles");
      }
      setLeyendoPortapapeles(true);
      texto = await navigator.clipboard.readText();
    } catch {
      // Fallback manual: enfocamos el textarea para que lo peguen a mano.
      const aviso =
        "No pudimos leer el portapapeles. Tocá el campo del mensaje y pegalo con el menú de tu teléfono (Mantener → Pegar). También podés escribirlo a mano.";
      setAvisoPortapapeles(aviso);
      textareaMensajeRef.current?.focus();
      textareaMensajeRef.current?.scrollIntoView?.({
        block: "center",
        behavior: "smooth",
      });
      toast({
        title: "No pudimos leer el portapapeles",
        description: aviso,
        tone: "info",
      });
      return;
    } finally {
      setLeyendoPortapapeles(false);
    }

    if (!texto.trim()) {
      setAvisoPortapapeles(
        "El portapapeles está vacío. Copiá el mensaje del comprador y probá de nuevo.",
      );
      toast({
        title: "El portapapeles está vacío",
        description: "Copiá el mensaje del comprador y probá de nuevo.",
        tone: "info",
      });
      return;
    }

    const recortado = texto.slice(0, MAX_TEXTO_COMPRADOR);
    setAvisoPortapapeles(null);
    setMensaje(recortado);
    extraerDelMensaje(recortado);
  };

  const cambiarCampo = (campo: keyof DatosComprador, valor: string) => {
    setDatos((actual) => ({ ...actual, [campo]: valor }));
    setError("");
    setNotaExtraccion("");
  };

  const cambiarCantidadDetectada = (indice: number, valor: string) => {
    const cantidad = Math.max(1, Math.min(99, Math.trunc(Number(valor) || 1)));
    setProductosDetectados((actual) =>
      actual.map((item, i) => (i === indice ? { ...item, cantidad } : item)),
    );
  };

  const quitarProductoDetectado = (indice: number) => {
    setProductosDetectados((actual) => actual.filter((_, i) => i !== indice));
  };

  const aplicarProductosDetectados = () => {
    if (!onAplicarProductos) return;
    const { coincidencias: lista, sinCoincidencia } = emparejamiento;
    if (lista.length === 0) {
      toast({
        title: "Sin productos para aplicar",
        description:
          "Ninguno de los productos detectados coincide con tu catálogo.",
        tone: "info",
      });
      return;
    }
    onAplicarProductos(lista);
    toast({
      title: `${lista.length} producto${lista.length === 1 ? "" : "s"} aplicado${lista.length === 1 ? "" : "s"} al pedido`,
      description:
        sinCoincidencia.length > 0
          ? `Quedaron ${sinCoincidencia.length} sin coincidencia con tu catálogo.`
          : undefined,
      tone: "success",
    });
    setProductosDetectados([]);
  };

  const usarCliente = (cliente: Cliente) => {
    onClienteListo(cliente);
  };

  const guardar = async () => {
    if (guardando) return;
    const limpios = normalizarDatosComprador(datos);
    const nombreLimpio = nombreCompletoComprador(limpios);
    if (nombreLimpio.length < 2) {
      setError("Escribí el nombre del comprador.");
      return;
    }

    setGuardando(true);
    setError("");
    try {
      const creado = await crearClienteLocal({
        nombre: nombreLimpio,
        telefono: limpios.whatsapp || null,
        direccion: null,
        notas: null,
      });
      toast({
        title: "Cliente agregado",
        description: `${creado.nombre} ya está en tu libreta.`,
        tone: "success",
      });
      onClienteListo(creado);
    } catch (fallo) {
      const mensajeError =
        fallo instanceof Error && fallo.message ? fallo.message : "";
      if (/carg[aá] saldo/i.test(mensajeError)) {
        if (bloqueado) {
          abrirAviso();
        } else {
          toast({
            title: "Necesitás cargar saldo",
            description: mensajeError,
            tone: "error",
          });
        }
      } else {
        setError(
          mensajeError || "No pudimos guardar el cliente. Probá de nuevo.",
        );
      }
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Card tone="accent" className="border-accent/30">
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-accent/30 bg-surface text-accent">
            <ClipboardPaste aria-hidden="true" className="h-5 w-5" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <h2 className="text-h2 text-ink">Cliente del pedido</h2>
            <p className="mt-1 text-sm text-ink-2">
              Pegá el mensaje de WhatsApp y completá los datos. Si ya existe lo
              detectamos; si no, lo guardás en tu libreta y seguimos con la venta.
            </p>
          </div>
        </div>

        <Field
          label="Pegar mensaje de WhatsApp"
          htmlFor={`${ID_PREFIJO}-mensaje`}
          hint="Copiá el mensaje del comprador y pegalo acá; también podés escribir los datos a mano."
        >
          <div className="space-y-2">
            <Textarea
              id={`${ID_PREFIJO}-mensaje`}
              ref={textareaMensajeRef}
              value={mensaje}
              onChange={(evento) => {
                setNotaExtraccion("");
                tomarMensajeNativo(evento.currentTarget.value);
              }}
              onInput={(evento) =>
                tomarMensajeNativo(evento.currentTarget.value)
              }
              onPaste={(evento) => {
                const pegado = evento.clipboardData.getData("text");
                if (!pegado.trim()) return;
                evento.preventDefault();
                const recortado = pegado.slice(0, MAX_TEXTO_COMPRADOR);
                setAvisoPortapapeles(null);
                setMensaje(recortado);
                extraerDelMensaje(recortado);
              }}
              rows={3}
              maxLength={MAX_TEXTO_COMPRADOR}
              placeholder="Pegá acá el mensaje que te llegó..."
              aria-label="Mensaje de WhatsApp del comprador"
              aria-describedby={
                avisoPortapapeles
                  ? `${ID_PREFIJO}-aviso-portapapeles`
                  : undefined
              }
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const nativo = textareaMensajeRef.current?.value;
                const texto =
                  typeof nativo === "string"
                    ? nativo.slice(0, MAX_TEXTO_COMPRADOR)
                    : mensaje;
                if (texto !== mensaje) setMensaje(texto);
                extraerDelMensaje(texto);
              }}
              disabled={!mensaje.trim() || guardando}
              iconLeft={<Search aria-hidden="true" className="h-4 w-4" />}
            >
              Extraer datos del mensaje
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void pegarDesdePortapapeles()}
              loading={leyendoPortapapeles}
              disabled={guardando}
              iconLeft={
                <ClipboardPaste aria-hidden="true" className="h-4 w-4" />
              }
            >
              Pegar desde portapapeles
            </Button>
            {avisoPortapapeles ? (
              <p
                id={`${ID_PREFIJO}-aviso-portapapeles`}
                role="status"
                aria-live="polite"
                className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-xs text-ink-2"
              >
                {avisoPortapapeles}
              </p>
            ) : null}
            {notaExtraccion ? (
              <p role="status" aria-live="polite" className="text-xs text-ink-2">
                {notaExtraccion}
              </p>
            ) : null}
          </div>
        </Field>

        {productosDetectados.length > 0 ? (
          <div className="space-y-2 rounded-md border border-accent/30 bg-accent-soft/40 p-3">
            <div>
              <p className="text-sm font-semibold text-ink">
                Productos detectados en el mensaje
              </p>
              <p className="text-xs text-ink-2">
                Revisá cantidades y nombres. Podés editar la cantidad o quitar
                filas antes de aplicar; los que no coincidan con tu catálogo no
                se agregan.
              </p>
            </div>
            <ul className="space-y-2">
              {productosDetectados.map((item, indice) => (
                <li
                  key={`detectado-${indice}-${item.nombre}`}
                  className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-1.5"
                >
                  <Input
                    type="number"
                    min={1}
                    max={99}
                    inputMode="numeric"
                    value={item.cantidad}
                    onChange={(evento) =>
                      cambiarCantidadDetectada(indice, evento.target.value)
                    }
                    aria-label={`Cantidad de ${item.nombre}`}
                    className="w-16"
                  />
                  <span className="min-w-0 flex-1 break-words text-sm text-ink-2">
                    {item.nombre}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => quitarProductoDetectado(indice)}
                    aria-label={`Quitar ${item.nombre} de los productos detectados`}
                  >
                    Quitar
                  </Button>
                </li>
              ))}
            </ul>
            {emparejamiento.sinCoincidencia.length > 0 ? (
              <p className="text-xs text-ink-2">
                Sin coincidencia en tu catálogo:{" "}
                {emparejamiento.sinCoincidencia.map((item) => item.nombre).join(", ")}.
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={aplicarProductosDetectados}
                disabled={
                  !onAplicarProductos ||
                  emparejamiento.coincidencias.length === 0
                }
              >
                Aplicar productos al pedido
              </Button>
              <span className="text-xs text-ink-3">
                {emparejamiento.coincidencias.length} de{" "}
                {productosDetectados.length} coinciden con tu catálogo.
              </span>
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre" htmlFor={`${ID_PREFIJO}-nombre`}>
            <Input
              id={`${ID_PREFIJO}-nombre`}
              name="cliente-pedido-nombre"
              value={datos.nombre}
              onChange={(evento) => cambiarCampo("nombre", evento.target.value)}
              maxLength={60}
              autoComplete="given-name"
              placeholder="Nombre"
            />
          </Field>
          <Field label="Apellido" htmlFor={`${ID_PREFIJO}-apellido`}>
            <Input
              id={`${ID_PREFIJO}-apellido`}
              name="cliente-pedido-apellido"
              value={datos.apellido}
              onChange={(evento) => cambiarCampo("apellido", evento.target.value)}
              maxLength={60}
              autoComplete="family-name"
              placeholder="Apellido"
            />
          </Field>
          <Field
            label="WhatsApp"
            htmlFor={`${ID_PREFIJO}-whatsapp`}
            className="sm:col-span-2"
          >
            <Input
              id={`${ID_PREFIJO}-whatsapp`}
              name="cliente-pedido-whatsapp"
              value={datos.whatsapp}
              onChange={(evento) => cambiarCampo("whatsapp", evento.target.value)}
              maxLength={30}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="WhatsApp con código de área"
            />
          </Field>
        </div>

        {coincidencias.length > 0 ? (
          <div className="space-y-2 rounded-md border border-amber/40 bg-amber-soft/50 p-3">
            <p className="text-sm font-semibold text-ink">
              Ya existe en tu libreta
            </p>
            <p className="text-xs text-ink-2">
              Revisá que sea la misma persona antes de guardar un cliente nuevo.
            </p>
            <ul className="space-y-2">
              {coincidencias.slice(0, 4).map(({ cliente, motivos }) => (
                <li
                  key={cliente.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink">
                      {cliente.nombre}
                    </span>
                    <span className="block text-xs text-ink-3">
                      {cliente.telefono ? formatPhone(cliente.telefono) : "Sin teléfono"}
                      {" · "}
                      Coincide por {motivos.map((motivo) =>
                        motivo === "telefono" ? "teléfono" : "nombre",
                      ).join(" y ")}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => usarCliente(cliente)}
                    disabled={guardando}
                    iconLeft={<Users aria-hidden="true" className="h-4 w-4" />}
                  >
                    Usar este cliente
                  </Button>
                </li>
              ))}
            </ul>
            {coincidencias.length > 4 ? (
              <p className="text-xs text-ink-3">
                Hay más coincidencias. Afiná el nombre o el teléfono.
              </p>
            ) : null}
            <p className="text-xs text-ink-3">
              Si no es la misma persona, podés guardarlo igual como cliente nuevo.
            </p>
          </div>
        ) : null}

        {hayDatos && coincidencias.length === 0 ? (
          <p className="text-sm text-ink-2">
            No encontramos un cliente con esos datos. Podés guardarlo en un toque.
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={coincidencias.length > 0 ? "outline" : "primary"}
            onClick={() => void guardar()}
            loading={guardando}
            disabled={!puedeGuardar}
            iconLeft={<UserPlus aria-hidden="true" className="h-4 w-4" />}
          >
            {coincidencias.length > 0 ? "Guardar igual" : "Guardar en Clientes"}
          </Button>
          <span className="text-xs text-ink-3">
            Guarda nombre y WhatsApp. La dirección y las notas se completan después.
          </span>
        </div>
      </div>
    </Card>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Download, MessageCircle, PencilLine, RefreshCw } from "lucide-react";
import {
  compartirReciboWhatsApp,
  descargarRecibo,
  generarImagenRecibo,
  precargarHtml2Canvas,
  type ReciboData,
  type TipoComprobante,
} from "@/lib/receiptGenerator";
import { conTimeout } from "@/lib/conTimeout";
import { useToast } from "@/components/ui/toast";
import { Segmented } from "@/components/ui/segmented";
import { formatMoney, formatPhone } from "@/lib/format";
import {
  TEMAS_COLOR,
  ThemeColorPicker,
  useTheme,
  type TemaPreferencia,
} from "@/components/ui/theme-toggle";
import { useSettings } from "@/hooks/useData";
import { useAcceso } from "@/components/auth/AccesoProvider";

/** Diagnóstico de latencia del comprobante: marks best-effort, sin PII. */
function marcarModal(nombre: string): void {
  try {
    if (
      typeof performance !== "undefined" &&
      typeof performance.mark === "function"
    ) {
      performance.mark(nombre);
    }
  } catch {
    /* best-effort: nunca debe romper la generación */
  }
}

function medirModal(nombre: string, desde: string, hasta: string): void {
  try {
    if (
      typeof performance !== "undefined" &&
      typeof performance.measure === "function"
    ) {
      performance.measure(nombre, desde, hasta);
    }
  } catch {
    /* best-effort */
  }
}

export type ReciboConTipo = ReciboData & { tipo: TipoComprobante };

interface ReciboPreviewModalProps {
  open: boolean;
  onClose: () => void;
  recibo: ReciboConTipo | null;
  onReciboGenerado?: (blob: Blob) => void;
}

/** Techo para no dejar el modal en “Generando comprobante…” para siempre. */
const RECIBO_TIMEOUT_MS = 9_000;
const RECIBO_TIMEOUT_MENSAJE =
  "El comprobante tardó demasiado en generarse. Probá de nuevo.";

/**
 * Único componente de comprobantes de la app.
 *
 * Genera la imagen apenas se abre, permite editar nombre/notas/método y ofrece
 * WhatsApp + descarga. Se usa para pagos, venta inicial, estado de cuenta y
 * cuenta cancelada, evitando lógica duplicada en las pantallas.
 */
export function ReciboPreviewModal({
  open,
  onClose,
  recibo,
  onReciboGenerado,
}: ReciboPreviewModalProps) {
  const { toast } = useToast();
  const { colorTheme, resolvedTheme, theme, setTheme } = useTheme();
  const { settings, isLoading: cargandoPerfil } = useSettings({
    timeoutMs: 1_500,
    maxRetries: 0,
  });
  const { negocio } = useAcceso();
  // La identidad real del recibo es el negocio activo. Si ya está disponible,
  // no hace falta esperar `settings` (que sólo aporta fallbacks de perfil).
  const negocioConIdentidad = Boolean(
    negocio.nombre?.trim() ||
      negocio.telefono?.trim() ||
      negocio.logoUrl?.trim(),
  );
  const datosListos = !cargandoPerfil || negocioConIdentidad;
  const esperandoDatos = cargandoPerfil && !negocioConIdentidad;
  const perfilRef = useRef(settings);
  perfilRef.current = settings;
  const reciboRef = useRef(recibo);
  reciboRef.current = recibo;
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [editando, setEditando] = useState(false);
  const [compartiendo, setCompartiendo] = useState(false);
  const [confirmandoCompartir, setConfirmandoCompartir] = useState(false);
  const [mensajeCompartir, setMensajeCompartir] = useState<string | null>(null);
  const [clienteNombre, setClienteNombre] = useState("");
  const [notas, setNotas] = useState("");
  const [metodoPago, setMetodoPago] = useState("efectivo");
  // Descarta resultados viejos si el tema cambia mientras se genera.
  const solicitudRef = useRef(0);
  /** Evita que un re-render de `useSettings` genere la misma imagen dos veces. */
  const generacionRef = useRef<string | null>(null);

  const temaActual =
    TEMAS_COLOR.find((tema) => tema.id === colorTheme) ?? TEMAS_COLOR[0];
  const totalResumen = Math.max(
    0,
    Number(recibo?.totalVenta ?? recibo?.montoPagado ?? 0) || 0,
  );
  const nombreDestinatario =
    clienteNombre.trim() || recibo?.clienteNombre?.trim() || "Cliente";
  const telefonoDestinatario = String(recibo?.clienteTelefono ?? "").trim();

  // Sincroniza el formulario con el comprobante entrante.
  useEffect(() => {
    if (!recibo) return;
    setClienteNombre(recibo.clienteNombre ?? "");
    setNotas(recibo.notas ?? "");
    setMetodoPago(recibo.metodoPago ?? "efectivo");
    setEditando(false);
    setCompartiendo(false);
    setConfirmandoCompartir(false);
    setMensajeCompartir(null);
  }, [recibo]);

  // URL del blob controlada para no filtrar memoria.
  const previewUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const datosFinales = useCallback((): ReciboConTipo | null => {
    if (!recibo) return null;
    return {
      ...recibo,
      clienteNombre: clienteNombre.trim() || recibo.clienteNombre || "Cliente",
      notas: notas.trim() || undefined,
      metodoPago: metodoPago || recibo.metodoPago,
    };
  }, [recibo, clienteNombre, notas, metodoPago]);

  /** Suma la identidad del NEGOCIO (Fase 5) y completa lo que falte. */
  const conPerfil = useCallback((datos: ReciboConTipo): ReciboConTipo => {
    const perfil = perfilRef.current;
    // El negocio manda: el logo/nombre/teléfono NO salen del perfil de la
    // empleada o revendedora, sino de `negocios.logo_url` y compañía.
    return {
      ...datos,
      nombreNegocio:
        negocio.nombre ||
        datos.nombreNegocio ||
        perfil.negocioNombre ||
        "GADU Control",
      negocioTelefono: negocio.telefono || datos.negocioTelefono || perfil.negocioTelefono,
      negocioEmail: datos.negocioEmail || perfil.perfilEmail,
      negocioDireccion: datos.negocioDireccion || perfil.perfilDireccion,
      negocioFoto: negocio.logoUrl || datos.negocioFoto || null,
      vendedorNombre: datos.vendedorNombre || perfil.perfilNombre,
    };
  }, [negocio.nombre, negocio.telefono, negocio.logoUrl]);

  const generarCon = useCallback(
    async (datos: ReciboConTipo) => {
      const solicitud = ++solicitudRef.current;
      marcarModal("recibo:modal:inicio");
      setGenerando(true);
      setError(null);
      try {
        const resultado = await conTimeout(
          generarImagenRecibo(conPerfil(datos)),
          RECIBO_TIMEOUT_MS,
          RECIBO_TIMEOUT_MENSAJE,
        );
        // Si mientras tanto se pidió otro tema, ignoramos este resultado.
        if (solicitud !== solicitudRef.current) return;
        setBlob(resultado);
        marcarModal("recibo:blob:listo");
        medirModal("recibo:total", "recibo:modal:inicio", "recibo:blob:listo");
        onReciboGenerado?.(resultado);
      } catch (e: unknown) {
        if (solicitud !== solicitudRef.current) return;
        console.error("[recibo] generación falló", e);
        setError(e instanceof Error ? e.message : "No pudimos generar el comprobante.");
      } finally {
        if (solicitud === solicitudRef.current) setGenerando(false);
      }
    },
    [onReciboGenerado, conPerfil],
  );

  const generar = useCallback(async () => {
    const datos = datosFinales();
    if (datos) await generarCon(datos);
  }, [datosFinales, generarCon]);

  // Si el negocio ya tiene identidad, se puede generar el comprobante sin
  // esperar `settings`. Cuando `settings` no está, el perfil cae a los fallbacks
  // locales; el watchdog evita que una generación colgada deje el modal eterno.
  useEffect(() => {
    if (open) precargarHtml2Canvas();
  }, [open]);

  // Genera al abrir y cada vez que cambia el tema global (color o día/noche).
  useEffect(() => {
    const actual = reciboRef.current;
    if (!open || !actual || !datosListos) return;

    // Un re-render de `useSettings` o de `useAcceso` puede disparar este efecto
    // más de una vez con el mismo comprobante. Una clave estable evita regenerar
    // la misma imagen (y volver a esperar fuentes/logo/html2canvas).
    const clave = `${actual.comprobanteId}|${colorTheme}|${resolvedTheme}`;
    if (generacionRef.current === clave) return;
    generacionRef.current = clave;

    setBlob(null);
    setError(null);
    void generarCon(actual);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    recibo?.comprobanteId,
    cargandoPerfil,
    datosListos,
    colorTheme,
    resolvedTheme,
    generarCon,
  ]);

  useEffect(() => {
    if (!open) {
      generacionRef.current = null;
      setCompartiendo(false);
      setConfirmandoCompartir(false);
      setMensajeCompartir(null);
    }
  }, [open]);

  const aplicarCambios = async () => {
    setEditando(false);
    setBlob(null);
    await generar();
  };

  const pedirConfirmacionCompartir = () => {
    if (!blob || generando || esperandoDatos || compartiendo) return;
    setMensajeCompartir(null);
    setConfirmandoCompartir(true);
  };

  const confirmarCompartir = async () => {
    const datos = datosFinales();
    if (!datos || !blob) return;
    setConfirmandoCompartir(false);
    setCompartiendo(true);
    setMensajeCompartir(null);
    try {
      const resultado = await compartirReciboWhatsApp(datos, blob);
      if (resultado === "compartido") {
        toast({ title: "Compartido", description: "El comprobante se compartió.", tone: "success" });
      } else if (resultado === "whatsapp") {
        toast({
          title: "Abriendo WhatsApp",
          description: "La imagen no se adjunta automáticamente en este navegador.",
          tone: "info",
        });
      } else if (resultado === "cancelado") {
        setMensajeCompartir(
          "Se canceló el envío. Revisá el destinatario y reintentá cuando quieras.",
        );
      } else {
        setMensajeCompartir(
          "No pudimos compartir el comprobante. Reintentá o descargalo.",
        );
      }
    } catch {
      setMensajeCompartir(
        "No pudimos compartir el comprobante. Reintentá o descargalo.",
      );
    } finally {
      setCompartiendo(false);
    }
  };

  const descargar = async () => {
    const datos = datosFinales();
    if (!datos) return;
    try {
      const archivo =
        blob ??
        (await conTimeout(
          generarImagenRecibo(conPerfil(datos)),
          RECIBO_TIMEOUT_MS,
          RECIBO_TIMEOUT_MENSAJE,
        ));
      if (!blob) setBlob(archivo);
      await descargarRecibo(archivo, datos.comprobanteId);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No pudimos descargar el comprobante.");
    }
  };

  if (!open || !recibo) return null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Comprobante"
      description="Revisá, editá y enviá el comprobante."
      size="md"
    >
      <div className="space-y-4">
        {/* Selector de diseño */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2">
            <p className="text-sm text-ink-2">
              <span className="font-semibold text-ink">
                Diseño: {temaActual.label}.
              </span>{" "}
              El comprobante usa el tema activo de la app, en día y en noche.
            </p>
            <Link
              href="/perfil#apariencia"
              className="focus-ring text-sm font-semibold text-accent underline-offset-4 hover:underline"
            >
              Cambiar tema
            </Link>
          </div>

          <details className="rounded-lg border border-line bg-surface-2/60 px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold text-accent">
              Elegir tema y modo
            </summary>
            <div className="mt-3 space-y-3">
              <Segmented
                value={theme}
                onChange={(valor) => setTheme(valor as TemaPreferencia)}
                options={[
                  { value: "light", label: "Día" },
                  { value: "dark", label: "Noche" },
                  { value: "system", label: "Sistema" },
                ]}
                ariaLabel="Modo día o noche"
              />
              <ThemeColorPicker />
            </div>
          </details>
        </div>

        {/* Datos inmediatos: se ven aunque el PNG todavía se esté generando. */}
        <div className="rounded-lg border border-line bg-surface-2/60 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="min-w-0 break-words font-semibold text-ink">
              {clienteNombre.trim() || recibo.clienteNombre || "Cliente"}
            </p>
            <p className="font-display text-h2 tabular text-ink">
              {formatMoney(totalResumen)}
            </p>
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-ink-3">
            {recibo.comprobanteId}
          </p>
          {recibo.producto ? (
            <p className="mt-1 line-clamp-2 text-xs text-ink-2">
              {recibo.producto}
            </p>
          ) : null}
        </div>

        {/* Vista previa */}
        <div className="rounded-lg border border-line bg-surface-2/60 p-2 sm:p-3">
          {esperandoDatos ? (
            <div
              className="flex min-h-[240px] w-full items-center justify-center gap-2 text-sm text-ink-3"
              role="status"
            >
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
              Cargando datos del negocio…
            </div>
          ) : generando ? (
            <div
              className="flex min-h-[240px] w-full items-center justify-center gap-2 text-sm text-ink-3"
              role="status"
            >
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
              Generando comprobante…
            </div>
          ) : error ? (
            <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 px-3 text-center">
              <p className="text-sm text-danger" role="alert">
                {error}
              </p>
              <Button variant="outline" size="sm" onClick={generar} loading={generando}>
                Reintentar
              </Button>
            </div>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt="Vista previa del comprobante"
              className="mx-auto block max-h-[52vh] w-auto max-w-full object-contain"
            />
          ) : (
            <div className="flex min-h-[200px] items-center justify-center text-sm text-ink-3">
              Preparando vista previa…
            </div>
          )}
        </div>

        {/* Edición opcional */}
        {editando ? (
          <div className="space-y-3 rounded-lg border border-line p-3">
            <Field label="Nombre del cliente" htmlFor="recibo-cliente">
              <Input
                id="recibo-cliente"
                value={clienteNombre}
                onChange={(e) => setClienteNombre(e.target.value)}
                placeholder="Nombre del cliente"
              />
            </Field>

            <div>
              <label className="mb-1 block text-sm font-medium text-ink" htmlFor="recibo-notas">
                Notas (opcional)
              </label>
              <textarea
                id="recibo-notas"
                rows={2}
                className="focus-ring w-full resize-none rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Observaciones…"
              />
            </div>

            {recibo.tipo === "pago" ? (
              <div>
                <label className="mb-1 block text-sm font-medium text-ink" htmlFor="recibo-metodo">
                  Método de pago
                </label>
                <select
                  id="recibo-metodo"
                  className="focus-ring w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
                  value={metodoPago}
                  onChange={(e) => setMetodoPago(e.target.value)}
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="transferencia">Transferencia</option>
                </select>
              </div>
            ) : null}

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="primary" onClick={aplicarCambios} loading={generando} className="sm:flex-1">
                Aplicar y generar
              </Button>
              <Button variant="ghost" onClick={() => setEditando(false)} className="sm:w-auto">
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setEditando(true)}
            iconLeft={<PencilLine className="h-4 w-4" aria-hidden="true" />}
            className="w-full sm:w-auto"
          >
            Editar datos
          </Button>
        )}

        {/* Acciones principales */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            variant="primary"
            fullWidth
            onClick={pedirConfirmacionCompartir}
            disabled={
              !blob ||
              generando ||
              esperandoDatos ||
              compartiendo ||
              confirmandoCompartir
            }
            iconLeft={<MessageCircle className="h-4 w-4" aria-hidden="true" />}
            className="min-h-12"
          >
            Enviar por WhatsApp
          </Button>
          <Button
            variant="outline"
            fullWidth
            onClick={descargar}
            disabled={generando || esperandoDatos}
            iconLeft={<Download className="h-4 w-4" aria-hidden="true" />}
            className="min-h-12"
          >
            Descargar
          </Button>
        </div>

        {compartiendo ? (
          <p role="status" aria-live="polite" className="text-sm text-ink-2">
            Compartiendo comprobante…
          </p>
        ) : null}

        {confirmandoCompartir ? (
          <div
            className="space-y-3 rounded-lg border border-accent/40 bg-accent-soft/40 p-3"
            role="region"
            aria-label="Confirmar destinatario del comprobante"
          >
            <div>
              <p className="text-sm font-semibold text-ink">
                Confirmá el destinatario
              </p>
              <p className="mt-1 text-sm text-ink-2">
                {nombreDestinatario}
                {" · "}
                {telefonoDestinatario
                  ? formatPhone(telefonoDestinatario)
                  : "sin teléfono registrado"}
              </p>
              <p className="mt-1 text-xs text-ink-3">
                {telefonoDestinatario
                  ? "Se abrirá WhatsApp en el chat de este número."
                  : "Sin teléfono: WhatsApp se abrirá sin un chat elegido para que elijas el destinatario."}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                variant="primary"
                size="sm"
                onClick={() => void confirmarCompartir()}
                loading={compartiendo}
                disabled={compartiendo}
                className="sm:flex-1"
              >
                Confirmar y enviar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmandoCompartir(false)}
                disabled={compartiendo}
                className="sm:w-auto"
              >
                Cancelar
              </Button>
            </div>
          </div>
        ) : null}

        {mensajeCompartir ? (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-danger/30 bg-danger-soft/20 p-3"
          >
            <p className="text-sm text-ink">{mensajeCompartir}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={pedirConfirmacionCompartir}
              disabled={!blob || generando || esperandoDatos || compartiendo}
              iconLeft={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Reintentar envío
            </Button>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}

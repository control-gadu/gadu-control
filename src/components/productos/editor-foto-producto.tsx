"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { AlertTriangle, Check, Crosshair, LoaderCircle, Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import {
  AJUSTE_RECORTE_INICIAL,
  ZOOM_INICIAL,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_PASO,
  dimensionesSalidaRecorte,
  desplazarRecorte,
  limitarAjusteRecorte,
  rectanguloRecorte,
  type AjusteRecorte,
  type DimensionesImagen,
} from "@/lib/recorteImagen";

export interface EditorFotoProductoProps {
  open: boolean;
  /** Blob/File de la foto a editar. El llamador lo carga (archivo nuevo o descargado de Storage). */
  origen: Blob | null;
  titulo?: string;
  onClose: () => void;
  /** Recibe el recorte 4:5 ya renderizado. El llamador sube y decide cuándo cerrar. */
  onConfirm: (recorte: Blob) => Promise<void> | void;
}

const ANCHO_VISTA = 720;
const ALTO_VISTA = 900;
const CALIDAD_SALIDA = 0.82;
const TIPO_WEBP = "image/webp";
const TIPO_JPEG = "image/jpeg";
const MENSAJE_FOTO_ILEGIBLE =
  "No pudimos abrir esta foto. Probá con una imagen JPG, PNG o WebP.";

type EstadoFoto = "inactivo" | "cargando" | "listo" | "error";
type FuenteRecorte = ImageBitmap | HTMLImageElement;

interface FotoLista {
  fuente: FuenteRecorte;
  ancho: number;
  alto: number;
}

interface Arrastre {
  pointerId: number;
  x: number;
  y: number;
}

/**
 * Dibuja la foto dentro del rectángulo de recorte. El fondo blanco imita lo que
 * verá el catálogo y evita que un PNG transparente salga negro al exportar
 * JPEG.
 *
 * El rectángulo puede tener x/y negativos y ancho/alto mayores que la fuente
 * (cuando zoom < 1). En ese caso se dibuja la intersección de la foto con el
 * rectángulo y el resto queda en blanco (letterbox).
 */
function dibujarRecorte(
  ctx: CanvasRenderingContext2D,
  fuente: FuenteRecorte,
  rect: { x: number; y: number; ancho: number; alto: number },
  anchoDestino: number,
  altoDestino: number,
): void {
  ctx.save();
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, anchoDestino, altoDestino);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const { x, y, ancho, alto } = rect;
  // ImageBitmap tiene .width/.height, HTMLImageElement tiene .naturalWidth/.naturalHeight
  const anchoFuente =
    "width" in fuente ? (fuente as ImageBitmap).width : (fuente as HTMLImageElement).naturalWidth;
  const altoFuente =
    "height" in fuente ? (fuente as ImageBitmap).height : (fuente as HTMLImageElement).naturalHeight;

  // Intersección entre el rectángulo y los límites de la fuente
  const interX = Math.max(0, x);
  const interY = Math.max(0, y);
  const interAncho = Math.min(anchoFuente, x + ancho) - interX;
  const interAlto = Math.min(altoFuente, y + alto) - interY;

  if (interAncho > 0 && interAlto > 0) {
    // Dónde empieza el recorte en el canvas de destino (0,0 es esquina sup-izq)
    const destinoX = interX - x;
    const destinoY = interY - y;
    // Escalamos la parte visible al tamaño del canvas
    const escalaX = anchoDestino / ancho;
    const escalaY = altoDestino / alto;
    ctx.drawImage(
      fuente,
      interX,
      interY,
      interAncho,
      interAlto,
      destinoX * escalaX,
      destinoY * escalaY,
      interAncho * escalaX,
      interAlto * escalaY,
    );
  }
  ctx.restore();
}

/** Devuelve null si el navegador no pudo codificar (por ejemplo, canvas vacío). */
function canvasATipo(canvas: HTMLCanvasElement, tipo: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), tipo, CALIDAD_SALIDA);
  });
}

/**
 * Exporta el recorte como WebP. Si el navegador no lo soporta, `toBlob` puede
 * devolver PNG o null; en ese caso se reintenta como JPEG.
 */
async function exportarRecorte(canvas: HTMLCanvasElement): Promise<Blob> {
  const webp = await canvasATipo(canvas, TIPO_WEBP);
  if (webp && webp.type === TIPO_WEBP) return webp;

  const jpeg = await canvasATipo(canvas, TIPO_JPEG);
  if (jpeg) return jpeg;
  if (webp) return webp;
  throw new Error("No pudimos generar el recorte. Probá de nuevo.");
}

function mensajeDeError(fallo: unknown): string {
  if (fallo instanceof Error && fallo.message.trim().length > 0) {
    return fallo.message;
  }
  if (typeof fallo === "string" && fallo.trim().length > 0) {
    return fallo.trim();
  }
  return "No pudimos guardar el recorte. Probá de nuevo.";
}

/**
 * Editor destructivo de foto de producto: muestra solo el encuadre 4:5, deja
 * moverlo/arrastrarlo y ajustar el zoom, y entrega un nuevo Blob al confirmar.
 *
 * `onConfirm` es quien sube el archivo: si falla, el error se ve acá y la hoja
 * queda abierta; si resuelve, el editor no se cierra solo, porque el llamador
 * puede querer encadenar la siguiente foto.
 */
export function EditorFotoProducto({
  open,
  origen,
  titulo,
  onClose,
  onConfirm,
}: EditorFotoProductoProps) {
  const [estado, setEstado] = useState<EstadoFoto>(() =>
    open && origen ? "cargando" : "inactivo",
  );
  const [foto, setFoto] = useState<FotoLista | null>(null);
  const [ajuste, setAjuste] = useState<AjusteRecorte>(AJUSTE_RECORTE_INICIAL);
  const [error, setError] = useState("");
  const [procesando, setProcesando] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const arrastreRef = useRef<Arrastre | null>(null);
  const zoomId = useId();

  const listo = estado === "listo" && foto !== null;
  const ocupado = !listo || procesando;

  // Decodifica la foto al abrir o al cambiar de origen. El bitmap y la object
  // URL se liberan siempre en el cleanup (cierre, cambio de origen o desmontaje).
  useEffect(() => {
    arrastreRef.current = null;

    if (!open || !origen) {
      setEstado("inactivo");
      setFoto(null);
      setAjuste(AJUSTE_RECORTE_INICIAL);
      setError("");
      setProcesando(false);
      return;
    }

    let cancelado = false;
    let bitmap: ImageBitmap | null = null;
    let objectUrl: string | null = null;

    setEstado("cargando");
    setFoto(null);
    setAjuste(AJUSTE_RECORTE_INICIAL);
    setError("");
    setProcesando(false);

    const cargar = async () => {
      try {
        let fuente: FuenteRecorte | null = null;
        let ancho = 0;
        let alto = 0;
        const blob = origen;

        if (typeof createImageBitmap === "function") {
          try {
            bitmap = await createImageBitmap(blob, {
              imageOrientation: "from-image",
            });
            fuente = bitmap;
            ancho = bitmap.width;
            alto = bitmap.height;
          } catch {
            // Algunos navegadores no decodifican cierto formato con
            // createImageBitmap; se intenta con <img> más abajo.
            bitmap = null;
          }
        }

        if (!fuente) {
          const url = URL.createObjectURL(blob);
          objectUrl = url;
          const imagen = await new Promise<HTMLImageElement>(
            (resolve, reject) => {
              const elemento = new Image();
              elemento.onload = () => resolve(elemento);
              elemento.onerror = () =>
                reject(new Error("No pudimos leer la foto."));
              elemento.src = url;
            },
          );
          URL.revokeObjectURL(url);
          objectUrl = null;
          fuente = imagen;
          ancho = imagen.naturalWidth;
          alto = imagen.naturalHeight;
        }

        if (cancelado) {
          if (bitmap) {
            bitmap.close();
            bitmap = null;
          }
          if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
            objectUrl = null;
          }
          return;
        }

        if (!(ancho > 0) || !(alto > 0)) {
          throw new Error("La foto no tiene un tamaño válido.");
        }

        setFoto({ fuente, ancho, alto });
        setEstado("listo");
      } catch {
        if (bitmap) {
          bitmap.close();
          bitmap = null;
        }
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = null;
        }
        if (cancelado) return;
        setFoto(null);
        setEstado("error");
        setError(MENSAJE_FOTO_ILEGIBLE);
      }
    };

    void cargar();

    return () => {
      cancelado = true;
      arrastreRef.current = null;
      if (bitmap) {
        bitmap.close();
        bitmap = null;
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    };
  }, [open, origen]);

  // La vista previa es exactamente el recorte: el canvas de 720×900 solo pinta
  // el rectángulo elegido sobre fondo blanco.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !foto || estado !== "listo") return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = rectanguloRecorte(
      { ancho: foto.ancho, alto: foto.alto },
      ajuste,
    );
    dibujarRecorte(ctx, foto.fuente, rect, canvas.width, canvas.height);
  }, [foto, ajuste, estado]);

  const cerrar = useCallback(() => {
    // Mientras se sube el recorte no se puede descartar la hoja (ni con la X,
    // ni con Escape, ni tocando el fondo).
    if (procesando) return;
    onClose();
  }, [onClose, procesando]);

  const iniciarArrastre = (evento: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!listo || procesando) return;
    // Con mouse solo cuenta el botón principal.
    if (evento.pointerType === "mouse" && evento.button !== 0) return;

    evento.preventDefault();
    evento.currentTarget.setPointerCapture(evento.pointerId);
    arrastreRef.current = {
      pointerId: evento.pointerId,
      x: evento.clientX,
      y: evento.clientY,
    };
  };

  const moverArrastre = (evento: ReactPointerEvent<HTMLCanvasElement>) => {
    const arrastre = arrastreRef.current;
    if (!arrastre || arrastre.pointerId !== evento.pointerId) return;
    if (!foto || !listo || procesando) return;

    evento.preventDefault();
    const dx = evento.clientX - arrastre.x;
    const dy = evento.clientY - arrastre.y;
    arrastre.x = evento.clientX;
    arrastre.y = evento.clientY;

    // El canvas se ve con CSS al 100% del ancho: el arrastre llega en píxeles
    // CSS del marco, no en los píxeles internos del canvas.
    const marco = evento.currentTarget.getBoundingClientRect();
    if (!(marco.width > 0) || !(marco.height > 0)) return;

    const dimensiones: DimensionesImagen = {
      ancho: foto.ancho,
      alto: foto.alto,
    };
    setAjuste((actual) =>
      desplazarRecorte(
        actual,
        dx,
        dy,
        dimensiones,
        marco.width,
        marco.height,
      ),
    );
  };

  const soltarArrastre = (evento: ReactPointerEvent<HTMLCanvasElement>) => {
    if (evento.currentTarget.hasPointerCapture(evento.pointerId)) {
      evento.currentTarget.releasePointerCapture(evento.pointerId);
    }
    arrastreRef.current = null;
  };

  const cambiarZoom = (valor: number) => {
    setAjuste((actual) => limitarAjusteRecorte({ ...actual, zoom: valor }));
  };

  const centrar = () => {
    setAjuste((actual) =>
      limitarAjusteRecorte({ zoom: actual.zoom, x: 0, y: 0 }),
    );
  };

  const confirmar = async () => {
    if (!foto || !listo || procesando) return;

    setProcesando(true);
    setError("");
    try {
      const rect = rectanguloRecorte(
        { ancho: foto.ancho, alto: foto.alto },
        ajuste,
      );
      const salida = dimensionesSalidaRecorte(rect);
      if (!(salida.ancho > 0) || !(salida.alto > 0)) {
        throw new Error("No pudimos preparar el recorte.");
      }

      const canvas = document.createElement("canvas");
      canvas.width = salida.ancho;
      canvas.height = salida.alto;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("No pudimos preparar el recorte.");
      dibujarRecorte(ctx, foto.fuente, rect, salida.ancho, salida.alto);

      const recorte = await exportarRecorte(canvas);
      await onConfirm(recorte);
      // No cerramos acá: el llamador sube el archivo y decide si cierra o si
      // pasa a la siguiente foto.
    } catch (fallo) {
      setError(mensajeDeError(fallo));
    } finally {
      setProcesando(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={cerrar}
      title={titulo ?? "Ajustar foto del producto"}
      description="Se guarda en 4:5. Arrastrá la foto para encuadrarla y ajustá el zoom. Con zoom menor a 1× se agrega fondo blanco para mantener la proporción."
      size="md"
      footer={
        <>
          <Button
            type="button"
            variant="ghost"
            onClick={cerrar}
            disabled={procesando}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => void confirmar()}
            loading={procesando}
            disabled={!listo}
            iconLeft={<Check aria-hidden="true" className="h-4 w-4" />}
          >
            Guardar recorte
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="relative w-full overflow-hidden rounded-lg border border-line bg-surface-2">
          <canvas
            ref={canvasRef}
            width={ANCHO_VISTA}
            height={ALTO_VISTA}
            role="img"
            aria-label="Vista previa del recorte 4:5. Arrastrá para mover la foto."
            onPointerDown={iniciarArrastre}
            onPointerMove={moverArrastre}
            onPointerUp={soltarArrastre}
            onPointerCancel={soltarArrastre}
            onLostPointerCapture={() => {
              arrastreRef.current = null;
            }}
            onContextMenu={(evento) => evento.preventDefault()}
            style={{ touchAction: "none" }}
            className={`block h-auto w-full touch-none select-none bg-surface-2 ${
              listo && !procesando
                ? "cursor-grab active:cursor-grabbing"
                : "cursor-default"
            }`}
          />

          {estado === "cargando" ? (
            <div className="absolute inset-0 grid place-items-center bg-surface-2/95 p-6 text-center">
              <div role="status" aria-live="polite" className="space-y-2">
                <LoaderCircle
                  aria-hidden="true"
                  className="mx-auto h-6 w-6 animate-spin text-ink-3"
                />
                <p className="text-sm font-medium text-ink-2">
                  Preparando foto…
                </p>
              </div>
            </div>
          ) : null}

          {estado === "error" ? (
            <div className="absolute inset-0 grid place-items-center bg-surface-2/95 p-6 text-center">
              <div className="space-y-2">
                <AlertTriangle
                  aria-hidden="true"
                  className="mx-auto h-6 w-6 text-danger"
                />
                <p className="text-sm font-semibold text-ink">
                  No pudimos abrir la foto
                </p>
                <p role="alert" className="text-sm font-medium text-danger">
                  {error}
                </p>
              </div>
            </div>
          ) : null}

          {estado === "inactivo" && open && !origen ? (
            <div className="absolute inset-0 grid place-items-center bg-surface-2/95 p-6 text-center">
              <p className="text-sm text-ink-3">
                No hay ninguna foto para editar.
              </p>
            </div>
          ) : null}
        </div>

        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={zoomId}
                className="text-sm font-medium text-ink-2"
              >
                Zoom
              </label>
              <span
                aria-hidden="true"
                className="text-xs tabular-nums text-ink-3"
              >
                {`${ajuste.zoom.toFixed(2)}×`}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => cambiarZoom(Math.max(ZOOM_MIN, ajuste.zoom - ZOOM_PASO))}
                disabled={ocupado || ajuste.zoom <= ZOOM_MIN}
                aria-label="Disminuir zoom"
                iconLeft={<Minus aria-hidden="true" className="h-5 w-5" />}
                className="min-h-[44px] min-w-[44px] flex-shrink-0"
              />
              <input
                id={zoomId}
                type="range"
                min={ZOOM_MIN}
                max={ZOOM_MAX}
                step={ZOOM_PASO}
                value={ajuste.zoom}
                onChange={(evento) => cambiarZoom(Number(evento.target.value))}
                disabled={ocupado}
                aria-label="Zoom"
                aria-valuetext={`${ajuste.zoom.toFixed(2)}×`}
                className="mt-2 flex-1 w-full accent-accent disabled:opacity-50"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => cambiarZoom(Math.min(ZOOM_MAX, ajuste.zoom + ZOOM_PASO))}
                disabled={ocupado || ajuste.zoom >= ZOOM_MAX}
                aria-label="Aumentar zoom"
                iconRight={<Plus aria-hidden="true" className="h-5 w-5" />}
                className="min-h-[44px] min-w-[44px] flex-shrink-0"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => { centrar(); setAjuste((actual) => limitarAjusteRecorte({ zoom: ZOOM_INICIAL, x: 0, y: 0 })); }}
              disabled={ocupado}
              iconLeft={<Crosshair aria-hidden="true" className="h-4 w-4" />}
            >
              Centrar
            </Button>
            <p className="text-xs text-ink-3">
              Arrastrá la foto dentro del marco para mover el encuadre.
            </p>
          </div>

        {error && listo ? (
          <p
            role="alert"
            className="sticky bottom-0 z-10 rounded-md border border-danger/40 bg-danger-soft/70 px-3 py-2 text-sm font-medium text-danger"
          >
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}

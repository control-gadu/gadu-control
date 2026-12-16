"use client";

import { comprimirFoto } from "@/lib/imagen";
import { MAX_IMAGEN_BYTES, validarArchivoImagen } from "@/lib/imagenes";
import {
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";

const BUCKET = "productos";
const MAX_BYTES = MAX_IMAGEN_BYTES;

export interface ResultadoSubidaImagen {
  ok: boolean;
  url?: string;
  /** `true` si se guardó como data URL porque no hay Supabase configurado. */
  local?: boolean;
  error?: string;
}

export interface OpcionesSubidaImagen {
  /** Ancho máximo de compresión (default 1080). */
  maxAncho?: number;
  /** Calidad WebP/JPEG (default 0.76). */
  calidad?: number;
  /** Prefijo del archivo, por ejemplo `landing`. */
  prefijo?: string;
  /**
   * Formato de salida. `auto` usa WebP cuando el navegador lo soporta.
   * Para OG/WhatsApp conviene forzar `jpeg`.
   */
  formato?: "auto" | "jpeg" | "webp";
}

function dataUrlABlob(dataUrl: string): Blob {
  const [cabecera, base64] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(cabecera ?? "")?.[1] ?? "image/jpeg";
  const binario = atob(base64 ?? "");
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) {
    bytes[i] = binario.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function blobADataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => {
      if (typeof lector.result === "string") resolve(lector.result);
      else reject(new Error("No pudimos preparar la foto."));
    };
    lector.onerror = () => reject(new Error("No pudimos preparar la foto."));
    lector.readAsDataURL(blob);
  });
}

function validarNegocioId(negocioId: string | null | undefined): string | null {
  if (!negocioId) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(negocioId)) {
    return null;
  }
  return negocioId;
}

function rutaDeProducto(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const marcador = "/storage/v1/object/public/productos/";
    if (!parsed.pathname.includes(marcador)) return null;
    const crudo = parsed.pathname.split(marcador)[1] ?? "";
    return crudo ? decodeURIComponent(crudo) : null;
  } catch {
    return null;
  }
}

/**
 * Sube la foto de un producto al bucket público `productos`.
 *
 * Convención de path: `<negocio_id>/<timestamp>-<aleatorio>.webp` (o `.jpg`
 * si el navegador no soporta WebP). Las políticas de Storage validan esa
 * primera carpeta contra la membresía del usuario.
 * La imagen se comprime antes de subir para no mandar 8 MB desde el celular.
 *
 * Si la app corre sin Supabase configurado (modo local), devuelve la data URL
 * comprimida para no bloquear el formulario; en producción siempre sube.
 */
export async function subirImagenProducto(
  archivo: File,
  negocioId: string | null | undefined,
  opciones: OpcionesSubidaImagen = {},
): Promise<ResultadoSubidaImagen> {
  const validacion = await validarArchivoImagen(archivo);
  if (!validacion.ok) {
    return {
      ok: false,
      error: validacion.error ?? "Elegí una imagen JPG, PNG o WebP válida.",
    };
  }

  if (archivo.size > MAX_BYTES) {
    return { ok: false, error: "La foto es muy grande: usá una imagen de hasta 5 MB." };
  }

  let dataUrl: string;
  try {
    // 1080 px de ancho, WebP 0.76 con fallback a JPEG. El navegador respeta
    // la orientación EXIF en `comprimirFoto`.
    dataUrl = await comprimirFoto(
      archivo,
      opciones.maxAncho ?? 1080,
      opciones.calidad ?? 0.76,
      opciones.formato ?? "auto",
    );
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "No pudimos procesar la foto.",
    };
  }

  if (!isSupabaseConfigured()) {
    return { ok: true, url: dataUrl, local: true };
  }

  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, error: "Supabase no está configurado." };
  }
  if (!negocioId) {
    return { ok: false, error: "No encontramos el negocio para guardar la foto." };
  }
  if (!validarNegocioId(negocioId)) {
    return { ok: false, error: "El identificador del negocio no es válido." };
  }

  const prefijo = String(opciones.prefijo ?? "")
    .trim()
    .replace(/[^a-z0-9-]/gi, "")
    .slice(0, 24);
  const path = `${negocioId}/${prefijo ? `${prefijo}-` : ""}${Date.now()}-${crypto.randomUUID()}.${
    dataUrl.startsWith("data:image/webp") ? "webp" : "jpg"
  }`;
  const blob = dataUrlABlob(dataUrl);

  const { error } = await cliente.storage.from(BUCKET).upload(path, blob, {
    contentType: blob.type || "image/jpeg",
    upsert: false,
    cacheControl: "31536000",
  });

  if (error) {
    return {
      ok: false,
      error:
        "No pudimos subir la foto al almacenamiento. Revisá el bucket `productos` y las políticas de Storage.",
    };
  }

  const { data } = cliente.storage.from(BUCKET).getPublicUrl(path);
  if (!data?.publicUrl) {
    return { ok: false, error: "La foto subió pero no pudimos obtener su URL." };
  }

  return { ok: true, url: data.publicUrl };
}

export { BUCKET as BUCKET_PRODUCTOS };

/**
 * Sube una foto ya recortada/procesada sin volver a comprimirla.
 *
 * El editor de fotos entrega un WebP/JPEG 4:5; volver a pasarlo por
 * `comprimirFoto` perdería calidad y otro ciclo de recorte. Mantiene la misma
 * validación real de tipo/tamaño, el modo local y la convención de path.
 */
export async function subirImagenProductoProcesada(
  blob: Blob,
  negocioId: string | null | undefined,
  opciones: Pick<OpcionesSubidaImagen, "prefijo"> = {},
): Promise<ResultadoSubidaImagen> {
  const validacion = await validarArchivoImagen(blob);
  if (!validacion.ok || !validacion.tipo) {
    return {
      ok: false,
      error: validacion.error ?? "Elegí una imagen JPG, PNG o WebP válida.",
    };
  }
  if (blob.size > MAX_BYTES) {
    return { ok: false, error: "La foto es muy grande: usá una imagen de hasta 5 MB." };
  }

  if (!isSupabaseConfigured()) {
    try {
      return { ok: true, url: await blobADataUrl(blob), local: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "No pudimos preparar la foto.",
      };
    }
  }

  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, error: "Supabase no está configurado." };
  }
  if (!negocioId) {
    return { ok: false, error: "No encontramos el negocio para guardar la foto." };
  }
  if (!validarNegocioId(negocioId)) {
    return { ok: false, error: "El identificador del negocio no es válido." };
  }

  const prefijo = String(opciones.prefijo ?? "")
    .trim()
    .replace(/[^a-z0-9-]/gi, "")
    .slice(0, 24);
  const extension =
    validacion.tipo === "image/webp"
      ? "webp"
      : validacion.tipo === "image/png"
        ? "png"
        : "jpg";
  const path = `${negocioId}/${prefijo ? `${prefijo}-` : ""}${Date.now()}-${crypto.randomUUID()}.${extension}`;

  const { error } = await cliente.storage.from(BUCKET).upload(path, blob, {
    contentType: validacion.tipo,
    upsert: false,
    cacheControl: "31536000",
  });

  if (error) {
    return {
      ok: false,
      error:
        "No pudimos subir la foto al almacenamiento. Revisá el bucket `productos` y las políticas de Storage.",
    };
  }

  const { data } = cliente.storage.from(BUCKET).getPublicUrl(path);
  if (!data?.publicUrl) {
    return { ok: false, error: "La foto subió pero no pudimos obtener su URL." };
  }
  return { ok: true, url: data.publicUrl };
}

/**
 * Descarga una foto del bucket `productos` para editarla en canvas.
 *
 * Se usa la sesión del panel en lugar de un fetch cross-origin, así el canvas
 * no queda contaminado (tainted) y funciona también con las fotos ya
 * guardadas. Si la URL no es del bucket o Supabase no está configurado, el
 * llamador puede intentar el fetch público como respaldo.
 */
export async function descargarImagenProducto(
  url: string | null | undefined,
): Promise<Blob | null> {
  if (!url || !isSupabaseConfigured()) return null;
  const path = rutaDeProducto(url);
  if (!path) return null;
  const cliente = getSupabaseClient();
  if (!cliente) return null;
  try {
    const { data, error } = await cliente.storage.from(BUCKET).download(path);
    if (error || !data) return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Borra una foto anterior SOLO si pertenece al negocio actual.
 *
 * Las URLs importadas de otro negocio se dejan intactas: nunca se borra el
 * archivo original de otra tienda. Si la URL es data: o no es del bucket
 * `productos`, no se hace nada.
 */
export async function eliminarImagenProductoAnterior(
  url: string | null | undefined,
  negocioId: string | null | undefined,
): Promise<void> {
  if (!url || !negocioId || !isSupabaseConfigured()) return;

  const path = rutaDeProducto(url);
  if (!path || !path.startsWith(`${negocioId}/`)) return;

  const cliente = getSupabaseClient();
  if (!cliente) return;
  await cliente.storage.from(BUCKET).remove([path]).catch(() => undefined);
}

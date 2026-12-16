"use client";

import { descargarImagenProducto } from "@/lib/storageProductos";

/**
 * Obtiene un Blob editable de una foto ya guardada.
 *
 * Para el bucket propio se usa la descarga autenticada de Storage (evita
 * canvas contaminado y funciona con CORS); para data URLs, rutas internas o
 * fotos externas se intenta un fetch normal. Si el servidor externo no permite
 * CORS, la UI muestra un error legible en vez de romper la edición.
 */
export async function cargarBlobFoto(url: string): Promise<Blob> {
  const desdeStorage = await descargarImagenProducto(url);
  if (desdeStorage) return desdeStorage;

  let respuesta: Response;
  try {
    respuesta = await fetch(url, { mode: "cors", credentials: "omit" });
  } catch {
    throw new Error(
      "No pudimos leer esta foto para editarla. Si es una imagen externa, descargala y volvé a subirla.",
    );
  }
  if (!respuesta.ok) {
    throw new Error("No pudimos descargar la foto para editarla.");
  }
  const blob = await respuesta.blob();
  if (!blob.type.startsWith("image/")) {
    throw new Error("La foto no tiene un formato editable.");
  }
  return blob;
}

"use client";

import {
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import {
  normalizarSugerenciasEtiquetas,
} from "@/lib/etiquetasComerciales";

export interface ResultadoEtiquetasCompartidas {
  ok: boolean;
  etiquetas: string[];
  error?: string;
}

function nombreDeFila(valor: unknown): string | null {
  if (typeof valor === "string") return valor;
  if (!valor || typeof valor !== "object") return null;
  const fila = valor as Record<string, unknown>;
  for (const clave of ["nombre", "etiquetas_comerciales_listar", "etiqueta"]) {
    const posible = fila[clave];
    if (typeof posible === "string") return posible;
  }
  return null;
}

/**
 * Lee las etiquetas comerciales compartidas desde la RPC global.
 *
 * Si Supabase no está configurado o la migración todavía no está aplicada, se
 * devuelve una lista vacía: el editor sigue ofreciendo las etiquetas locales
 * como respaldo y no se bloquea el guardado del producto.
 */
export async function listarEtiquetasComerciales(): Promise<ResultadoEtiquetasCompartidas> {
  if (!isSupabaseConfigured()) {
    return { ok: false, etiquetas: [], error: "sin_config" };
  }

  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, etiquetas: [], error: "sin_config" };
  }

  try {
    const { data, error } = await cliente.rpc("etiquetas_comerciales_listar");
    if (error) {
      return { ok: false, etiquetas: [], error: error.message };
    }

    const filas = Array.isArray(data) ? data : data == null ? [] : [data];
    const etiquetas = filas
      .map(nombreDeFila)
      .filter((valor): valor is string => Boolean(valor));
    return {
      ok: true,
      etiquetas: normalizarSugerenciasEtiquetas(etiquetas),
    };
  } catch (fallo) {
    return {
      ok: false,
      etiquetas: [],
      error: fallo instanceof Error ? fallo.message : "No pudimos leer las etiquetas compartidas.",
    };
  }
}

// Imports relativos con extensión `.ts`: el intérprete de respuestas de este
// módulo se testea con node --test (no resuelve el alias `@/`).
import {
  esSlugValido,
  normalizarSlug,
  normalizarEtiquetas,
  normalizarVariantes,
  type CatalogoPublico,
  type NegocioCatalogo,
  type ProductoCatalogo,
  type ProductoCatalogoDetalle,
} from "./catalogo.ts";
import { getSupabasePublico } from "./supabase/publico.ts";
import { normalizarGaleria } from "./galeriaProducto.ts";
import { normalizarModoCatalogo, normalizarTemaCatalogo } from "./temaCatalogo.ts";
import { normalizarMoneda } from "./monedas.ts";
import {
  guardarCatalogoCache,
  leerCatalogoCache,
  leerCatalogoCacheEmergencia,
} from "./catalogoCache.ts";
import { conTimeoutPublico } from "./cacheRpcPublica.ts";

/**
 * Lectura del catálogo público contra las RPC de Supabase.
 *
 * Todo lo que entra desde la base se re-valida acá: la página nunca confía en
 * la forma del JSON.
 *
 * Fase 45: la lectura devuelve un **estado tipado** en vez de `null`. Antes,
 * "el catálogo no existe" y "la RPC falló" (columnas sin aplicar, red caída,
 * Supabase sin configurar) terminaban en el mismo `notFound()` y la dueña veía
 * "Este catálogo no existe" aunque el link fuera correcto. Ahora la página
 * distingue el 404 real de un error de carga.
 */

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Por qué no se pudo leer el catálogo. */
export type MotivoErrorCatalogo =
  | "slug_invalido"
  | "sin_config"
  | "rpc"
  | "red";

export interface DetalleErrorCatalogo {
  estado: "error";
  motivo: MotivoErrorCatalogo;
  /** Código de PostgREST/Postgres (ej. PGRST204), útil para los logs. */
  codigo?: string | null;
  /** Mensaje técnico (sólo servidor: no se muestra al público). */
  detalle?: string | null;
}

export type EstadoCatalogo =
  | { estado: "ok"; datos: CatalogoPublico }
  | { estado: "no_existe" }
  | DetalleErrorCatalogo;

export type EstadoProductoPublico =
  | { estado: "ok"; datos: ProductoCatalogoDetalle }
  | { estado: "no_existe" }
  | DetalleErrorCatalogo;

/** Error mínimo que devuelve `supabase-js` en las RPC. */
export interface ErrorRpc {
  code?: string | null;
  message?: string | null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function numero(valor: unknown): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) {
    return comoObjeto(valor[0]);
  }
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function parseNegocio(valor: unknown): NegocioCatalogo | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;

  const id = texto(fila.id);
  const slug = texto(fila.slug);
  const nombre = texto(fila.nombre_negocio);
  if (!id || !slug || !nombre) return null;

  return {
    id,
    nombre_negocio: nombre,
    slug,
    telefono: texto(fila.telefono),
    logo_url: texto(fila.logo_url),
    tema_catalogo: normalizarTemaCatalogo(fila.tema_catalogo),
    modo_catalogo: normalizarModoCatalogo(fila.modo_catalogo),
    instagram_url: texto(fila.instagram_url),
    envios_texto: texto(fila.envios_texto)?.slice(0, 120) ?? null,
    moneda: normalizarMoneda(fila.moneda),
    aviso_catalogo: texto(fila.landing_aviso_catalogo) ?? null,
    aviso_catalogo_activo:
      fila.landing_aviso_catalogo_activo === true &&
      Boolean(texto(fila.landing_aviso_catalogo)),
  };
}

export function parseProducto(valor: unknown): ProductoCatalogo | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;

  const id = texto(fila.id);
  const nombre = texto(fila.nombre);
  if (!id || !nombre) return null;

  return {
    id,
    slug: texto(fila.slug),
    nombre,
    categoria: texto(fila.categoria),
    descripcion: texto(fila.descripcion),
    codigo: texto(fila.codigo),
    variantes: normalizarVariantes(fila.variantes),
    etiquetas: normalizarEtiquetas(fila.etiquetas),
    precio_oferta:
      fila.precio_oferta === null || fila.precio_oferta === undefined
        ? null
        : numero(fila.precio_oferta),
    // Fase 41: `null` explícito = sólo contado (no se inventa un 0).
    precio_cuotas:
      fila.precio_cuotas === null || fila.precio_cuotas === undefined
        ? null
        : numero(fila.precio_cuotas),
    // Fase 42: cantidad de cuotas del plan. Sólo enteros positivos.
    cantidad_cuotas:
      typeof fila.cantidad_cuotas === "number" &&
      Number.isInteger(fila.cantidad_cuotas) &&
      fila.cantidad_cuotas > 0
        ? fila.cantidad_cuotas
        : null,
    guia_talles: texto(fila.guia_talles),
    precio_venta: numero(fila.precio_venta),
    stock_actual: Math.max(0, Math.trunc(numero(fila.stock_actual))),
    imagen_url: texto(fila.imagen_url),
    imagenes: normalizarGaleria(fila.imagenes, fila.imagen_url),
    // Fase 158: semáforo de fotos (informativo; el filtro verde lo hace la RPC)
    foto_estado: ((): "rojo" | "amarillo" | "verde" | null => {
      const v = texto(fila.foto_estado);
      if (v === "rojo" || v === "amarillo" || v === "verde") return v;
      return null;
    })(),
    foto_actualizada_en: texto(fila.foto_actualizada_en),
  };
}

function parseProductos(valor: unknown): ProductoCatalogo[] {
  if (!Array.isArray(valor)) return [];
  return valor
    .map((fila) => parseProducto(fila))
    .filter((producto): producto is ProductoCatalogo => producto !== null);
}

/** Estado de error a partir del error de la RPC (sin exponer datos). */
function estadoDeError(error: ErrorRpc | null | undefined): DetalleErrorCatalogo {
  return {
    estado: "error",
    motivo: "rpc",
    codigo: error?.code ?? null,
    detalle: texto(error?.message),
  };
}

/**
 * Interpreta la respuesta de `catalogo_publico` (función pura).
 *
 * - error de la RPC → `error` (con código para los logs);
 * - `null` sin error → `no_existe` (el slug no corresponde a ningún negocio);
 * - JSON válido → `ok`.
 */
export function interpretarRespuestaCatalogo(
  respuesta: unknown,
  error?: ErrorRpc | null,
): EstadoCatalogo {
  if (error) return estadoDeError(error);

  const cuerpo = comoObjeto(respuesta);
  if (!cuerpo) {
    if (respuesta === null || respuesta === undefined) {
      return { estado: "no_existe" };
    }
    return {
      estado: "error",
      motivo: "rpc",
      detalle: "Respuesta inesperada de catalogo_publico.",
    };
  }

  const negocio = parseNegocio(cuerpo.negocio);
  if (!negocio) {
    return {
      estado: "error",
      motivo: "rpc",
      detalle: "La RPC no devolvió un negocio válido.",
    };
  }

  return { estado: "ok", datos: { negocio, productos: parseProductos(cuerpo.productos) } };
}

/**
 * Interpreta la respuesta de las RPC de ficha de producto (función pura).
 *
 * `null` sin error significa que el producto no está publicado (agotado, de
 * otro negocio o inexistente): eso es un 404 legítimo.
 */
export function interpretarRespuestaProducto(
  respuesta: unknown,
  error?: ErrorRpc | null,
): EstadoProductoPublico {
  if (error) return estadoDeError(error);

  const cuerpo = comoObjeto(respuesta);
  if (!cuerpo) {
    if (respuesta === null || respuesta === undefined) {
      return { estado: "no_existe" };
    }
    return {
      estado: "error",
      motivo: "rpc",
      detalle: "Respuesta inesperada de catalogo_producto_publico.",
    };
  }

  const negocio = parseNegocio(cuerpo.negocio);
  const producto = parseProducto(cuerpo.producto);
  if (!negocio || !producto) {
    return {
      estado: "error",
      motivo: "rpc",
      detalle: "La RPC no devolvió un negocio/producto válido.",
    };
  }

  return { estado: "ok", datos: { negocio, producto } };
}

/**
 * Catálogo completo de un negocio con el motivo real cuando no se puede leer.
 *
 * Distingue "no existe" de "error técnico"; la página decide qué mostrar.
 */
export async function consultarCatalogoPublico(
  slug: string,
  opciones: { forzar?: boolean } = {},
): Promise<EstadoCatalogo> {
  const normalizado = normalizarSlug(slug);
  if (!esSlugValido(normalizado)) {
    return { estado: "error", motivo: "slug_invalido" };
  }

  if (!opciones.forzar) {
    const cache = leerCatalogoCache(normalizado);
    if (cache) return { estado: "ok", datos: cache };
  }

  const cliente = getSupabasePublico();
  if (!cliente) {
    console.warn("[catálogo] Supabase público no configurado");
    return { estado: "error", motivo: "sin_config" };
  }

  try {
    const { data, error } = await conTimeoutPublico<{
      data: unknown;
      error: ErrorRpc | null;
    }>(
      cliente.rpc("catalogo_publico", {
        p_slug: normalizado,
      }),
    );

    const estado = interpretarRespuestaCatalogo(data, error);
    if (estado.estado === "ok") {
      guardarCatalogoCache(normalizado, estado.datos);
      return estado;
    }

    // Si Supabase falla pero tenemos una copia exitosa de los últimos
    // 10 minutos, la usamos para no dejar al visitante en ErrorCatalogo.
    if (estado.estado === "error") {
      const emergencia = leerCatalogoCacheEmergencia(normalizado);
      if (emergencia) return { estado: "ok", datos: emergencia };

      console.warn(
        "[catálogo] catalogo_publico:",
        estado.motivo,
        estado.codigo ?? "",
        estado.detalle ?? "",
      );
    }
    return estado;
  } catch (fallo) {
    const emergencia = leerCatalogoCacheEmergencia(normalizado);
    if (emergencia) return { estado: "ok", datos: emergencia };

    const detalle = fallo instanceof Error ? fallo.message : null;
    console.warn("[catálogo] no se pudo leer el catálogo:", detalle);
    return { estado: "error", motivo: "red", detalle };
  }
}

/**
 * Catálogo completo de un negocio (negocio + productos visibles).
 * `null` = slug inexistente / RPC no disponible / error.
 *
 * Se mantiene por compatibilidad; la página usa `consultarCatalogoPublico`
 * para poder distinguir el 404 de un error de carga.
 */
export async function obtenerCatalogoPublico(
  slug: string,
): Promise<CatalogoPublico | null> {
  const estado = await consultarCatalogoPublico(slug);
  return estado.estado === "ok" ? estado.datos : null;
}

/**
 * Ficha pública de un producto (con su negocio), con el motivo real cuando no
 * se puede leer.
 */
export async function consultarProductoPublico(
  slug: string,
  productoSlug: string,
): Promise<EstadoProductoPublico> {
  const normalizado = normalizarSlug(slug);
  const segmento = (productoSlug ?? "").trim();
  if (!esSlugValido(normalizado)) {
    return { estado: "error", motivo: "slug_invalido" };
  }
  if (!segmento) {
    return { estado: "no_existe" };
  }

  const cliente = getSupabasePublico();
  if (!cliente) {
    console.warn("[catálogo] Supabase público no configurado");
    return { estado: "error", motivo: "sin_config" };
  }

  try {
    // Compatibilidad: una URL vieja con UUID se resuelve por id y la página
    // redirige a la URL con slug. Las URLs nuevas van por la RPC de slug.
    const porId = UUID.test(segmento);
    const { data, error } = await conTimeoutPublico<{
      data: unknown;
      error: ErrorRpc | null;
    }>(
      porId
        ? cliente.rpc("catalogo_producto_publico", {
            p_slug: normalizado,
            p_producto_id: segmento,
          })
        : cliente.rpc("catalogo_producto_publico_por_slug", {
            p_slug: normalizado,
            p_producto_slug: segmento,
          }),
    );

    const estado = interpretarRespuestaProducto(data, error);
    if (estado.estado === "error") {
      console.warn(
        "[catálogo] catalogo_producto_publico:",
        estado.motivo,
        estado.codigo ?? "",
        estado.detalle ?? "",
      );
    }
    return estado;
  } catch (fallo) {
    const detalle = fallo instanceof Error ? fallo.message : null;
    console.warn("[catálogo] no se pudo leer el producto:", detalle);
    return { estado: "error", motivo: "red", detalle };
  }
}

/**
 * Ficha pública de un producto (con su negocio).
 * `null` = slug/producto inexistente, producto agotado, de otro negocio o error.
 */
export async function obtenerProductoPublico(
  slug: string,
  productoSlug: string,
): Promise<ProductoCatalogoDetalle | null> {
  const estado = await consultarProductoPublico(slug, productoSlug);
  return estado.estado === "ok" ? estado.datos : null;
}

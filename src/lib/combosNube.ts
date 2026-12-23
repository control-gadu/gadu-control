import { getSupabaseClient } from "@/lib/supabase/client";
import { getSupabasePublico } from "@/lib/supabase/publico";
import { guardarCacheRpc, leerCacheRpc, conTimeoutPublico, leerCacheRpcEmergencia } from "@/lib/cacheRpcPublica";
import { fechaHoyBaseDatos } from "@/lib/producto";
import type { ComboCatalogo, ItemComboCatalogo } from "@/lib/combos";

/**
 * Combos del catálogo (Fase 58).
 *
 * - Lectura pública: RPC `catalogo_combos` (anon), sin datos privados.
 * - CRUD del panel: Supabase directo (**sin Dexie ni sync**), sólo admin o
 *   empleado con permiso de productos.
 */

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === "object" && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function numero(valor: unknown): number {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : 0;
}

function esFuncionInexistente(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const mensaje = String(error.message ?? "").toLowerCase();
  return (
    error.code === "PGRST202" ||
    mensaje.includes("could not find the function") ||
    mensaje.includes("does not exist")
  );
}

function parseItem(valor: unknown): ItemComboCatalogo | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const productoId = texto(fila.producto_id);
  const nombre = texto(fila.nombre);
  if (!productoId || !nombre) return null;

  return {
    producto_id: productoId,
    nombre,
    categoria: texto(fila.categoria),
    precio_venta: numero(fila.precio_venta),
    precio_oferta: fila.precio_oferta === null ? null : numero(fila.precio_oferta),
    precio_cuotas: fila.precio_cuotas === null ? null : numero(fila.precio_cuotas),
    cantidad_cuotas:
      fila.cantidad_cuotas === null ? null : numero(fila.cantidad_cuotas),
    imagen_url: texto(fila.imagen_url),
    codigo: texto(fila.codigo),
    slug: texto(fila.slug),
    stock_actual: Math.max(0, Math.trunc(numero(fila.stock_actual))),
    cantidad: Math.min(99, Math.max(1, Math.trunc(numero(fila.cantidad)))),
  };
}

export function parseCombo(valor: unknown): ComboCatalogo | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const id = texto(fila.id);
  const nombre = texto(fila.nombre);
  if (!id || !nombre) return null;

  const items = Array.isArray(fila.items)
    ? fila.items
        .map(parseItem)
        .filter((item): item is ItemComboCatalogo => item !== null)
    : [];

  return {
    id,
    slug: texto(fila.slug),
    nombre,
    descripcion: texto(fila.descripcion),
    imagen_url: texto(fila.imagen_url),
    etiqueta: texto(fila.etiqueta),
    descuento_pct: Math.min(50, Math.max(0, numero(fila.descuento_pct))),
    items,
  };
}

/* -------------------------------------------------------------------------- */
/* Lectura pública                                                            */
/* -------------------------------------------------------------------------- */

export type EstadoCombos =
  | { estado: "ok"; combos: ComboCatalogo[] }
  | { estado: "no_sql" }
  | { estado: "error"; error: string };

/** Combos activos y disponibles del catálogo público. */
export async function consultarCombosPublicos(
  slug: string,
  catalogo?: readonly import("@/lib/catalogo").ProductoCatalogo[],
  negocioId?: string | null,
): Promise<EstadoCombos> {
  const claveCache = `combos:${slug}:${negocioId ?? ""}`;
  const cache = leerCacheRpc<EstadoCombos>(claveCache);
  if (cache) return cache;

  const responder = (estado: EstadoCombos): EstadoCombos => {
    if (estado.estado === "ok" || estado.estado === "no_sql") {
      guardarCacheRpc(claveCache, estado);
    }
    return estado;
  };

  const cliente = getSupabasePublico();
  if (!cliente) return { estado: "no_sql" };

  try {
    const { data, error } = await conTimeoutPublico<{
      data: unknown;
      error: { code?: string; message?: string } | null;
    }>(cliente.rpc("catalogo_combos", { p_slug: slug }));

    if (error) {
      // Respaldo sólo si falta la RPC/tabla. Un error transitorio no debe
      // disparar dos consultas más en cada visita.
      if (esFuncionInexistente(error)) {
        const respaldo = await combosDesdeTablas(
          negocioId,
          catalogo,
          cliente,
        );
        if (respaldo && respaldo.length > 0) {
          return responder({ estado: "ok", combos: respaldo });
        }
        return responder({ estado: "no_sql" });
      }
      const emergencia = leerCacheRpcEmergencia<EstadoCombos>(claveCache);
      if (emergencia) return emergencia;
      return { estado: "error", error: error.message ?? "Error de red." };
    }

    const fila = comoObjeto(Array.isArray(data) ? data[0] : data);
    if (!fila) return responder({ estado: "ok", combos: [] });
    const lista = Array.isArray(fila.combos) ? fila.combos : [];
    const parseados = lista
      .map(parseCombo)
      .filter((combo): combo is ComboCatalogo => combo !== null);

    // Un vacío de la RPC es un resultado legítimo: no repetimos la lectura
    // de tablas en cada visita.
    return responder({ estado: "ok", combos: parseados });
  } catch (fallo) {
    const emergencia = leerCacheRpcEmergencia<EstadoCombos>(claveCache);
    if (emergencia) return emergencia;

    // Un timeout/error de red no debe disparar dos consultas más a las tablas.
    return {
      estado: "error",
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

/**
 * Respaldo sin RPC: combos activos + ítems directo de las tablas públicas.
 *
 * Sólo usa los productos que la vidriera ya considera visibles (`catalogo`),
 * así respeta stock/activo/oculto aunque la RPC no esté.
 */
async function combosDesdeTablas(
  negocioId: string | null | undefined,
  catalogo: readonly import("@/lib/catalogo").ProductoCatalogo[] | undefined,
  cliente: ReturnType<typeof getSupabasePublico>,
): Promise<ComboCatalogo[] | null> {
  const idNegocio = String(negocioId ?? "").trim();
  if (!cliente || !idNegocio || !catalogo || catalogo.length === 0) return null;

  const mapa = new Map(catalogo.map((producto) => [producto.id, producto]));

  const { data: filasCombos, error } = await cliente
    .from("combos")
    .select(
      "id, slug, nombre, descripcion, imagen_url, etiqueta, descuento_pct, activo",
    )
    .eq("negocio_id", idNegocio)
    .eq("activo", true)
    .order("nombre", { ascending: true });

  if (error || !Array.isArray(filasCombos) || filasCombos.length === 0) {
    return null;
  }

  const combos = filasCombos
    .map((fila) => {
      const objeto = comoObjeto(fila);
      const id = objeto ? texto(objeto.id) : null;
      if (!objeto || !id) return null;
      return {
        id,
        slug: texto(objeto.slug),
        nombre: texto(objeto.nombre) ?? "",
        descripcion: texto(objeto.descripcion),
        imagen_url: texto(objeto.imagen_url),
        etiqueta: texto(objeto.etiqueta),
        descuento_pct: Math.min(50, Math.max(0, numero(objeto.descuento_pct))),
      };
    })
    .filter(
      (fila): fila is NonNullable<typeof fila> => fila !== null && Boolean(fila.nombre),
    );

  if (combos.length === 0) return null;

  const { data: filasItems, error: errorItems } = await cliente
    .from("combo_items")
    .select("combo_id, producto_id, cantidad, orden")
    .in(
      "combo_id",
      combos.map((combo) => combo.id),
    );

  if (errorItems || !Array.isArray(filasItems)) return null;

  const itemsPorCombo = new Map<
    string,
    Array<{ producto_id: string; cantidad: number; orden: number }>
  >();
  for (const fila of filasItems) {
    const objeto = comoObjeto(fila);
    const comboId = objeto ? texto(objeto.combo_id) : null;
    const productoId = objeto ? texto(objeto.producto_id) : null;
    if (!objeto || !comboId || !productoId) continue;
    const lista = itemsPorCombo.get(comboId) ?? [];
    lista.push({
      producto_id: productoId,
      cantidad: Math.min(99, Math.max(1, Math.trunc(numero(objeto.cantidad)))),
      orden: Math.trunc(numero(objeto.orden)),
    });
    itemsPorCombo.set(comboId, lista);
  }

  const resultado: ComboCatalogo[] = [];
  for (const combo of combos) {
    const items = (itemsPorCombo.get(combo.id) ?? [])
      .slice()
      .sort((a, b) => a.orden - b.orden)
      .map((item) => {
        const producto = mapa.get(item.producto_id);
        if (!producto) return null;
        return {
          producto_id: producto.id,
          nombre: producto.nombre,
          categoria: producto.categoria,
          precio_venta: producto.precio_venta,
          precio_oferta: producto.precio_oferta ?? null,
          precio_cuotas: producto.precio_cuotas ?? null,
          cantidad_cuotas: producto.cantidad_cuotas ?? null,
          imagen_url: producto.imagen_url,
          codigo: producto.codigo ?? null,
          slug: producto.slug ?? null,
          stock_actual: producto.stock_actual,
          cantidad: item.cantidad,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (items.length >= 2) {
      resultado.push({
        id: combo.id,
        slug: combo.slug,
        nombre: combo.nombre,
        descripcion: combo.descripcion,
        imagen_url: combo.imagen_url,
        etiqueta: combo.etiqueta,
        descuento_pct: combo.descuento_pct,
        items,
      });
    }
  }

  return resultado;
}

/* -------------------------------------------------------------------------- */
/* CRUD del panel (staff)                                                     */
/* -------------------------------------------------------------------------- */

export interface ComboAdmin {
  id: string;
  slug: string | null;
  nombre: string;
  descripcion: string | null;
  imagenUrl: string | null;
  etiqueta: string | null;
  descuentoPct: number;
  activo: boolean;
  /** Fase 72: propuesta creada desde una consulta pública. */
  origen: "panel" | "consulta";
  items: Array<{ productoId: string; cantidad: number; orden: number }>;
  /** 3.1: estado real en el catálogo público (null si no se pudo verificar). */
  estado: EstadoPublicacion | null;
}

const CLAVE_PROPUESTA = "pm:combo:propuesta:dispositivo";

export function clavePropuestaCombo(): string {
  if (typeof window === "undefined") return "servidor";
  try {
    const guardada = window.localStorage.getItem(CLAVE_PROPUESTA);
    if (guardada) return guardada;
    const nueva =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    window.localStorage.setItem(CLAVE_PROPUESTA, nueva);
    return nueva;
  } catch {
    return "sin-storage";
  }
}

/**
 * Propuesta pública: crea un combo inactivo para que lo revise la dueña.
 * No publica nada ni modifica stock.
 */
export async function proponerComboNube(datos: {
  slug: string;
  nombre: string;
  items: Array<{ productoId: string; cantidad: number }>;
  descuentoPct?: number;
}): Promise<{ ok: boolean; id?: string; repetida?: boolean; error?: string }> {
  const cliente = getSupabasePublico();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  if (datos.items.length < 2) {
    return { ok: false, error: "Elegí al menos 2 productos para proponer un combo." };
  }

  try {
    const { data, error } = await cliente.rpc("proponer_combo", {
      p_slug: datos.slug,
      p_nombre: datos.nombre,
      p_items: datos.items.map((item) => ({
        producto_id: item.productoId,
        cantidad: item.cantidad,
      })),
      p_clave: clavePropuestaCombo(),
      p_descuento_pct: datos.descuentoPct ?? 10,
    });

    if (error) {
      return {
        ok: false,
        error: esFuncionInexistente(error)
          ? "Falta aplicar la Fase 72 en Supabase (propuestas de combo)."
          : error.message,
      };
    }
    const fila = comoObjeto(Array.isArray(data) ? data[0] : data);
    return {
      ok: true,
      id: fila ? texto(fila.id) ?? undefined : undefined,
      repetida: fila?.repetida === true,
    };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

/** Publica una propuesta; la RPC valida que sea la dueña y el stock real. */
export async function publicarComboNube(
  id: string,
  negocioId: string,
): Promise<ResultadoCombo> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const { error } = await cliente.rpc("publicar_combo", {
      p_id: id,
      p_negocio_id: negocioId,
    });
    if (error) {
      return {
        ok: false,
        error: esFuncionInexistente(error)
          ? "Falta aplicar la Fase 72 en Supabase (publicar_combo)."
          : error.message,
      };
    }
    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

export type MotivoNoPublicado =
  | "falta_en_nube"
  | "inactivo"
  | "oculto"
  | "sin_stock"
  | "menos_de_2";

export interface EstadoPublicacion {
  itemsEnNube: number;
  itemsDisponibles: number;
  publicado: boolean;
  motivo: MotivoNoPublicado | null;
}

/** Texto corto para explicar por qué un combo no está publicado. */
export function textoMotivoNoPublicado(
  motivo: MotivoNoPublicado | null | undefined,
): string {
  switch (motivo) {
    case "falta_en_nube":
      return "Falta sincronizar productos";
    case "inactivo":
      return "Tiene productos dados de baja";
    case "oculto":
      return "Tiene productos ocultos";
    case "sin_stock":
      return "Tiene productos sin stock";
    case "menos_de_2":
      return "Necesita 2+ productos disponibles";
    default:
      return "No se publica en el catálogo";
  }
}

interface ProductoNube {
  id: string;
  activo: boolean;
  stock_actual: number;
  oculto: boolean | null;
  oculto_hasta: string | null;
}

function ocultoVigente(fila: ProductoNube, hoy: string): boolean {
  if (!fila.oculto) return false;
  const hasta = String(fila.oculto_hasta ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta)) return true;
  return hasta > hoy;
}

/** 3.1: calcula si el combo se publica con el estado real de sus productos. */
export function calcularEstadoPublicacion(
  combo: Pick<ComboAdmin, "items" | "activo">,
  productos: ReadonlyMap<string, ProductoNube>,
  hoy: string = fechaHoyBaseDatos(),
): EstadoPublicacion {
  let itemsEnNube = 0;
  let itemsDisponibles = 0;
  const motivos: MotivoNoPublicado[] = [];

  for (const item of combo.items) {
    const producto = productos.get(item.productoId);
    if (!producto) {
      motivos.push("falta_en_nube");
      continue;
    }
    itemsEnNube += 1;
    if (!producto.activo) {
      motivos.push("inactivo");
      continue;
    }
    if (ocultoVigente(producto, hoy)) {
      motivos.push("oculto");
      continue;
    }
    if (Math.trunc(Number(producto.stock_actual)) <= 0) {
      motivos.push("sin_stock");
      continue;
    }
    itemsDisponibles += 1;
  }

  const publicado = combo.activo && itemsDisponibles >= 2;
  const prioridad: MotivoNoPublicado[] = [
    "falta_en_nube",
    "inactivo",
    "oculto",
    "sin_stock",
  ];
  const motivo = publicado
    ? null
    : prioridad.find((clave) => motivos.includes(clave)) ??
      (itemsDisponibles < 2 ? "menos_de_2" : null);

  return { itemsEnNube, itemsDisponibles, publicado, motivo };
}

export interface EntradaCombo {
  id?: string | null;
  negocioId: string;
  nombre: string;
  descripcion?: string | null;
  imagenUrl?: string | null;
  etiqueta?: string | null;
  descuentoPct: number;
  activo: boolean;
  items: Array<{ productoId: string; cantidad: number }>;
}

export interface ResultadoCombo {
  ok: boolean;
  id?: string;
  error?: string;
}

function sanitizar(datos: EntradaCombo) {
  const nombre = String(datos.nombre ?? "").trim().slice(0, 120);
  const descripcion = String(datos.descripcion ?? "").trim().slice(0, 500) || null;
  const imagenUrl = String(datos.imagenUrl ?? "").trim().slice(0, 500) || null;
  const etiqueta = String(datos.etiqueta ?? "").trim().slice(0, 40) || null;
  const descuento = Math.min(50, Math.max(0, Number(datos.descuentoPct) || 0));

  const vistos = new Set<string>();
  const items: Array<{ productoId: string; cantidad: number }> = [];
  for (const item of datos.items ?? []) {
    const id = String(item.productoId ?? "").trim();
    if (!id || vistos.has(id)) continue;
    const cantidad = Math.min(99, Math.max(1, Math.trunc(Number(item.cantidad) || 1)));
    vistos.add(id);
    items.push({ productoId: id, cantidad });
  }

  return { nombre, descripcion, imagenUrl, etiqueta, descuento, items };
}

/** Lista los combos del negocio (staff), con sus ítems. */
export async function listarCombosNube(negocioId?: string | null): Promise<{
  ok: boolean;
  combos: ComboAdmin[];
  error?: string;
}> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, combos: [], error: "Supabase no configurado." };

  const negocioFiltro = String(negocioId ?? "").trim();

  // 1. Obtener el slug del negocio para usar la RPC pública (canal principal).
  let slug: string | null = null;
  try {
    const { data: filasNegocios, error: errorNegocio } = await cliente
      .from("negocios")
      .select("slug")
      .eq("id", negocioFiltro)
      .maybeSingle();
    if (!errorNegocio && filasNegocios) {
      const objeto = comoObjeto(filasNegocios);
      slug = objeto ? texto(objeto.slug) : null;
    }
  } catch {
    // Si falla la lectura del slug, seguimos con el respaldo de tablas.
  }

  // 2. Intentar la RPC pública primero (canal principal, con grants sobre la función).
  if (slug) {
    try {
      const { data, error } = await conTimeoutPublico<{
        data: unknown;
        error: { code?: string; message?: string } | null;
      }>(cliente.rpc("catalogo_combos", { p_slug: slug }));

      if (!error) {
        const fila = comoObjeto(Array.isArray(data) ? data[0] : data);
        if (fila) {
          const lista = Array.isArray(fila.combos) ? fila.combos : [];
          const combosAdmin: ComboAdmin[] = lista
            .map((filaCombo): ComboAdmin | null => {
              const objeto = comoObjeto(filaCombo);
              if (!objeto) return null;
              const id = texto(objeto.id);
              const nombre = texto(objeto.nombre);
              if (!id || !nombre) return null;
              const items = Array.isArray(objeto.items)
                ? objeto.items
                    .map((item) => {
                      const filaItem = comoObjeto(item);
                      const productoId = filaItem ? texto(filaItem.producto_id) : null;
                      if (!productoId) return null;
                      return {
                        productoId,
                        cantidad: Math.min(
                          99,
                          Math.max(1, Math.trunc(numero(filaItem?.cantidad))),
                        ),
                        orden: Math.trunc(numero(filaItem?.orden)),
                      };
                    })
                    .filter(
                      (item): item is { productoId: string; cantidad: number; orden: number } =>
                        item !== null,
                    )
                : [];
              return {
                id,
                slug: texto(objeto.slug),
                nombre,
                descripcion: texto(objeto.descripcion),
                imagenUrl: texto(objeto.imagen_url),
                etiqueta: texto(objeto.etiqueta),
                descuentoPct: Math.min(50, Math.max(0, numero(objeto.descuento_pct))),
                activo: true, // la RPC solo devuelve combos activos
                origen: "panel",
                items,
                estado: null,
              } satisfies ComboAdmin;
            })
            .filter((combo): combo is ComboAdmin => combo !== null);
          return { ok: true, combos: combosAdmin };
        }
        return { ok: true, combos: [] };
      }
      // Si la función de la RPC no existe, caemos al respaldo de tablas directo.
      if (esFuncionInexistente(error)) {
        // caer al respaldo de tablas (continuar más abajo)
      } else {
        return { ok: false, combos: [], error: error.message ?? "Error de red." };
      }
    } catch {
      // caer al respaldo de tablas directo
    }
  }

  // 3. Respaldo: consulta directa a tablas (código original, ahora con grants).
  try {
    const consulta = cliente
      .from("combos")
      .select(
        "id, slug, nombre, descripcion, imagen_url, etiqueta, descuento_pct, activo, origen, combo_items(producto_id, cantidad, orden)",
      );
    const { data, error } = negocioFiltro
      ? await consulta.eq("negocio_id", negocioFiltro).order("nombre", { ascending: true })
      : await consulta.order("nombre", { ascending: true });

    if (error) return { ok: false, combos: [], error: error.message };

    const combos: ComboAdmin[] = (Array.isArray(data) ? data : [])
      .map((fila): ComboAdmin | null => {
        const objeto = comoObjeto(fila);
        if (!objeto) return null;
        const id = texto(objeto.id);
        const nombre = texto(objeto.nombre);
        if (!id || !nombre) return null;
        const items = Array.isArray(objeto.combo_items)
          ? objeto.combo_items
              .map((item) => {
                const filaItem = comoObjeto(item);
                const productoId = filaItem ? texto(filaItem.producto_id) : null;
                if (!productoId) return null;
                return {
                  productoId,
                  cantidad: Math.min(
                    99,
                    Math.max(1, Math.trunc(numero(filaItem?.cantidad))),
                  ),
                  orden: Math.trunc(numero(filaItem?.orden)),
                };
              })
              .filter(
                (item): item is { productoId: string; cantidad: number; orden: number } =>
                  item !== null,
              )
          : [];

        return {
          id,
          slug: texto(objeto.slug),
          nombre,
          descripcion: texto(objeto.descripcion),
          imagenUrl: texto(objeto.imagen_url),
          etiqueta: texto(objeto.etiqueta),
          descuentoPct: Math.min(50, Math.max(0, numero(objeto.descuento_pct))),
          activo: objeto.activo !== false,
          origen: objeto.origen === "consulta" ? "consulta" : "panel",
          items,
          estado: null,
        } satisfies ComboAdmin;
      })
      .filter((combo): combo is ComboAdmin => combo !== null);

    // 3.1: estado real de publicación en el catálogo (productos en la nube).
    const ids = [...new Set(combos.flatMap((combo) => combo.items.map((item) => item.productoId)))];
    if (ids.length === 0) {
      return { ok: true, combos };
    }

    const { data: filasProductos, error: errorProductos } = await cliente
      .from("productos_equipo")
      .select("id, activo, stock_actual, oculto, oculto_hasta")
      .in("id", ids);

    if (errorProductos) {
      return { ok: true, combos };
    }

    const mapa = new Map<string, ProductoNube>();
    for (const fila of Array.isArray(filasProductos) ? filasProductos : []) {
      const objeto = comoObjeto(fila);
      const id = objeto ? texto(objeto.id) : null;
      if (!id) continue;
      mapa.set(id, {
        id,
        activo: objeto?.activo !== false,
        stock_actual: numero(objeto?.stock_actual),
        oculto: Boolean(objeto?.oculto),
        oculto_hasta: texto(objeto?.oculto_hasta),
      });
    }

    return {
      ok: true,
      combos: combos.map((combo) => ({
        ...combo,
        estado: calcularEstadoPublicacion(combo, mapa),
      })),
    };
  } catch (fallo) {
    return {
      ok: false,
      combos: [],
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

/** Crea o actualiza un combo con sus ítems (reemplaza la lista). */
export async function guardarComboNube(datos: EntradaCombo): Promise<ResultadoCombo> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };

  const limpio = sanitizar(datos);
  if (!limpio.nombre) return { ok: false, error: "Poné el nombre del combo." };
  if (limpio.items.length < 2) {
    return { ok: false, error: "Un combo necesita al menos 2 productos." };
  }

  try {
    // Fase 64: una sola transacción en la base (combo + ítems atómicos).
    const { data, error } = await cliente.rpc("guardar_combo", {
      p_id: datos.id?.trim() || null,
      p_negocio_id: datos.negocioId,
      p_nombre: limpio.nombre,
      p_descripcion: limpio.descripcion,
      p_imagen_url: limpio.imagenUrl,
      p_etiqueta: limpio.etiqueta,
      p_descuento_pct: limpio.descuento,
      p_activo: datos.activo,
      p_items: limpio.items.map((item) => ({
        producto_id: item.productoId,
        cantidad: item.cantidad,
      })),
    });

    if (error) {
      if (esFuncionInexistente(error)) {
        return {
          ok: false,
          error:
            "Falta aplicar la Fase 64 en Supabase (guardar_combo). Aplicá el SQL y recargá el schema cache.",
        };
      }
      return { ok: false, error: error.message };
    }

    const fila = comoObjeto(Array.isArray(data) ? data[0] : data);
    const id = fila ? texto(fila.id) : null;
    if (!id) return { ok: false, error: "La base no devolvió el combo." };
    return { ok: true, id };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

/** 3.2: estado de cada producto base en la nube (para validar antes de guardar). */
export interface EstadoProductoNube {
  productoId: string;
  existe: boolean;
  activo: boolean;
  stock: number;
  oculto: boolean;
}

export async function verificarProductosNube(
  ids: readonly string[],
): Promise<Map<string, EstadoProductoNube>> {
  const unicos = [...new Set(ids.map((id) => String(id ?? "").trim()).filter(Boolean))];
  const mapa = new Map<string, EstadoProductoNube>();
  for (const id of unicos) {
    mapa.set(id, {
      productoId: id,
      existe: false,
      activo: false,
      stock: 0,
      oculto: false,
    });
  }

  const cliente = getSupabaseClient();
  if (!cliente || unicos.length === 0) return mapa;

  const hoy = fechaHoyBaseDatos();
  try {
    const { data, error } = await cliente
      .from("productos_equipo")
      .select("id, activo, stock_actual, oculto, oculto_hasta")
      .in("id", unicos);
    if (error) return mapa;

    for (const fila of Array.isArray(data) ? data : []) {
      const objeto = comoObjeto(fila);
      const id = objeto ? texto(objeto.id) : null;
      if (!id) continue;
      const producto: ProductoNube = {
        id,
        activo: objeto?.activo !== false,
        stock_actual: numero(objeto?.stock_actual),
        oculto: Boolean(objeto?.oculto),
        oculto_hasta: texto(objeto?.oculto_hasta),
      };
      mapa.set(id, {
        productoId: id,
        existe: true,
        activo: producto.activo,
        stock: Math.trunc(producto.stock_actual),
        oculto: ocultoVigente(producto, hoy),
      });
    }

    return mapa;
  } catch {
    return mapa;
  }
}

/** 3.4: combos a los que pertenece un producto (para avisar en edición/baja). */
export async function combosConProducto(
  productoId: string,
): Promise<Array<{ id: string; nombre: string }>> {
  const cliente = getSupabaseClient();
  const id = String(productoId ?? "").trim();
  if (!cliente || !id) return [];

  try {
    const { data, error } = await cliente
      .from("combo_items")
      .select("combo_id, combos(id, nombre)")
      .eq("producto_id", id);
    if (error) return [];

    const combos: Array<{ id: string; nombre: string }> = [];
    const vistos = new Set<string>();
    for (const fila of Array.isArray(data) ? data : []) {
      const objeto = comoObjeto(fila);
      const combo = objeto ? comoObjeto(objeto.combos) : null;
      const comboId = combo ? texto(combo.id) : null;
      const nombre = combo ? texto(combo.nombre) : null;
      if (!comboId || vistos.has(comboId)) continue;
      vistos.add(comboId);
      combos.push({ id: comboId, nombre: nombre ?? "Combo" });
    }
    return combos;
  } catch {
    return [];
  }
}

/** Publica u oculta un combo con un solo update (sin tocar sus ítems). */
export async function cambiarActivoComboNube(
  id: string,
  activo: boolean,
  negocioId?: string | null,
): Promise<ResultadoCombo> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };

  const negocioFiltro = String(negocioId ?? "").trim();
  if (!negocioFiltro) {
    return { ok: false, error: "No encontramos el negocio del combo." };
  }

  try {
    const { data, error } = await cliente
      .from("combos")
      .update({ activo, actualizado_en: new Date().toISOString() })
      .eq("id", id)
      .eq("negocio_id", negocioFiltro)
      .select("id")
      .maybeSingle();

    if (error) return { ok: false, error: error.message };
    if (!data) {
      return {
        ok: false,
        error: "No se cambió: no tenés permiso o el combo ya no existe.",
      };
    }
    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

/** Elimina un combo (los ítems caen por cascade). */
export async function eliminarComboNube(
  id: string,
  negocioId?: string | null,
): Promise<ResultadoCombo> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };

  const negocioFiltro = String(negocioId ?? "").trim();

  try {
    const consulta = cliente.from("combos").delete().eq("id", id);
    const { data, error } = negocioFiltro
      ? await consulta.eq("negocio_id", negocioFiltro).select("id")
      : await consulta.select("id");

    if (error) return { ok: false, error: error.message };
    // RLS puede devolver 204 sin error y 0 filas: eso NO es un borrado.
    if (!Array.isArray(data) || data.length === 0) {
      return {
        ok: false,
        error:
          "No se borró: no tenés permiso de dueña o el combo ya no existe.",
      };
    }
    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      error: fallo instanceof Error ? fallo.message : "Error de red.",
    };
  }
}

import { getSupabaseClient } from "@/lib/supabase/client";
import { getAccesoActual } from "@/lib/accesoActual";

/**
 * Productos pausados por el límite del plan (Fase 115).
 *
 * Al vencer la prueba Pro, los productos por encima de 30 se pausan con
 * `activo=false` + `pausado_por_plan=true`. Se conservan todos los datos y se
 * pueden intercambiar por otros activos sin perder ninguno.
 */

export type MotivoPausados =
  | "sin_sql"
  | "sin_sesion"
  | "sin_negocio"
  | "no_admin"
  | "no_pausado"
  | "limite_alcanzado"
  | "sustituto_invalido"
  | "error";

export interface ProductoPausadoItem {
  id: string;
  nombre: string;
  categoria: string | null;
  precioVenta: number;
  stockActual: number;
  imagenUrl: string | null;
  createdAt: string | null;
}

export interface ProductoActivoItem {
  id: string;
  nombre: string;
  categoria: string | null;
}

export interface ResumenProductosPausados {
  ok: boolean;
  limite: number;
  totalActivos: number;
  totalPausados: number;
  pausados: ProductoPausadoItem[];
  activos: ProductoActivoItem[];
  motivo?: MotivoPausados;
  error?: string;
}

export interface ResultadoReactivar {
  ok: boolean;
  limite?: number;
  totalActivos?: number;
  totalPausados?: number;
  motivo?: MotivoPausados;
  error?: string;
}

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return comoObjeto(valor[0]);
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function numero(valor: unknown): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function esFuncionInexistente(error: {
  code?: string | null;
  message?: string | null;
} | null | undefined): boolean {
  if (!error) return false;
  const codigo = (error.code ?? "").toUpperCase();
  const mensaje = (error.message ?? "").toLowerCase();
  return (
    codigo === "PGRST202" ||
    codigo === "42883" ||
    mensaje.includes("could not find the function") ||
    mensaje.includes("does not exist")
  );
}

function motivoDe(valor: unknown): MotivoPausados {
  const motivo = texto(valor);
  switch (motivo) {
    case "sin_sesion":
    case "sin_negocio":
    case "no_admin":
    case "no_pausado":
    case "limite_alcanzado":
    case "sustituto_invalido":
      return motivo;
    default:
      return "error";
  }
}

function pausadoDe(valor: unknown): ProductoPausadoItem | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const id = texto(fila.id);
  const nombre = texto(fila.nombre);
  if (!id || !nombre) return null;
  return {
    id,
    nombre,
    categoria: texto(fila.categoria),
    precioVenta: numero(fila.precio_venta ?? fila.precioVenta),
    stockActual: numero(fila.stock_actual ?? fila.stockActual),
    imagenUrl: texto(fila.imagen_url ?? fila.imagenUrl),
    createdAt: texto(fila.created_at ?? fila.createdAt),
  };
}

function activoDe(valor: unknown): ProductoActivoItem | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const id = texto(fila.id);
  const nombre = texto(fila.nombre);
  if (!id || !nombre) return null;
  return { id, nombre, categoria: texto(fila.categoria) };
}

export async function consultarProductosPausados(): Promise<ResumenProductosPausados> {
  const vacio: ResumenProductosPausados = {
    ok: false,
    limite: 30,
    totalActivos: 0,
    totalPausados: 0,
    pausados: [],
    activos: [],
  };

  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ...vacio, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("mis_productos_pausados", {
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("mis_productos_pausados");
    if (error) {
      return {
        ...vacio,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ...vacio, motivo: "error", error: "Respuesta inesperada." };
    }
    if (cuerpo.ok === false) {
      return { ...vacio, motivo: motivoDe(cuerpo.motivo) };
    }

    const pausados = Array.isArray(cuerpo.pausados)
      ? cuerpo.pausados
          .map((item) => pausadoDe(item))
          .filter((item): item is ProductoPausadoItem => item !== null)
      : [];
    const activos = Array.isArray(cuerpo.activos)
      ? cuerpo.activos
          .map((item) => activoDe(item))
          .filter((item): item is ProductoActivoItem => item !== null)
      : [];

    return {
      ok: true,
      limite: Math.max(0, Math.trunc(numero(cuerpo.limite))),
      totalActivos: Math.max(0, Math.trunc(numero(cuerpo.total_activos))),
      totalPausados: Math.max(0, Math.trunc(numero(cuerpo.total_pausados))),
      pausados,
      activos,
    };
  } catch (fallo) {
    return {
      ...vacio,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

export async function reactivarProductoPausado(
  productoId: string,
  pausarId?: string | null,
): Promise<ResultadoReactivar> {
  const id = texto(productoId);
  if (!id) return { ok: false, motivo: "error", error: "Producto inválido." };

  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("reactivar_producto_pausado", {
          p_producto_id: id,
          p_pausar: texto(pausarId),
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("reactivar_producto_pausado", {
          p_producto_id: id,
          p_pausar: texto(pausarId),
        });
    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "Respuesta inesperada." };
    }
    if (cuerpo.ok === false) {
      return {
        ok: false,
        motivo: motivoDe(cuerpo.motivo),
        limite: numero(cuerpo.limite) || undefined,
        totalActivos: numero(cuerpo.activos) || undefined,
      };
    }

    return {
      ok: true,
      limite: Math.max(0, Math.trunc(numero(cuerpo.limite))),
      totalActivos: Math.max(0, Math.trunc(numero(cuerpo.total_activos))),
      totalPausados: Math.max(0, Math.trunc(numero(cuerpo.total_pausados))),
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

export function mensajeErrorPausados(
  motivo: MotivoPausados | string | null | undefined,
): string {
  switch (motivo) {
    case "sin_sql":
      return "Falta aplicar la Fase 115 (prueba Pro y pausados) en Supabase.";
    case "sin_sesion":
      return "Volvé a iniciar sesión para gestionar los productos pausados.";
    case "sin_negocio":
      return "No encontramos el negocio de tu cuenta.";
    case "no_admin":
      return "Solo la dueña o un admin puede gestionar los productos pausados.";
    case "no_pausado":
      return "Ese producto ya no está pausado. Recargá la lista.";
    case "limite_alcanzado":
      return "Tu plan ya tiene todos los productos activos. Elegí cuál pausar para hacer lugar.";
    case "sustituto_invalido":
      return "El producto elegido para pausar ya no está activo. Recargá la lista.";
    default:
      return "No pudimos actualizar los productos pausados. Probá de nuevo.";
  }
}

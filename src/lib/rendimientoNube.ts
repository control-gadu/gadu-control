import { getSupabaseClient } from "@/lib/supabase/client";
import { getAccesoActual } from "@/lib/accesoActual";

function negocioActivoId(): string | null {
  return getAccesoActual()?.negocioId ?? null;
}

function argsConNegocio<T extends Record<string, unknown>>(
  args: T,
): T & { p_negocio_id?: string } {
  const negocioId = negocioActivoId();
  return negocioId ? { ...args, p_negocio_id: negocioId } : args;
}

export interface RendimientoRevendedora {
  revendedoraId: string;
  nombre: string;
  email: string | null;
  porcentajeComision: number;
  ventasTotales: number;
  comision: number;
  montoATransferir: number;
  totalLiquidado: number;
  saldoPendiente: number;
  /** D7: monto ya transferido de más tras una devolución (a favor de ella). */
  saldoAFavor: number;
  /** D7: alias explícito del saldo a favor para mostrar como ajuste. */
  ajustePendiente: number;
}

export interface LiquidacionRevendedora {
  id: string;
  montoPagadoADuena: number;
  fecha: string;
  notas: string | null;
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return typeof valor === "object" && valor !== null
    ? (valor as Record<string, unknown>)
    : null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function numero(valor: unknown): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function parseRendimiento(valor: unknown): RendimientoRevendedora | null {
  const fila = objeto(valor);
  if (!fila || fila.ok === false) return null;
  const revendedoraId = texto(fila.revendedora_id);
  if (!revendedoraId) return null;
  return {
    revendedoraId,
    nombre: texto(fila.nombre) ?? "Revendedora",
    email: texto(fila.email),
    porcentajeComision: numero(fila.porcentaje_comision),
    ventasTotales: numero(fila.ventas_totales),
    comision: numero(fila.comision),
    montoATransferir: numero(fila.monto_a_transferir),
    totalLiquidado: numero(fila.total_liquidado),
    saldoPendiente: numero(fila.saldo_pendiente),
    saldoAFavor: numero(fila.saldo_a_favor),
    ajustePendiente: numero(
      fila.ajuste_pendiente ?? fila.saldo_a_favor,
    ),
  };
}

function parseLiquidacion(valor: unknown): LiquidacionRevendedora | null {
  const fila = objeto(valor);
  if (!fila) return null;
  const id = texto(fila.id);
  if (!id) return null;
  return {
    id,
    montoPagadoADuena: numero(fila.monto_pagado_a_duena),
    fecha: texto(fila.fecha) ?? "",
    notas: texto(fila.notas),
  };
}

export async function obtenerMiRendimiento(
  revendedoraId: string,
): Promise<{ ok: boolean; rendimiento?: RendimientoRevendedora; error?: string }> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const { data, error } = await cliente.rpc(
      "calcular_rendimiento_revendedora",
      argsConNegocio({ p_revendedora_id: revendedoraId }),
    );
    if (error) {
      return {
        ok: false,
        error:
          error.code === "42883"
            ? "Aplicá la Fase 36 para habilitar las comisiones."
            : error.message,
      };
    }
    const rendimiento = parseRendimiento(data);
    return rendimiento
      ? { ok: true, rendimiento }
      : { ok: false, error: "No encontramos tu rendimiento." };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Error al calcular.",
    };
  }
}

export async function listarRendimientoRevendedoras(): Promise<{
  ok: boolean;
  revendedoras: RendimientoRevendedora[];
  error?: string;
}> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, revendedoras: [], error: "Supabase no configurado." };
  try {
    const negocioId = negocioActivoId();
    const { data, error } = negocioId
      ? await cliente.rpc("rendimiento_revendedoras", {
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("rendimiento_revendedoras");
    if (error) return { ok: false, revendedoras: [], error: error.message };
    const fila = objeto(data);
    const lista = Array.isArray(fila?.revendedoras) ? fila.revendedoras : [];
    return {
      ok: true,
      revendedoras: lista
        .map(parseRendimiento)
        .filter((item): item is RendimientoRevendedora => item !== null),
    };
  } catch (error) {
    return {
      ok: false,
      revendedoras: [],
      error: error instanceof Error ? error.message : "Error al leer.",
    };
  }
}

const MOTIVOS_LIQUIDACION: Record<string, string> = {
  sin_sesion: "Se venció la sesión: volvé a iniciar sesión.",
  no_autorizado: "No tenés permiso para registrar esta transferencia.",
  monto_invalido: "El monto tiene que ser mayor a cero.",
  no_revendedora: "La revendedora no está activa en este negocio.",
  excede_pendiente:
    "El monto supera el saldo pendiente. Si es correcto, confirmá el exceso para registrarlo.",
};

function esFuncionInexistente(error: {
  code?: string | null;
  message?: string | null;
}): boolean {
  const codigo = String(error.code ?? "");
  const mensaje = String(error.message ?? "").toLowerCase();
  return (
    codigo === "42883" ||
    codigo === "PGRST202" ||
    mensaje.includes("could not find the function")
  );
}

/**
 * D7: registra la transferencia de la revendedora.
 *
 * Sin `permitirExceso` la RPC rechaza un monto mayor al saldo pendiente
 * (`motivo: "excede_pendiente"`). Con `permitirExceso: true` se manda
 * `p_permitir_exceso` como control explícito (sólo se envía en ese caso para
 * no romper llamadas contra una base que todavía no tenga la migración D7).
 */
export async function registrarLiquidacion(
  revendedoraId: string,
  monto: number,
  notas?: string,
  opciones: { permitirExceso?: boolean } = {},
): Promise<{
  ok: boolean;
  error?: string;
  motivo?: string;
  saldoPendiente?: number;
  exceso?: number;
}> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const base = argsConNegocio({
      p_revendedora_id: revendedoraId,
      p_monto: monto,
      p_notas: notas?.trim() || null,
    });
    const parametros =
      opciones.permitirExceso === true
        ? { ...base, p_permitir_exceso: true }
        : base;
    const { data, error } = await cliente.rpc(
      "registrar_liquidacion_revendedora",
      parametros,
    );
    if (error) {
      if (opciones.permitirExceso === true && esFuncionInexistente(error)) {
        return {
          ok: false,
          error:
            "Falta aplicar la migración D7 de comisiones en Supabase para confirmar un exceso.",
        };
      }
      return { ok: false, error: error.message };
    }
    const fila = objeto(data);
    if (fila?.ok === false) {
      const motivo = texto(fila.motivo) ?? "error";
      return {
        ok: false,
        motivo,
        error: MOTIVOS_LIQUIDACION[motivo] ?? "No se pudo registrar la transferencia.",
        saldoPendiente:
          fila.saldo_pendiente != null ? numero(fila.saldo_pendiente) : undefined,
        exceso: fila.exceso != null ? numero(fila.exceso) : undefined,
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Error al registrar.",
    };
  }
}

export async function listarComisionesEquipo(): Promise<{
  ok: boolean;
  comisiones: Map<string, number>;
  error?: string;
}> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, comisiones: new Map(), error: "Supabase no configurado." };
  try {
    const negocioId = negocioActivoId();
    const { data, error } = negocioId
      ? await cliente.rpc("comisiones_equipo", { p_negocio_id: negocioId })
      : await cliente.rpc("comisiones_equipo");
    if (error) return { ok: false, comisiones: new Map(), error: error.message };
    const fila = objeto(data);
    const lista = Array.isArray(fila?.comisiones) ? fila.comisiones : [];
    const comisiones = new Map<string, number>();
    for (const item of lista) {
      const registro = objeto(item);
      const id = texto(registro?.usuario_id);
      if (id) comisiones.set(id, numero(registro?.porcentaje_comision));
    }
    return { ok: true, comisiones };
  } catch (error) {
    return {
      ok: false,
      comisiones: new Map(),
      error: error instanceof Error ? error.message : "Error al leer comisiones.",
    };
  }
}

export async function actualizarComision(
  usuarioId: string,
  porcentaje: number,
): Promise<{ ok: boolean; error?: string }> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, error: "Supabase no configurado." };
  try {
    const { data, error } = await cliente.rpc(
      "actualizar_comision_revendedora",
      argsConNegocio({
        p_usuario_id: usuarioId,
        p_porcentaje: porcentaje,
      }),
    );
    if (error) return { ok: false, error: error.message };
    const fila = objeto(data);
    return fila?.ok === false
      ? { ok: false, error: "No se pudo actualizar la comisión." }
      : { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Error al actualizar.",
    };
  }
}

export async function listarMisLiquidaciones(): Promise<{
  ok: boolean;
  liquidaciones: LiquidacionRevendedora[];
  error?: string;
}> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, liquidaciones: [], error: "Supabase no configurado." };
  try {
    const negocioId = negocioActivoId();
    const { data, error } = negocioId
      ? await cliente.rpc("mis_liquidaciones_revendedora", {
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("mis_liquidaciones_revendedora");
    if (error) return { ok: false, liquidaciones: [], error: error.message };
    const fila = objeto(data);
    const lista = Array.isArray(fila?.liquidaciones) ? fila.liquidaciones : [];
    return {
      ok: true,
      liquidaciones: lista
        .map(parseLiquidacion)
        .filter((item): item is LiquidacionRevendedora => item !== null),
    };
  } catch (error) {
    return {
      ok: false,
      liquidaciones: [],
      error: error instanceof Error ? error.message : "Error al leer.",
    };
  }
}

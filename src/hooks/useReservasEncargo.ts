"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { db } from "@/db/dexie";
import { useDexieLiveQueryWithTimeout } from "@/hooks/useLiveQueryWithTimeout";
import {
  PLAZO_RESERVA_MAX_HORAS,
  PLAZO_RESERVA_MIN_HORAS,
  calcularVencimiento,
  estadoReserva,
  filtrarReservasVigentes,
  momentoEnMs,
  normalizarPlazoHoras,
  normalizarReservasEncargo,
  type MomentoReserva,
  type ReservaEncargo,
} from "@/lib/reservaEncargo";

/**
 * Reservas por encargo: hook local-first.
 *
 * Las reservas se guardan en la tabla existente `settings` (clave única
 * `reservas.encargo.v1`) para no tocar el esquema de Dexie ni las zonas
 * protegidas. Cada base de IndexedDB es por usuario, así que no se mezclan
 * entre cuentas del mismo dispositivo.
 *
 * `useLiveQuery` re-emite cuando otro componente/pestaña cambia la clave y el
 * vencimiento automático corre al montar, cada 30 s con la pestaña visible y al
 * volver a ella. `stockVisible()` del módulo puro descuenta sólo las reservas
 * vigentes: al vencer, el stock visible se libera solo aunque alguien no haya
 * llamado todavía a `vencerReservas()`.
 */

export const CLAVE_SETTINGS_RESERVAS_ENCARGO = "reservas.encargo.v1";

export interface DatosNuevaReservaEncargo {
  producto_id: string;
  /** Entero >= 1. Si falta, se reserva 1 unidad. */
  cantidad?: number;
  /** 5, 10 o personalizado (entero de 1 a 168). */
  plazo_horas: number;
  negocio_id?: string | null;
  cliente_nombre?: string | null;
  cliente_whatsapp?: string | null;
  nota?: string | null;
}

export interface UseReservasEncargoResultado {
  /** Todas las reservas locales (vigentes, vencidas, convertidas y liberadas). */
  reservas: ReservaEncargo[];
  /** Sólo las efectivamente vigentes en este momento (descuentan stock). */
  vigentes: ReservaEncargo[];
  cargando: boolean;
  error: string | null;
  crearReserva: (datos: DatosNuevaReservaEncargo) => Promise<ReservaEncargo>;
  /** Marca como "vencidas" las reservas cuyo plazo pasó. Devuelve las cambiadas. */
  vencerReservas: (ahora?: MomentoReserva) => Promise<ReservaEncargo[]>;
  /** Pasa una reserva vigente a "convertida" (al cerrar la venta). */
  convertirReserva: (
    id: string,
    ventaId?: string | null,
    ahora?: MomentoReserva,
  ) => Promise<ReservaEncargo | null>;
  /** Libera manualmente una reserva antes de su vencimiento. */
  liberarReserva: (
    id: string,
    ahora?: MomentoReserva,
  ) => Promise<ReservaEncargo | null>;
}

function mensajeDeError(fallo: unknown): string {
  return fallo instanceof Error && fallo.message
    ? fallo.message
    : "No pudimos guardar la reserva.";
}

function leerReservasDeJson(valor: string | undefined): ReservaEncargo[] {
  if (!valor) return [];
  try {
    return normalizarReservasEncargo(JSON.parse(valor));
  } catch {
    return [];
  }
}

function nuevoIdReserva(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `reserva-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function textoOpcional(valor: unknown, maximo: number): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim().slice(0, maximo);
  return limpio || null;
}

/** Crea una reserva en el almacén local. Valida antes de escribir. */
async function crearReservaLocal(
  datos: DatosNuevaReservaEncargo,
  ahora: MomentoReserva = Date.now(),
): Promise<ReservaEncargo> {
  const productoId = String(datos.producto_id ?? "").trim();
  if (!productoId) {
    throw new Error("Falta el producto que querés reservar.");
  }

  const plazo = normalizarPlazoHoras(datos.plazo_horas);
  if (plazo === null) {
    throw new Error(
      `El plazo tiene que ser un entero entre ${PLAZO_RESERVA_MIN_HORAS} y ${PLAZO_RESERVA_MAX_HORAS} horas.`,
    );
  }

  const cantidadCruda = datos.cantidad === undefined ? 1 : Number(datos.cantidad);
  if (!Number.isFinite(cantidadCruda) || cantidadCruda < 1) {
    throw new Error("La cantidad a reservar tiene que ser mayor a cero.");
  }
  const cantidad = Math.trunc(cantidadCruda);

  const creadaMs = momentoEnMs(ahora);
  if (!Number.isFinite(creadaMs)) {
    throw new Error("La fecha de la reserva no es válida.");
  }
  const creada = new Date(creadaMs).toISOString();
  const vence = calcularVencimiento(creada, plazo);
  if (!vence) {
    throw new Error("No pudimos calcular el vencimiento de la reserva.");
  }

  const reserva: ReservaEncargo = {
    id: nuevoIdReserva(),
    producto_id: productoId,
    negocio_id: textoOpcional(datos.negocio_id, 80),
    cantidad,
    plazo_horas: plazo,
    creada_en: creada,
    vence_en: vence,
    estado: "vigente",
    cliente_nombre: textoOpcional(datos.cliente_nombre, 80),
    cliente_whatsapp: textoOpcional(datos.cliente_whatsapp, 40),
    nota: textoOpcional(datos.nota, 300),
    venta_id: null,
    convertida_en: null,
    liberada_en: null,
    created_at: creada,
    updated_at: creada,
  };

  await db.transaction("rw", db.settings, async () => {
    const fila = await db.settings.get(CLAVE_SETTINGS_RESERVAS_ENCARGO);
    const actuales = leerReservasDeJson(fila?.value);
    await db.settings.put({
      key: CLAVE_SETTINGS_RESERVAS_ENCARGO,
      value: JSON.stringify([...actuales, reserva]),
      updated_at: creada,
    });
  });

  return reserva;
}

/**
 * Marca como "vencidas" las reservas locales cuyo plazo ya pasó. No toca el
 * stock real: al dejar de estar vigentes, `stockVisible()` las ignora.
 * Devuelve únicamente las reservas que cambiaron en esta pasada.
 */
async function vencerReservasLocal(
  ahora: MomentoReserva = Date.now(),
): Promise<ReservaEncargo[]> {
  const ms = momentoEnMs(ahora);
  if (!Number.isFinite(ms)) return [];
  const iso = new Date(ms).toISOString();

  return db.transaction("rw", db.settings, async () => {
    const fila = await db.settings.get(CLAVE_SETTINGS_RESERVAS_ENCARGO);
    const actuales = leerReservasDeJson(fila?.value);
    const vencidas: ReservaEncargo[] = [];

    const siguientes = actuales.map((reserva) => {
      if (
        reserva.estado === "vigente" &&
        estadoReserva(reserva, ms) === "vencida"
      ) {
        const actualizada: ReservaEncargo = {
          ...reserva,
          estado: "vencida",
          liberada_en: reserva.liberada_en ?? iso,
          updated_at: iso,
        };
        vencidas.push(actualizada);
        return actualizada;
      }
      return reserva;
    });

    if (vencidas.length > 0) {
      await db.settings.put({
        key: CLAVE_SETTINGS_RESERVAS_ENCARGO,
        value: JSON.stringify(siguientes),
        updated_at: iso,
      });
    }

    return vencidas;
  });
}

/** Convierte una reserva vigente en venta: pasa a "convertida". */
async function convertirReservaLocal(
  id: string,
  ventaId: string | null = null,
  ahora: MomentoReserva = Date.now(),
): Promise<ReservaEncargo | null> {
  const ms = momentoEnMs(ahora);
  if (!Number.isFinite(ms) || !id) return null;
  const iso = new Date(ms).toISOString();

  return db.transaction("rw", db.settings, async () => {
    const fila = await db.settings.get(CLAVE_SETTINGS_RESERVAS_ENCARGO);
    const actuales = leerReservasDeJson(fila?.value);
    const indice = actuales.findIndex((reserva) => reserva.id === id);
    if (indice < 0) return null;

    const actual = actuales[indice];
    if (!actual || estadoReserva(actual, ms) !== "vigente") return null;

    const convertida: ReservaEncargo = {
      ...actual,
      estado: "convertida",
      venta_id: ventaId ?? actual.venta_id ?? null,
      convertida_en: iso,
      updated_at: iso,
    };
    const siguientes = actuales.map((reserva, i) =>
      i === indice ? convertida : reserva,
    );

    await db.settings.put({
      key: CLAVE_SETTINGS_RESERVAS_ENCARGO,
      value: JSON.stringify(siguientes),
      updated_at: iso,
    });

    return convertida;
  });
}

/** Libera manualmente una reserva (deja de descontar stock visible). */
async function liberarReservaLocal(
  id: string,
  ahora: MomentoReserva = Date.now(),
): Promise<ReservaEncargo | null> {
  const ms = momentoEnMs(ahora);
  if (!Number.isFinite(ms) || !id) return null;
  const iso = new Date(ms).toISOString();

  return db.transaction("rw", db.settings, async () => {
    const fila = await db.settings.get(CLAVE_SETTINGS_RESERVAS_ENCARGO);
    const actuales = leerReservasDeJson(fila?.value);
    const indice = actuales.findIndex((reserva) => reserva.id === id);
    if (indice < 0) return null;

    const actual = actuales[indice];
    if (!actual) return null;
    if (actual.estado === "convertida") return null;
    if (actual.estado === "liberada") return actual;

    const liberada: ReservaEncargo = {
      ...actual,
      estado: "liberada",
      liberada_en: actual.liberada_en ?? iso,
      updated_at: iso,
    };
    const siguientes = actuales.map((reserva, i) =>
      i === indice ? liberada : reserva,
    );

    await db.settings.put({
      key: CLAVE_SETTINGS_RESERVAS_ENCARGO,
      value: JSON.stringify(siguientes),
      updated_at: iso,
    });

    return liberada;
  });
}

/**
 * Hook de reservas por encargo. Devuelve las reservas locales reactivas y las
 * cuatro operaciones de ciclo de vida. `vencerReservas()` corre sola al montar
 * y periódicamente (pestaña visible) mientras el hook esté suscrito.
 */
export function useReservasEncargo(): UseReservasEncargoResultado {
  const [error, setError] = useState<string | null>(null);

  // Con timeout: si Dexie tarda o no emite, `cargando` no puede quedar en
  // `true` para siempre (la revisión de un enlace depende de este hook).
  const consultaReservas = useDexieLiveQueryWithTimeout(
    async () => {
      const fila = await db.settings.get(CLAVE_SETTINGS_RESERVAS_ENCARGO);
      return leerReservasDeJson(fila?.value);
    },
    [],
    { timeoutMs: 4_000, maxRetries: 0 },
  );
  const reservasCrudas = consultaReservas.data;

  const reservas = useMemo(() => reservasCrudas ?? [], [reservasCrudas]);
  const vigentes = useMemo(
    () => filtrarReservasVigentes(reservas),
    [reservas],
  );
  const cargando = consultaReservas.isLoading;

  const ejecutarVencimiento = useCallback(async () => {
    try {
      await vencerReservasLocal();
    } catch {
      // El vencimiento es best-effort: `estadoReserva()` ya los ignora al
      // calcular stock visible aunque no se haya podido persistir el cambio.
    }
  }, []);

  useEffect(() => {
    if (cargando || typeof window === "undefined") return;

    void ejecutarVencimiento();
    const temporizador = window.setInterval(() => {
      if (document.visibilityState === "visible") void ejecutarVencimiento();
    }, 30_000);
    const alVolver = () => {
      if (document.visibilityState === "visible") void ejecutarVencimiento();
    };
    document.addEventListener("visibilitychange", alVolver);

    return () => {
      window.clearInterval(temporizador);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [cargando, ejecutarVencimiento]);

  const crearReserva = useCallback(
    async (datos: DatosNuevaReservaEncargo): Promise<ReservaEncargo> => {
      setError(null);
      try {
        return await crearReservaLocal(datos);
      } catch (fallo) {
        setError(mensajeDeError(fallo));
        throw fallo;
      }
    },
    [],
  );

  const vencerReservas = useCallback(
    async (ahora?: MomentoReserva): Promise<ReservaEncargo[]> => {
      try {
        return await vencerReservasLocal(ahora);
      } catch (fallo) {
        setError(mensajeDeError(fallo));
        return [];
      }
    },
    [],
  );

  const convertirReserva = useCallback(
    async (
      id: string,
      ventaId?: string | null,
      ahora?: MomentoReserva,
    ): Promise<ReservaEncargo | null> => {
      try {
        return await convertirReservaLocal(id, ventaId ?? null, ahora);
      } catch (fallo) {
        setError(mensajeDeError(fallo));
        return null;
      }
    },
    [],
  );

  const liberarReserva = useCallback(
    async (
      id: string,
      ahora?: MomentoReserva,
    ): Promise<ReservaEncargo | null> => {
      try {
        return await liberarReservaLocal(id, ahora);
      } catch (fallo) {
        setError(mensajeDeError(fallo));
        return null;
      }
    },
    [],
  );

  return {
    reservas,
    vigentes,
    cargando,
    error: error ?? consultaReservas.error?.message ?? null,
    crearReserva,
    vencerReservas,
    convertirReserva,
    liberarReserva,
  };
}

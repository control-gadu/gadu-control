"use client";

import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { db, openDatabase, type LocalUserProfile } from "@/db/dexie";
import { seedDemoDataIfEmpty } from "@/db/seedLocalData";
import {
  encolarOperacion,
  intentarSincronizarEnSegundoPlano,
} from "@/db/syncEngine";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { useDbStatus } from "@/hooks/useDbStatus";
import { useDexieLiveQueryWithTimeout } from "@/hooks/useLiveQueryWithTimeout";
import {
  esAdmin,
  getAccesoActual,
  normalizarRolEfectivo,
  puedeVerContabilidad,
  type Acceso,
} from "@/lib/accesoActual";
import {
  DIAS_PREVISION,
  LAST_SYNC_KEY,
  SETTINGS_KEY,
  STOCK_BAJO_UMBRAL,
  type Settings,
} from "@/lib/constants";
import { subirPerfilNube } from "@/lib/perfilNube";
import { decodificarSettings } from "@/lib/settingsLocal";
import { getActiveUserId } from "@/lib/session";
import {
  TOLERANCIA_MONTO,
  calcularRadar,
  esPagoVigente,
  planificarPago,
  redondear2,
  saldoCuota,
  saldoNetoVenta,
  saldosNetosDeCuotas,
  saldosNetosPorCuota,
  ventaSinEfecto,
  type RadarDelDia,
} from "@/lib/domain";
import { totalNetoVenta } from "@/lib/devoluciones";
import {
  clienteAptoParaVenta,
  clientesVisibles,
  esClienteVisible,
  estamparTenencia,
  filtrarPorClientes,
  idsVisibles,
  negocioParaEscritura,
} from "@/lib/tenencia";
import { mensajeBloqueo } from "@/lib/suscripcion";
import {
  motivoSuscripcionActual,
  suscripcionBloqueada,
} from "@/lib/suscripcionActual";
import {
  DIAS_SEMANA_CORTOS,
  isISODate,
  rangoDiaLocal,
  toISODate,
  todayISO,
} from "@/lib/format";
import {
  getSupabaseClient,
  getSupabaseSession,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import type { CuotaCalculada } from "@/lib/cuotasCalculator";
import { codigoAutomatico, codigoEnUso, normalizarCodigo } from "@/lib/producto";
import { normalizarUbicacionProducto } from "@/lib/ubicacionProducto";
import {
  esProductoEnPapelera,
  filtrarProductosPapelera,
} from "@/lib/productosPapelera";
import {
  RESUMEN_PRODUCTOS_VACIO,
  resumirProductosCacheado,
  type ResumenProductosLocal,
} from "@/lib/productosResumen";
import { esUuid, normalizarEtiquetas } from "@/lib/catalogo";
import { aplicarReprogramacion, sanitizarNotaPromesa } from "@/lib/reprogramacion";
import type {
  Cliente,
  ClienteConDeuda,
  Cuota,
  FrecuenciaCuota,
  Gasto,
  GastoInput,
  MetodoPago,
  Pago,
  Producto,
  VarianteProducto,
  Venta,
  VentaConRelaciones,
  VentaItem,
  CashClosure,
  CashClosureInput,
  CashClosureCalculado,
} from "@/types/models";
import {
  gastosDelDia,
  gastosDelMes,
  totalesGastos,
  totalesPorCategoria,
  utilidadDelMes,
  validarGasto,
  type TotalesGastos,
} from "@/lib/gastos";

/**
 * Capa de datos de CrediControl.
 *
 * - Lecturas: hooks reactivos sobre Dexie (`useLiveQuery`), con `isLoading`
 *   real y `error` expuesto. Si IndexedDB queda bloqueada por otra pestaña, el
 *   loading se corta y `error` trae el mensaje en español; nunca skeleton eterno.
 * - Escrituras: operaciones atómicas en una transacción de Dexie que además
 *   encolan la sincronización. Nada escribe por fuera de acá.
 * - Dinero: los pagos parciales se acumulan y la cuota solo pasa a `pagada`
 *   cuando el saldo llega a cero (tolerancia de un centavo).
 * - Timeout y reintento: todas las queries tienen timeout de 10s con 2 reintentos.
 */

export { useDbStatus };
export type { DbStatusHook } from "@/hooks/useDbStatus";

/* -------------------------------------------------------------------------- */
/* Tipos derivados para la UI                                                  */
/* -------------------------------------------------------------------------- */

export interface VentaConRelacionesDetallada extends VentaConRelaciones {
  cliente?: Cliente;
  cuotas: Cuota[];
  items: VentaItem[];
}

export interface PagoConRelaciones extends Pago {
  cuotaNumero?: number;
  productoNombre?: string;
}

export interface ClienteConDeudaDetallado extends ClienteConDeuda {
  proxima_cuota: Cuota | null;
  fecha_proxima_cuota: string | null;
}

export interface ProductoInput {
  nombre: string;
  categoria: string;
  /** SKU/código interno (único por negocio, opcional). */
  codigo?: string | null;
  /** Descripción libre para la ficha del catálogo público (opcional). */
  descripcion?: string | null;
  /** Colores/variantes disponibles (Fase 17). */
  variantes?: VarianteProducto[];
  precio_costo: number;
  precio_venta: number;
  /** Fase 41: total del plan en cuotas. `null` o ausente = sólo contado. */
  precio_cuotas?: number | null;
  /** Fase 42: cantidad de cuotas (N). El total se guarda en `precio_cuotas`. */
  cantidad_cuotas?: number | null;
  precio_oferta?: number | null;
  etiquetas?: string[];
  guia_talles?: string | null;
  stock_actual: number;
  imagen_url?: string | null;
  /** Fase 62: galería de hasta 10 fotos (la principal en primera posición). */
  imagenes?: string[];
  /** Fase 63: semáforo interno de fotos (null = automático). */
  foto_estado?: "rojo" | "amarillo" | "verde" | null;
  foto_actualizada_en?: string | null;
}

export interface ClienteInput {
  nombre: string;
  telefono?: string | null;
  direccion?: string | null;
  notas?: string | null;
}

export type FiltroClientes = "todas" | "con-deuda" | "vencidas";

export interface PrevisionDia {
  fecha: string;
  label: string;
  monto: number;
  cuotas: number;
  esHoy: boolean;
}

export interface AdminMetrics {
  cobradoHoy: number;
  cobradoMes: number;
  cobradoMesAnterior: number;
  carteraTotal: number;
  vencidoTotal: number;
  morosidadPct: number;
  clientesConAtraso: number;
  totalClientes: number;
  valorCostoInventario: number;
  valorVentaInventario: number;
  gananciaProyectada: number;
  unidadesStock: number;
  prevision: PrevisionDia[];
  /** Fase 47: egresos (pagos a proveedores). */
  egresosHoy: number;
  egresosMes: number;
  /** Cobrado del mes menos egresos del mes. Puede ser negativo. */
  utilidadMes: number;
}

export interface SyncStatus {
  configured: boolean;
  authenticated: boolean;
  online: boolean;
  pendingCount: number;
  failedCount: number;
  /** Plan 2.5: cambios esperando que suba la venta/cliente. */
  waitingCount: number;
  lastSyncedAt: string | null;
  isLoading: boolean;
  error: string | null;
}

const ahoraISO = () => new Date().toISOString();

/* -------------------------------------------------------------------------- */
/* Pertenencia multi-tenant                                                   */
/* -------------------------------------------------------------------------- */

/**
 * uid con el que se escriben las filas.
 *
 * Manda el `userId` explícito (compatibilidad con llamadores viejos); si no,
 * el acceso real; y si todavía no se resolvió, el uid del dispositivo (que en
 * modo invitado es `local-user` y `claimLocalData` lo reclama al entrar).
 */
function userIdDeEscritura(userIdForzado?: string): string {
  return userIdForzado ?? getAccesoActual()?.userId ?? getActiveUserId();
}

/**
 * Estampa `negocio_id`, `user_id` y (en clientes) `creado_por` con el acceso
 * vigente. Sin acceso (app local sin Supabase) la fila queda como antes.
 */
function estamparEscritura<T extends object>(
  registro: T,
  userIdForzado?: string,
  extra?: { negocio_id?: string | null },
): T {
  const acceso = getAccesoActual();
  if (!acceso) return registro;

  // Si un llamador viejo fuerza otro uid, se respeta la autoría pedida.
  const efectivo: Acceso =
    userIdForzado && userIdForzado !== acceso.userId
      ? { ...acceso, userId: userIdForzado }
      : acceso;

  return estamparTenencia(registro, efectivo, extra ?? {});
}

/**
 * Fase 28: para empleadas/revendedoras el payload de productos no lleva
 * `precio_costo`. El costo real lo conserva el trigger F19 en Supabase.
 */
function productoSinCostoParaCola(producto: Producto): Record<string, unknown> {
  const acceso = getAccesoActual();
  if (!acceso || esAdmin(normalizarRolEfectivo(acceso.rol))) {
    return producto as unknown as Record<string, unknown>;
  }
  const copia = { ...producto } as unknown as Record<string, unknown>;
  delete copia.precio_costo;
  return copia;
}

const CAMPOS_PERFIL: ReadonlyArray<keyof Settings> = [
  "perfilNombre",
  "perfilEmail",
  "perfilDireccion",
  "perfilTelefono",
  "perfilFoto",
  "negocioNombre",
  "negocioTelefono",
];

/**
 * Refleja el teléfono del negocio en `negocios.telefono` de Supabase.
 *
 * El catálogo público resuelve el número desde esa columna porque la RPC
 * pública no puede leer el IndexedDB del dispositivo. Es best-effort: sin
 * Supabase configurado, sin sesión, sin rol admin o si la columna todavía no
 * existe (Fase 2.1 sin aplicar), el guardado local ya alcanza y no rompemos la
 * pantalla.
 *
 * No tocamos `negocios.nombre_negocio` ni el slug: el link público es estable y
 * lo administra la migración, no Ajustes.
 */
async function sincronizarTelefonoNegocio(telefono: string): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const acceso = getAccesoActual();
  if (!acceso?.negocioId || !esAdmin(normalizarRolEfectivo(acceso.rol))) return;

  const cliente = getSupabaseClient();
  if (!cliente) return;

  const { error } = await cliente
    .from("negocios")
    .update({ telefono: telefono.trim() || null })
    .eq("id", acceso.negocioId);

  if (error) {
    // Columna inexistente, RLS o red: la libreta local sigue igual.
    console.warn(
      "[negocio] no se pudo sincronizar el teléfono:",
      error.message,
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Lecturas                                                                    */
/* -------------------------------------------------------------------------- */

const radarVacio: RadarDelDia = {
  aCobrarHoy: 0,
  cobradoHoy: 0,
  cobradoSemana: 0,
  carteraTotal: 0,
  vencidoTotal: 0,
  vencidasCount: 0,
  clientesConAtraso: 0,
  progresoHoy: 0,
  hoy: [],
  vencidas: [],
  proximas: [],
};

function fechaLocalDeRegistro(fechaISO: string): string | null {
  try {
    const fecha = new Date(fechaISO);
    if (isNaN(fecha.getTime())) return null;
    return toISODate(fecha);
  } catch {
    return null;
  }
}

const metricsVacias: AdminMetrics = {
  cobradoHoy: 0,
  cobradoMes: 0,
  cobradoMesAnterior: 0,
  carteraTotal: 0,
  vencidoTotal: 0,
  morosidadPct: 0,
  clientesConAtraso: 0,
  totalClientes: 0,
  valorCostoInventario: 0,
  valorVentaInventario: 0,
  gananciaProyectada: 0,
  unidadesStock: 0,
  prevision: [],
  egresosHoy: 0,
  egresosMes: 0,
  utilidadMes: 0,
};

/** Radar del Día: cobros de hoy, vencidas, próximas y progreso. */
export function useRadarDelDia(): {
  radar: RadarDelDia;
  isLoading: boolean;
  error: string | null;
} {
  const dbStatus = useDbStatus();
  const { acceso, soloPropios, cargando: cargandoAcceso } = useAcceso();
  const { data: radar, isLoading, error } = useDexieLiveQueryWithTimeout<RadarDelDia>(
    async () => {
      const [cuotas, ventas, clientes, pagos, items] = await Promise.all([
        db.cuotas.toArray(),
        db.ventas.toArray(),
        db.clientes.toArray(),
        db.pagos.toArray(),
        db.venta_items.toArray(),
      ]);

      const hoy = todayISO();

      // Sin acceso resuelto (o siendo soporte) no se muestran totales: es
      // preferible un radar vacío un instante antes que filtrar mal y sumar
      // deuda de clientes que este rol no puede ver.
      if (!acceso || acceso.rol === "superadmin") {
        return calcularRadar({
          cuotas: [],
          ventas: [],
          clientes: [],
          pagos: [],
          items: [],
          hoy,
        });
      }

      // Admin y empleada ven todo el negocio, igual que antes.
      if (!soloPropios) {
        return calcularRadar({ cuotas, ventas, clientes, pagos, items, hoy });
      }

      // Revendedora: el radar solo cuenta SUS clientes (ventas, cuotas y pagos
      // de esos clientes). Los clientes de otras no existen para ella.
      const visibles = clientesVisibles(clientes, acceso);
      const idsClientes = new Set(visibles.map((cliente) => cliente.id));
      const ventaACliente = new Map(
        ventas.map((venta) => [venta.id, venta.cliente_id]),
      );
      const ventasVisibles = filtrarPorClientes(ventas, idsClientes);
      const idsVentas = new Set(ventasVisibles.map((venta) => venta.id));

      return calcularRadar({
        cuotas: filtrarPorClientes(cuotas, idsClientes, ventaACliente),
        ventas: ventasVisibles,
        clientes: visibles,
        pagos: filtrarPorClientes(pagos, idsClientes, ventaACliente),
        items: items.filter((item) => idsVentas.has(item.venta_id)),
        hoy,
      });
    },
    [
      acceso?.userId ?? null,
      acceso?.rol ?? null,
      acceso?.negocioId ?? null,
      soloPropios,
    ],
    {
      timeoutMs: 10_000,
      maxRetries: 2,
      retryDelayMs: 1_000,
    }
  );

  return {
    radar: radar ?? radarVacio,
    isLoading: isLoading || cargandoAcceso,
    error: error?.message ?? dbStatus.error,
  };
}

/** Lista de clientes con su deuda y próxima cuota, filtrá por estado. */
export function useClientes(filtro: FiltroClientes = "todas"): {
  clientes: ClienteConDeudaDetallado[];
  isLoading: boolean;
  error: string | null;
} {
  const dbStatus = useDbStatus();
  const { acceso, cargando: cargandoAcceso } = useAcceso();
  const { data: datosBase, isLoading, error } = useDexieLiveQueryWithTimeout<
    ClienteConDeudaDetallado[]
  >(
    async () => {
      const [clientes, ventas, cuotas] = await Promise.all([
        db.clientes.filter((cliente) => cliente.activo !== false).toArray(),
        db.ventas.toArray(),
        db.cuotas.toArray(),
      ]);

      // Aislamiento por negocio (y por autor para la revendedora). Sin acceso
      // resuelto la lista queda vacía: nunca mostramos clientes "por las dudas".
      const visibles = clientesVisibles(clientes, acceso);

      const hoy = todayISO();
      const ventaPorId = new Map(ventas.map((venta) => [venta.id, venta]));
      // D2: saldo neto por cuota (descuenta devoluciones parciales).
      const saldosNetos = saldosNetosDeCuotas(ventas, cuotas);
      const acumulados = new Map<
        string,
        { total: number; atrasadas: number; proxima: Cuota | null }
      >();

      for (const cuota of cuotas) {
        const venta = ventaPorId.get(cuota.venta_id);
        if (!venta || ventaSinEfecto(venta)) continue;

        const saldo = saldosNetos.get(cuota.id) ?? saldoCuota(cuota);
        if (saldo <= TOLERANCIA_MONTO) continue;

        const acumulado = acumulados.get(venta.cliente_id) ?? {
          total: 0,
          atrasadas: 0,
          proxima: null,
        };
        acumulado.total += saldo;
        if (cuota.fecha_vencimiento < hoy) acumulado.atrasadas += 1;
        if (
          !acumulado.proxima ||
          cuota.fecha_vencimiento < acumulado.proxima.fecha_vencimiento
        ) {
          acumulado.proxima = cuota;
        }
        acumulados.set(venta.cliente_id, acumulado);
      }

      const lista: ClienteConDeudaDetallado[] = visibles.map((cliente) => {
        const acumulado = acumulados.get(cliente.id);
        return {
          ...cliente,
          total_deuda: redondear2(acumulado?.total ?? 0),
          cuotas_atrasadas: acumulado?.atrasadas ?? 0,
          proxima_cuota: acumulado?.proxima ?? null,
          fecha_proxima_cuota: acumulado?.proxima?.fecha_vencimiento ?? null,
        };
      });

      return lista.sort(
        (a, b) =>
          (b.cuotas_atrasadas ?? 0) - (a.cuotas_atrasadas ?? 0) ||
          (b.total_deuda ?? 0) - (a.total_deuda ?? 0) ||
          a.nombre.localeCompare(b.nombre, "es"),
      );
    },
    [
      acceso?.userId ?? null,
      acceso?.rol ?? null,
      acceso?.negocioId ?? null,
    ],
    {
      timeoutMs: 10_000,
      maxRetries: 2,
      retryDelayMs: 1_000,
    }
  );

  // El filtro es una vista sobre la misma lectura base. Antes estaba en las
  // dependencias del live query y cada cambio de pestaña volvía a leer clientes,
  // ventas y cuotas completas.
  const clientes = useMemo(() => {
    const base = datosBase ?? [];
    if (filtro === "con-deuda") {
      return base.filter(
        (cliente) => (cliente.total_deuda ?? 0) > TOLERANCIA_MONTO,
      );
    }
    if (filtro === "vencidas") {
      return base.filter((cliente) => (cliente.cuotas_atrasadas ?? 0) > 0);
    }
    return base;
  }, [datosBase, filtro]);

  return {
    clientes,
    isLoading: isLoading || cargandoAcceso,
    error: error?.message ?? dbStatus.error,
  };
}

/**
 * Fase 4: una suscripción vencida (o activa sin saldo) frena las altas de
 * clientes y ventas. La UI muestra el modal antes; esto es la última barrera
 * (por ejemplo, un formulario ya abierto cuando venció el plan).
 */
function verificarSuscripcionParaAlta(): void {
  if (!suscripcionBloqueada()) return;
  throw new Error(mensajeBloqueo(motivoSuscripcionActual() ?? "ok"));
}

/** Resultado "no hay nada que mostrar" de la ficha de cliente. */
function detalleClienteVacio(): {
  cliente: Cliente | null;
  ventas: VentaConRelacionesDetallada[];
  pagos: PagoConRelaciones[];
  deudaTotal: number;
  totalComprado: number;
  cuotasVencidas: number;
  notFound: boolean;
} {
  return {
    cliente: null,
    ventas: [],
    pagos: [],
    deudaTotal: 0,
    totalComprado: 0,
    cuotasVencidas: 0,
    notFound: true,
  };
}

/** Ficha completa de un cliente: ventas, cuotas, pagos y deuda. */
export function useClienteDetalle(id: string | null | undefined): {
  cliente: Cliente | null;
  ventas: VentaConRelacionesDetallada[];
  pagos: PagoConRelaciones[];
  deudaTotal: number;
  totalComprado: number;
  cuotasVencidas: number;
  isLoading: boolean;
  notFound: boolean;
  error: string | null;
} {
  const dbStatus = useDbStatus();
  const { acceso } = useAcceso();
  const { data: datos, isLoading, error } = useDexieLiveQueryWithTimeout<{
    cliente: Cliente | null;
    ventas: VentaConRelacionesDetallada[];
    pagos: PagoConRelaciones[];
    deudaTotal: number;
    totalComprado: number;
    cuotasVencidas: number;
    notFound: boolean;
  }>(
    async () => {
      if (!id) return detalleClienteVacio();

      const cliente = await db.clientes.get(id);
      if (!cliente) return detalleClienteVacio();

      // Guarda local además de RLS: la revendedora no puede abrir por URL un
      // cliente que no cargó ella (ni nadie un cliente de otro negocio).
      if (acceso && !esClienteVisible(cliente, acceso)) {
        return detalleClienteVacio();
      }

      const ventasCrudas = await db.ventas
        .where("cliente_id")
        .equals(id)
        .toArray();
      const ventaIds = ventasCrudas.map((venta) => venta.id);

      const [cuotas, items, pagosCrudos]: [Cuota[], VentaItem[], Pago[]] =
        ventaIds.length > 0
          ? await Promise.all([
              db.cuotas.where("venta_id").anyOf(ventaIds).toArray(),
              db.venta_items.where("venta_id").anyOf(ventaIds).toArray(),
              db.pagos.where("venta_id").anyOf(ventaIds).toArray(),
            ])
          : [[], [], []];

      const ventaPorId = new Map(ventasCrudas.map((venta) => [venta.id, venta]));
      const cuotasPorVenta = new Map<string, Cuota[]>();
      for (const cuota of cuotas) {
        const lista = cuotasPorVenta.get(cuota.venta_id) ?? [];
        lista.push(cuota);
        cuotasPorVenta.set(cuota.venta_id, lista);
      }
      const itemsPorVenta = new Map<string, VentaItem[]>();
      for (const item of items) {
        const lista = itemsPorVenta.get(item.venta_id) ?? [];
        lista.push(item);
        itemsPorVenta.set(item.venta_id, lista);
      }

      const hoy = todayISO();
      let deudaTotal = 0;
      let totalComprado = 0;
      let cuotasVencidas = 0;

      const ventas: VentaConRelacionesDetallada[] = ventasCrudas
        .map((venta) => ({
          ...venta,
          cliente,
          cuotas: (cuotasPorVenta.get(venta.id) ?? []).sort(
            (a, b) => a.numero_cuota - b.numero_cuota,
          ),
          items: itemsPorVenta.get(venta.id) ?? [],
        }))
        .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));

      for (const venta of ventas) {
        if (ventaSinEfecto(venta)) continue;
        totalComprado += totalNetoVenta(venta);
        // D2: la deuda de la venta es la de sus cuotas ya netas de devolución.
        const saldosNetos = saldosNetosPorCuota(venta, venta.cuotas);
        for (const cuota of venta.cuotas) {
          const saldo = saldosNetos.get(cuota.id) ?? 0;
          if (saldo <= TOLERANCIA_MONTO) continue;
          deudaTotal += saldo;
          if (cuota.fecha_vencimiento < hoy) cuotasVencidas += 1;
        }
      }

      const cuotaPorId = new Map(cuotas.map((cuota) => [cuota.id, cuota]));
      const pagos: PagoConRelaciones[] = pagosCrudos
        .map((pago) => {
          const cuota = cuotaPorId.get(pago.cuota_id);
          const venta = ventaPorId.get(pago.venta_id);
          const itemsVenta = itemsPorVenta.get(pago.venta_id) ?? [];
          return {
            ...pago,
            cuotaNumero: cuota?.numero_cuota,
            productoNombre:
              itemsVenta[0]?.nombre_producto ?? venta?.notas ?? undefined,
          };
        })
        .sort((a, b) => (a.fecha_pago < b.fecha_pago ? 1 : -1));

      return {
        cliente,
        ventas,
        pagos,
        deudaTotal: redondear2(deudaTotal),
        totalComprado: redondear2(totalComprado),
        cuotasVencidas,
        notFound: false,
      };
    },
    [
      id,
      acceso?.userId ?? null,
      acceso?.rol ?? null,
      acceso?.negocioId ?? null,
    ],
    {
      timeoutMs: 10_000,
      maxRetries: 2,
      retryDelayMs: 1_000,
    }
  );

  return {
    cliente: datos?.cliente ?? null,
    ventas: datos?.ventas ?? [],
    pagos: datos?.pagos ?? [],
    deudaTotal: datos?.deudaTotal ?? 0,
    totalComprado: datos?.totalComprado ?? 0,
    cuotasVencidas: datos?.cuotasVencidas ?? 0,
    isLoading: isLoading,
    notFound: datos?.notFound ?? false,
    error: error?.message ?? dbStatus.error,
  };
}

/* -------------------------------------------------------------------------- */
/* Catálogo y ventas                                                          */
/* -------------------------------------------------------------------------- */

export interface CodigoProductoSku {
  id: string;
  codigo: string | null;
}

/**
 * Productos que ya usan un SKU, comparando sin distinguir mayúsculas (la
 * misma regla que `codigoEnUso`). Usa el índice `codigo` de Dexie (v6) para
 * no leer toda la tabla al crear o actualizar un producto.
 */
async function productosConCodigoSku(codigo: string): Promise<Producto[]> {
  const normalizado = normalizarCodigo(codigo);
  if (!normalizado) return [];
  return db.productos.where("codigo").equalsIgnoreCase(normalizado).toArray();
}

/**
 * Códigos SKU existentes para que `codigoAutomatico` elija uno libre.
 * Recorre sólo las claves del índice `codigo` (sin traer las filas completas).
 */
async function codigosSkuIndexados(): Promise<Array<{ codigo: string | null }>> {
  const codigos: Array<{ codigo: string | null }> = [];
  await db.productos.orderBy("codigo").eachKey((clave) => {
    if (typeof clave === "string" && clave.trim()) {
      codigos.push({ codigo: clave });
    }
  });
  return codigos;
}

/**
 * Códigos de TODOS los productos del negocio para generar/validar SKU.
 *
 * No usa `useProductos()` porque ese hook excluye inactivos y pausados por
 * plan. El índice único de `productos` sí los incluye, así que el generador
 * debe verlos para no sugerir un código que después el guardado rechaza.
 *
 * Devuelve sólo `{ id, codigo }`: no expone costos ni otros datos sensibles.
 * Incluye activos, pausados, inactivos y ocultos.
 */
export function useCodigosProductoSku(): CodigoProductoSku[] {
  const { negocioId } = useAcceso();

  const filas = useLiveQuery(async () => {
    const productos = await db.productos.toArray();
    return productos
      .filter(
        (producto) =>
          !negocioId ||
          !producto.negocio_id ||
          producto.negocio_id === negocioId,
      )
      .map((producto) => ({
        id: producto.id,
        codigo: producto.codigo ?? null,
      }));
  }, [negocioId]);

  return filas ?? [];
}

/** Catálogo activo, con alertas de stock y valorización. */
export function useProductos(): {
  productos: Producto[];
  isLoading: boolean;
  lowStockCount: number;
  valorInventario: number;
  valorVentaInventario: number;
  error: string | null;
} {
  // Fase 175: `verPrecioCosto` incluye a la dueña y al gestor_catalogo que la
  // dueña habilitó. Sin permiso, el resumidor enmascara el costo a 0.
  const { verPrecioCosto } = useAcceso();
  const dbStatus = useDbStatus();
  const { data: datos, isLoading, error } =
    useDexieLiveQueryWithTimeout<ResumenProductosLocal>(
      async () => {
        const productos = await db.productos.toArray();
        // El resumidor cachea por contenido: si la lectura (reactiva o de
        // respaldo) trae los mismos productos, devuelve la MISMA referencia
        // sin volver a ordenar ni sumar.
        return resumirProductosCacheado(
          productos,
          verPrecioCosto,
          STOCK_BAJO_UMBRAL,
        );
      },
      [verPrecioCosto],
      {
        timeoutMs: 10_000,
        maxRetries: 2,
        retryDelayMs: 1_000,
      }
    );

  const resumen = datos ?? RESUMEN_PRODUCTOS_VACIO;

  return {
    productos: resumen.productos,
    isLoading: isLoading,
    lowStockCount: resumen.lowStockCount,
    valorInventario: resumen.valorInventario,
    valorVentaInventario: resumen.valorVentaInventario,
    error: error?.message ?? dbStatus.error,
  };
}

/**
 * Productos en la papelera, solo para dueña/admin.
 *
 * No usa `useProductos()`: ese hook excluye inactivos, que son justamente los
 * que hay que recuperar. Tampoco incluye los pausados por plan, que tienen su
 * propia pantalla. Devuelve [] para empleadas/revendedoras para no exponer
 * productos ni costos de la papelera.
 */
export function useProductosPapelera(): {
  productos: Producto[];
  isLoading: boolean;
  error: string | null;
} {
  const { esAdmin: esAdminActual, negocioId } = useAcceso();
  const dbStatus = useDbStatus();

  const { data, isLoading, error } = useDexieLiveQueryWithTimeout<Producto[]>(
    async () => {
      if (!esAdminActual) return [];
      const productos = await db.productos.toArray();
      const delNegocio = productos.filter(
        (producto) =>
          !negocioId ||
          !producto.negocio_id ||
          producto.negocio_id === negocioId,
      );
      return filtrarProductosPapelera(delNegocio).sort((a, b) =>
        a.nombre.localeCompare(b.nombre, "es"),
      );
    },
    [esAdminActual, negocioId],
    {
      timeoutMs: 10_000,
      maxRetries: 2,
      retryDelayMs: 1_000,
    },
  );

  return {
    productos: data ?? [],
    isLoading,
    error: error?.message ?? dbStatus.error,
  };
}

/** Historial completo de ventas con cliente, cuotas e ítems resueltos. */
export function useVentas(): {
  ventas: VentaConRelacionesDetallada[];
  isLoading: boolean;
  error: string | null;
} {
  const dbStatus = useDbStatus();
  const { acceso, soloPropios, cargando: cargandoAcceso } = useAcceso();
  const { data: datos, isLoading, error } = useDexieLiveQueryWithTimeout<
    VentaConRelacionesDetallada[]
  >(
    async () => {
      const [ventas, clientes, cuotas, items] = await Promise.all([
        db.ventas.toArray(),
        db.clientes.toArray(),
        db.cuotas.toArray(),
        db.venta_items.toArray(),
      ]);

      // Sin acceso no se muestra nada (misma regla que la lista de clientes).
      if (!acceso || acceso.rol === "superadmin") return [];

      // La revendedora solo ve ventas de sus clientes; admin y empleada ven
      // todo el negocio igual que antes, con el cliente resuelto.
      const ventasVisibles = soloPropios
        ? filtrarPorClientes(ventas, idsVisibles(clientes, acceso))
        : ventas;

      const clientePorId = new Map(clientes.map((cliente) => [cliente.id, cliente]));
      const cuotasPorVenta = new Map<string, Cuota[]>();
      for (const cuota of cuotas) {
        const lista = cuotasPorVenta.get(cuota.venta_id) ?? [];
        lista.push(cuota);
        cuotasPorVenta.set(cuota.venta_id, lista);
      }
      const itemsPorVenta = new Map<string, VentaItem[]>();
      for (const item of items) {
        const lista = itemsPorVenta.get(item.venta_id) ?? [];
        lista.push(item);
        itemsPorVenta.set(item.venta_id, lista);
      }

      return ventasVisibles
        .map((venta) => ({
          ...venta,
          cliente: clientePorId.get(venta.cliente_id),
          cuotas: (cuotasPorVenta.get(venta.id) ?? []).sort(
            (a, b) => a.numero_cuota - b.numero_cuota,
          ),
          items: itemsPorVenta.get(venta.id) ?? [],
        }))
        .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    },
    [
      acceso?.userId ?? null,
      acceso?.rol ?? null,
      acceso?.negocioId ?? null,
      soloPropios,
    ],
    {
      timeoutMs: 10_000,
      maxRetries: 2,
      retryDelayMs: 1_000,
    }
  );

  return {
    ventas: datos ?? [],
    isLoading: isLoading || cargandoAcceso,
    error: error?.message ?? dbStatus.error,
  };
}

/** Métricas del Balance: caja, cartera, mora, inventario y previsión 7 días. */
export function useAdminMetrics(): {
  metrics: AdminMetrics;
  isLoading: boolean;
  error: string | null;
} {
  const dbStatus = useDbStatus();
  const { data: metrics, isLoading, error } = useDexieLiveQueryWithTimeout<AdminMetrics>(
    async () => {
      const ahora = new Date();
      const hoy = todayISO();
      const prefijoMes = hoy.slice(0, 7);
      const mesAnterior = new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1);
      const prefijoMesAnterior = `${mesAnterior.getFullYear()}-${String(
        mesAnterior.getMonth() + 1,
      ).padStart(2, "0")}`;

      const [pagos, cuotas, ventas, clientes, productos, gastos] = await Promise.all([
        db.pagos.toArray(),
        db.cuotas.toArray(),
        db.ventas.toArray(),
        db.clientes.filter((cliente) => cliente.activo !== false).toArray(),
        db.productos.filter((producto) => producto.activo !== false).toArray(),
        db.gastos.filter((gasto) => gasto.activo !== false).toArray(),
      ]);

      let cobradoHoy = 0;
      let cobradoMes = 0;
      let cobradoMesAnterior = 0;

      for (const pago of pagos) {
        // Los pagos anulados no cuentan como cobrado en ningún período.
        if (!esPagoVigente(pago)) continue;
        const fecha = fechaLocalDeRegistro(pago.fecha_pago);
        if (!fecha) continue;
        if (fecha === hoy) cobradoHoy += pago.monto;
        const prefijo = fecha.slice(0, 7);
        if (prefijo === prefijoMes) cobradoMes += pago.monto;
        else if (prefijo === prefijoMesAnterior) cobradoMesAnterior += pago.monto;
      }

      const ventaPorId = new Map(ventas.map((venta) => [venta.id, venta]));
      // D2: cartera, mora y previsión leen el saldo neto de devoluciones.
      const saldosNetos = saldosNetosDeCuotas(ventas, cuotas);
      const clientesActivos = new Set(clientes.map((cliente) => cliente.id));
      let carteraTotal = 0;
      let vencidoTotal = 0;
      const clientesAtrasados = new Set<string>();

      for (const cuota of cuotas) {
        const venta = ventaPorId.get(cuota.venta_id);
        if (!venta || ventaSinEfecto(venta)) continue;
        const saldo = saldosNetos.get(cuota.id) ?? saldoCuota(cuota);
        if (saldo <= TOLERANCIA_MONTO) continue;
        carteraTotal += saldo;
        if (cuota.fecha_vencimiento < hoy) {
          vencidoTotal += saldo;
          if (clientesActivos.has(venta.cliente_id)) {
            clientesAtrasados.add(venta.cliente_id);
          }
        }
      }

      let valorCostoInventario = 0;
      let valorVentaInventario = 0;
      let unidadesStock = 0;
      for (const producto of productos) {
        valorCostoInventario += producto.precio_costo * producto.stock_actual;
        valorVentaInventario += producto.precio_venta * producto.stock_actual;
        unidadesStock += producto.stock_actual;
      }

      const totalClientes = clientes.length;
      const clientesConAtraso = clientesAtrasados.size;
      const morosidadPct =
        totalClientes > 0
          ? Math.round((clientesConAtraso / totalClientes) * 100)
          : 0;

      // Fase 47: egresos del día y del mes (los desactivados no cuentan).
      // D3: los reintegros de devolución son gastos activos con categoría
      // "reintegros": entran acá (utilidadMes) igual que en la caja del día.
      let egresosHoy = 0;
      let egresosMes = 0;
      for (const gasto of gastos) {
        const monto = Number(gasto.monto);
        if (!Number.isFinite(monto) || monto <= 0) continue;
        const fecha = String(gasto.fecha ?? "");
        if (fecha === hoy) egresosHoy += monto;
        if (fecha.slice(0, 7) === prefijoMes) egresosMes += monto;
      }

      const prevision: PrevisionDia[] = [];
      for (let indice = 0; indice < DIAS_PREVISION; indice += 1) {
        const fechaDia = new Date(
          ahora.getFullYear(),
          ahora.getMonth(),
          ahora.getDate() + indice,
        );
        const fecha = toISODate(fechaDia);
        let monto = 0;
        let cantidad = 0;

        for (const cuota of cuotas) {
          const venta = ventaPorId.get(cuota.venta_id);
          if (ventaSinEfecto(venta)) continue;
          if (cuota.fecha_vencimiento !== fecha) continue;
          const saldo = saldosNetos.get(cuota.id) ?? saldoCuota(cuota);
          if (saldo <= TOLERANCIA_MONTO) continue;
          monto += saldo;
          cantidad += 1;
        }

        prevision.push({
          fecha,
          label:
            indice === 0
              ? "Hoy"
              : indice === 1
              ? "Mañana"
              : `${DIAS_SEMANA_CORTOS[fechaDia.getDay()]} ${fechaDia.getDate()}`,
          monto: redondear2(monto),
          cuotas: cantidad,
          esHoy: indice === 0,
        });
      }

      return {
        cobradoHoy: redondear2(cobradoHoy),
        cobradoMes: redondear2(cobradoMes),
        cobradoMesAnterior: redondear2(cobradoMesAnterior),
        carteraTotal: redondear2(carteraTotal),
        vencidoTotal: redondear2(vencidoTotal),
        morosidadPct,
        clientesConAtraso,
        totalClientes,
        valorCostoInventario: redondear2(valorCostoInventario),
        valorVentaInventario: redondear2(valorVentaInventario),
        gananciaProyectada: redondear2(
          valorVentaInventario - valorCostoInventario,
        ),
        unidadesStock,
        prevision,
        egresosHoy: redondear2(egresosHoy),
        egresosMes: redondear2(egresosMes),
        utilidadMes: utilidadDelMes(cobradoMes, egresosMes),
      } satisfies AdminMetrics;
    },
    [],
    {
      timeoutMs: 15_000,
      maxRetries: 2,
      retryDelayMs: 1_000,
    }
  );

  return {
    metrics: metrics ?? metricsVacias,
    isLoading: isLoading,
    error: error?.message ?? dbStatus.error,
  };
}

export interface UseSettingsOptions {
  /** Tiempo máximo de espera de la lectura local. Por defecto, 10 s. */
  timeoutMs?: number;
  /** Reintentos de la lectura. Por defecto, 2. El recibo usa 0. */
  maxRetries?: number;
}

/** Ajustes persistidos (negocio, plantillas de WhatsApp y tema). */
export function useSettings(options: UseSettingsOptions = {}): {
  settings: Settings;
  updateSettings: (parcial: Partial<Settings>) => Promise<Settings>;
  isLoading: boolean;
  error: string | null;
} {
  const dbStatus = useDbStatus();
  const {
    data: fila,
    isLoading,
    error: errorLectura,
  } = useDexieLiveQueryWithTimeout(
    async () => (await db.settings.get(SETTINGS_KEY)) ?? null,
    [],
    {
      timeoutMs: options.timeoutMs ?? 10_000,
      maxRetries: options.maxRetries ?? 2,
      retryDelayMs: 1_000,
    },
  );

  const settings = decodificarSettings(fila?.value);

  const updateSettings = async (
    parcial: Partial<Settings>,
  ): Promise<Settings> => {
    await openDatabase();
    const actual = decodificarSettings(
      (await db.settings.get(SETTINGS_KEY))?.value,
    );
    const tocaPerfil = CAMPOS_PERFIL.some((campo) => campo in parcial);
    const tocaNegocio = "negocioTelefono" in parcial || "negocioNombre" in parcial;
    const siguiente: Settings = {
      ...actual,
      ...parcial,
      ...(tocaPerfil ? { perfilActualizadoEn: ahoraISO() } : {}),
    };
    await db.settings.put({
      key: SETTINGS_KEY,
      value: JSON.stringify(siguiente),
      updated_at: ahoraISO(),
    });
    if (tocaPerfil) {
      // La nube es opcional: si falla o no hay sesión, el guardado local vale.
      void subirPerfilNube(siguiente).catch(() => undefined);
    }
    if (tocaNegocio) {
      // El catálogo público lee el número de `negocios.telefono`, no de los
      // ajustes locales: lo empujamos para que WhatsApp use el correcto.
      void sincronizarTelefonoNegocio(siguiente.negocioTelefono).catch(
        () => undefined,
      );
    }
    return siguiente;
  };

  return {
    settings,
    updateSettings,
    isLoading: isLoading && !dbStatus.error,
    error: errorLectura?.message ?? dbStatus.error,
  };
}

/** Estado del sincronizado para Admin (cola real, conexión y sesión). */
export function useSyncStatus(): SyncStatus {
  const dbStatus = useDbStatus();
  const cola = useLiveQuery(async () => {
    const items = await db.sync_queue.toArray();
    return {
      pendingCount: items.filter(
        (item) => item.status === "pending" || item.status === "syncing",
      ).length,
      failedCount: items.filter((item) => item.status === "failed").length,
      waitingCount: items.filter(
        (item) =>
          item.status === "pending" &&
          String(item.errorMessage ?? "").startsWith("Esperando"),
      ).length,
    };
  }, []);

  const ultima = useLiveQuery(
    async () => (await db.settings.get(LAST_SYNC_KEY))?.value ?? null,
    [],
  );

  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [sesion, setSesion] = useState<{
    cargando: boolean;
    autenticado: boolean;
  }>({ cargando: true, autenticado: false });

  useEffect(() => {
    const actualizarConexion = () => setOnline(navigator.onLine);
    window.addEventListener("online", actualizarConexion);
    window.addEventListener("offline", actualizarConexion);

    let activo = true;
    getSupabaseSession()
      .then((session) => {
        if (activo) {
          setSesion({ cargando: false, autenticado: Boolean(session?.user) });
        }
      })
      .catch(() => {
        if (activo) setSesion({ cargando: false, autenticado: false });
      });

    return () => {
      activo = false;
      window.removeEventListener("online", actualizarConexion);
      window.removeEventListener("offline", actualizarConexion);
    };
  }, []);

  return {
    configured: isSupabaseConfigured(),
    authenticated: sesion.autenticado,
    online,
    pendingCount: cola?.pendingCount ?? 0,
    failedCount: cola?.failedCount ?? 0,
    waitingCount: cola?.waitingCount ?? 0,
    lastSyncedAt: ultima ?? null,
    isLoading: (cola === undefined || sesion.cargando) && !dbStatus.error,
    error: dbStatus.error,
  };
}

/**
 * @deprecated Usá `useSettings`. Se mantiene para no romper pantallas viejas.
 */
export function useBusinessProfile(): {
  profile: LocalUserProfile;
  updateProfile: (datos: Partial<LocalUserProfile>) => Promise<LocalUserProfile>;
  isLoading: boolean;
  error: string | null;
} {
  const { settings, updateSettings, isLoading, error } = useSettings();

  const profile: LocalUserProfile = {
    id: "local-profile",
    email: "",
    nombre: settings.negocioNombre,
    negocio_nombre: settings.negocioNombre,
    telefono: settings.negocioTelefono,
  };

  const updateProfile = async (
    datos: Partial<LocalUserProfile>,
  ): Promise<LocalUserProfile> => {
    const siguiente = await updateSettings({
      negocioNombre:
        datos.negocio_nombre ?? datos.nombre ?? settings.negocioNombre,
      negocioTelefono: datos.telefono ?? settings.negocioTelefono,
    });
    return {
      ...profile,
      nombre: siguiente.negocioNombre,
      negocio_nombre: siguiente.negocioNombre,
      telefono: siguiente.negocioTelefono,
    };
  };

  return { profile, updateProfile, isLoading, error };
}

/* -------------------------------------------------------------------------- */
/* Mutaciones atómicas                                                         */
/* -------------------------------------------------------------------------- */

export function crearClienteLocal(
  clienteData: ClienteInput,
  userId?: string,
) {
  verificarSuscripcionParaAlta();

  return db.transaction("rw", [db.clientes, db.sync_queue], async () => {
    const ahora = new Date().toISOString();
    const uid = userIdDeEscritura(userId);

    const base: Cliente = {
      id: crypto.randomUUID(),
      user_id: uid,
      creado_por: uid,
      nombre: clienteData.nombre.trim(),
      telefono: clienteData.telefono?.trim() || null,
      direccion: clienteData.direccion?.trim() || null,
      notas: clienteData.notas?.trim() || null,
      activo: true,
      created_at: ahora,
      updated_at: ahora,
    };

    // Estampa el negocio del acceso (y conserva el autor del alta).
    const nuevoCliente = estamparEscritura(base, userId);
    await db.clientes.put(nuevoCliente);
    await encolarOperacion("clientes", "INSERT", nuevoCliente.id, nuevoCliente);
    intentarSincronizarEnSegundoPlano();
    return nuevoCliente;
  });
}

export function crearProductoLocal(
  productoData: ProductoInput,
  userId?: string,
) {
  return db.transaction("rw", [db.productos, db.sync_queue], async () => {
    const ahora = new Date().toISOString();
    const uid = userIdDeEscritura(userId);
    let codigo = normalizarCodigo(productoData.codigo);
    if (codigo) {
      const existentes = await productosConCodigoSku(codigo);
      if (codigoEnUso(existentes, codigo)) {
        throw new Error(`El código ${codigo} ya lo usa otro producto.`);
      }
    } else {
      // F3: sin SKU se genera uno único para no duplicar códigos en silencio.
      codigo = codigoAutomatico(
        productoData.nombre,
        productoData.categoria,
        await codigosSkuIndexados(),
      );
    }

    const base: Producto = {
      id: crypto.randomUUID(),
      user_id: uid,
      nombre: productoData.nombre.trim(),
      categoria: productoData.categoria,
      codigo,
      // Opcional para el catálogo público; Dexie guarda el campo sin migrar.
      descripcion: productoData.descripcion?.trim() || null,
      variantes: productoData.variantes ?? [],
      etiquetas: productoData.etiquetas ?? [],
      precio_oferta: productoData.precio_oferta ?? null,
      guia_talles: productoData.guia_talles?.trim() || null,
      precio_costo: productoData.precio_costo,
      precio_venta: productoData.precio_venta,
      precio_cuotas: productoData.precio_cuotas ?? null,
      cantidad_cuotas: productoData.cantidad_cuotas ?? null,
      stock_actual: productoData.stock_actual,
      imagen_url: productoData.imagen_url ?? null,
      imagenes: productoData.imagenes ?? [],
      foto_estado: productoData.foto_estado ?? null,
      foto_actualizada_en: productoData.foto_actualizada_en ?? null,
      activo: true,
      created_at: ahora,
      updated_at: ahora,
    };

    const nuevoProducto = estamparEscritura(base, userId);
    await db.productos.put(nuevoProducto);
    await encolarOperacion(
    "productos",
    "INSERT",
    nuevoProducto.id,
    productoSinCostoParaCola(nuevoProducto),
  );
    intentarSincronizarEnSegundoPlano();
    return nuevoProducto;
  });
}

export async function actualizarProductoLocal(
  productoId: string,
  datos: ProductoInput,
) {
  return db.transaction("rw", [db.productos, db.sync_queue], async () => {
    const actual = await db.productos.get(productoId);
    if (!actual) throw new Error("Producto no encontrado.");
    const acceso = getAccesoActual();
    const conservarCosto =
      acceso !== null && !esAdmin(normalizarRolEfectivo(acceso.rol));
    const codigo = normalizarCodigo(datos.codigo);
    if (codigo) {
      const existentes = await productosConCodigoSku(codigo);
      if (codigoEnUso(existentes, codigo, productoId)) {
        throw new Error(`El código ${codigo} ya lo usa otro producto.`);
      }
    }
    const actualizado: Producto = {
      ...actual,
      nombre: datos.nombre.trim(),
      categoria: datos.categoria,
      codigo,
      descripcion: datos.descripcion?.trim() || null,
      variantes: datos.variantes ?? actual.variantes ?? [],
      etiquetas: datos.etiquetas ?? [],
      precio_oferta: datos.precio_oferta ?? null,
      guia_talles: datos.guia_talles?.trim() || null,
      precio_costo: conservarCosto ? actual.precio_costo : datos.precio_costo,
      precio_venta: datos.precio_venta,
      // `undefined` = el formulario no tocó el campo (se conserva); `null` lo limpia.
      precio_cuotas:
        datos.precio_cuotas === undefined
          ? (actual.precio_cuotas ?? null)
          : datos.precio_cuotas,
      cantidad_cuotas:
        datos.cantidad_cuotas === undefined
          ? (actual.cantidad_cuotas ?? null)
          : datos.cantidad_cuotas,
      stock_actual: datos.stock_actual,
      imagen_url: datos.imagen_url ?? (datos.imagenes?.[0] ?? null),
      imagenes: datos.imagenes ?? actual.imagenes ?? [],
      foto_estado:
        datos.foto_estado === undefined
          ? (actual.foto_estado ?? null)
          : datos.foto_estado,
      foto_actualizada_en:
        datos.foto_actualizada_en === undefined
          ? (actual.foto_actualizada_en ?? null)
          : datos.foto_actualizada_en,
      updated_at: new Date().toISOString(),
    };
    await db.productos.put(actualizado);
    await encolarOperacion(
    "productos",
    "UPDATE",
    productoId,
    productoSinCostoParaCola(actualizado),
  );
    intentarSincronizarEnSegundoPlano();
    return actualizado;
  });
}

/**
 * Actualiza sólo las etiquetas comerciales de un producto.
 *
 * Se usa en el selector de "Nuevos" de la dueña. No toca stock, precios, costo,
 * fotos ni ventas; conserva el resto de las etiquetas (oferta, más vendido,
 * etiquetas libres) y encola un UPDATE normal.
 */
export async function actualizarEtiquetasProductoLocal(
  productoId: string,
  etiquetas: readonly string[],
) {
  return db.transaction("rw", [db.productos, db.sync_queue], async () => {
    const actual = await db.productos.get(productoId);
    if (!actual) throw new Error("Producto no encontrado.");

    const actualizado: Producto = {
      ...actual,
      etiquetas: normalizarEtiquetas(etiquetas),
      updated_at: new Date().toISOString(),
    };
    await db.productos.put(actualizado);
    await encolarOperacion(
      "productos",
      "UPDATE",
      productoId,
      productoSinCostoParaCola(actualizado),
    );
    intentarSincronizarEnSegundoPlano();
    return actualizado;
  });
}

/**
 * Fase 56: oculta o vuelve a mostrar un producto en el catálogo público.
 *
 * `ocultoHasta` es `YYYY-MM-DD` (null = indefinido). No toca stock, precios ni
 * ventas: solo la visibilidad pública.
 */
export async function actualizarVisibilidadProducto(
  productoId: string,
  oculto: boolean,
  ocultoHasta: string | null,
): Promise<Producto> {
  return db.transaction("rw", [db.productos, db.sync_queue], async () => {
    const actual = await db.productos.get(productoId);
    if (!actual) throw new Error("Producto no encontrado.");

    const hasta =
      oculto && typeof ocultoHasta === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ocultoHasta)
        ? ocultoHasta
        : null;

    const actualizado: Producto = {
      ...actual,
      oculto,
      oculto_hasta: oculto ? hasta : null,
      updated_at: new Date().toISOString(),
    };

    await db.productos.put(actualizado);
    await encolarOperacion(
      "productos",
      "UPDATE",
      productoId,
      productoSinCostoParaCola(actualizado),
    );
    intentarSincronizarEnSegundoPlano();
    return actualizado;
  });
}

/**
 * R4-B2: actualiza sólo la ubicación/almacén interno de un producto.
 *
 * No modifica stock, precios, costo, fotos ni el resto de los campos. Usa un
 * updater dedicado para no depender de los formularios viejos (que no mandan
 * `ubicacion` y podrían pisarla con `undefined`); acá `undefined`, vacío o
 * `null` se guardan como `null`. Normaliza `trim` y corta a ~80 caracteres.
 * Encola el UPDATE normal para que lo propague el sync.
 */
export async function actualizarUbicacionProductoLocal(
  productoId: string,
  ubicacion: string | null | undefined,
): Promise<Producto> {
  return db.transaction("rw", [db.productos, db.sync_queue], async () => {
    const actual = await db.productos.get(productoId);
    if (!actual) throw new Error("Producto no encontrado.");

    const actualizado: Producto = {
      ...actual,
      ubicacion: normalizarUbicacionProducto(ubicacion),
      updated_at: new Date().toISOString(),
    };

    await db.productos.put(actualizado);
    await encolarOperacion(
      "productos",
      "UPDATE",
      productoId,
      productoSinCostoParaCola(actualizado),
    );
    intentarSincronizarEnSegundoPlano();
    return actualizado;
  });
}

export async function crearVentaACreditoLocal(params: {
  clienteId: string;
  items: Array<{
    /** `null` para operaciones sin producto (préstamo de dinero). */
    productoId: string | null;
    nombreProducto: string;
    cantidad: number;
    precioUnitario: number;
  }>;
  frecuencia: FrecuenciaCuota;
  cuotas: CuotaCalculada[];
  notas?: string | null;
  /** Fase 55: miembro que compartió el link (`?ref=`) que originó la venta. */
  origenRef?: string | null;
  /** P1.6: quién atendió, separado del link y sin comisión. */
  atendioId?: string | null;
  userId?: string;
}) {
  verificarSuscripcionParaAlta();

  const userId = userIdDeEscritura(params.userId);
  const total = params.cuotas.reduce((sum, c) => sum + c.monto, 0);
  // Fase 55/59 (A2/P1): el UUID del link se conserva aunque no haya red.
  // La validación de que sea un miembro activo queda del lado SQL: si el ref
  // es viejo o inválido, `ventas_validar_origen_ref()` lo degrada a NULL para
  // que la venta no quede `failed` en el sync. No se pierde la atribución de
  // un link válido cargado offline.
  const origenRef = esUuid(params.origenRef)
    ? params.origenRef!.trim()
    : null;
  const atendioId = esUuid(params.atendioId)
    ? params.atendioId!.trim()
    : null;
  if (params.items.length === 0) {
    throw new Error("La operación necesita al menos un concepto.");
  }

  const resultado = await db.transaction(
    "rw",
    [
      db.clientes,
      db.ventas,
      db.venta_items,
      db.cuotas,
      db.productos,
      db.sync_queue,
    ],
    async () => {
      const ahora = new Date().toISOString();
      const ventaId = crypto.randomUUID();
      const notas =
        params.notas ??
        params.items
          .map((item) => `${item.nombreProducto} (${item.cantidad} unid)`)
          .join(", ");

      // Las filas hijas heredan el negocio del padre (cliente/venta). Si el
      // cliente es viejo y no tiene negocio, manda el del acceso.
      const acceso = getAccesoActual();
      const cliente = await db.clientes.get(params.clienteId);
      // Plan 2.5b: no crear ventas que después no van a poder subir.
      const apto = clienteAptoParaVenta(cliente, acceso);
      if (!apto.ok) throw new Error(apto.mensaje);

      const negocioId = negocioParaEscritura(acceso, cliente);
      const tenenciaHija = negocioId ? { negocio_id: negocioId } : undefined;

      const venta = estamparEscritura(
        {
          id: ventaId,
          user_id: userId,
          creado_por: userId,
          cliente_id: params.clienteId,
          fecha: ahora,
          total,
          tipo_pago: "credito",
          frecuencia_cuotas: params.frecuencia,
          cantidad_cuotas: params.cuotas.length,
          estado: "activa",
          notas,
          origen_ref: origenRef,
          atendio_id: atendioId,
          created_at: ahora,
          updated_at: ahora,
        } satisfies Venta,
        params.userId,
        tenenciaHija,
      );
      await db.ventas.put(venta);

      const ventaItems: VentaItem[] = params.items.map((item) =>
        estamparEscritura(
          {
            id: crypto.randomUUID(),
            user_id: userId,
            venta_id: ventaId,
            producto_id: item.productoId,
            nombre_producto: item.nombreProducto,
            cantidad: item.cantidad,
            precio_unitario: item.precioUnitario,
            subtotal: item.precioUnitario * item.cantidad,
            created_at: ahora,
          } satisfies VentaItem,
          params.userId,
          tenenciaHija,
        ),
      );
      await db.venta_items.bulkPut(ventaItems);

      const cuotasParaGuardar: Cuota[] = params.cuotas.map((c, index) =>
        estamparEscritura(
          {
            id: crypto.randomUUID(),
            user_id: userId,
            venta_id: ventaId,
            numero_cuota: index + 1,
            monto: c.monto,
            monto_pagado: 0,
            fecha_vencimiento: c.fechaVencimiento,
            estado: "pendiente" as const,
            fecha_pago: null,
            created_at: ahora,
            updated_at: ahora,
          } satisfies Cuota,
          params.userId,
          tenenciaHija,
        ),
      );

      await db.cuotas.bulkPut(cuotasParaGuardar);

      // Descontar stock de cada producto vendido. Los préstamos (sin producto)
      // no tocan inventario. Se leen todos los productos de una sola vez y se
      // agrupan las cantidades por producto; si el stock no alcanza, se aborta
      // la transacción completa antes de escribir stock.
      const pedidosStock = params.items.filter((item) => Boolean(item.productoId));
      if (pedidosStock.length > 0) {
        const ids = Array.from(
          new Set(
            pedidosStock
              .map((item) => item.productoId)
              .filter((id): id is string => Boolean(id)),
          ),
        );
        const productos = await db.productos.bulkGet(ids);
        const porId = new Map<string, Producto>();
        for (const producto of productos) {
          if (producto) porId.set(producto.id, producto);
        }

        const cantidades = new Map<string, number>();
        for (const item of pedidosStock) {
          const productoId = item.productoId;
          if (!productoId) continue;
          cantidades.set(
            productoId,
            (cantidades.get(productoId) ?? 0) + item.cantidad,
          );
        }

        const actualizados: Producto[] = [];
        for (const [productoId, cantidad] of cantidades) {
          const producto = porId.get(productoId);
          if (!producto) continue;
          if (producto.stock_actual < cantidad) {
            throw new Error(`No hay stock suficiente de ${producto.nombre}.`);
          }
          actualizados.push({
            ...producto,
            stock_actual: producto.stock_actual - cantidad,
            updated_at: new Date().toISOString(),
          });
        }
        if (actualizados.length > 0) {
          await db.productos.bulkPut(actualizados);
        }
      }

      // Las operaciones de cola son independientes entre sí. Se disparan juntas
      // dentro de la misma transacción para que la venta, los ítems y las
      // cuotas sigan siendo atómicos y durables. El orden real del push lo
      // resuelve syncEngine (padres antes que hijos), no el orden de inserción.
      await Promise.all([
        ...ventaItems.map((item) =>
          encolarOperacion("venta_items", "INSERT", item.id, item),
        ),
        ...cuotasParaGuardar.map((cuota) =>
          encolarOperacion("cuotas", "INSERT", cuota.id, cuota),
        ),
        encolarOperacion("ventas", "INSERT", ventaId, venta),
      ]);

      return { venta, cuotas: cuotasParaGuardar };
    },
  );

  intentarSincronizarEnSegundoPlano();
  return resultado;
}

export async function registrarPagoCuotaLocal(params: {
  cuotaId: string;
  monto: number;
  metodoPago: MetodoPago;
  comprobanteNumero?: string;
  notas?: string;
}) {
  const { cuotaId, monto, metodoPago, comprobanteNumero, notas } = params;

  const resultado = await db.transaction(
    "rw",
    [db.cuotas, db.pagos, db.ventas, db.sync_queue],
    async () => {
      const cuota = await db.cuotas.get(cuotaId);
      if (!cuota) throw new Error("Cuota no encontrada");

      const venta = await db.ventas.get(cuota.venta_id);
      if (!venta) throw new Error("Venta no encontrada");

      // D1: una venta devuelta o cancelada ya no se cobra. La guarda va antes
      // de tocar cuotas/pagos, para no dejar rastro ni encolar nada.
      if (ventaSinEfecto(venta)) {
        throw new Error(
          venta.estado === "devuelta"
            ? "Esta venta fue devuelta: no se pueden registrar cobros."
            : "Esta venta está cancelada: no se pueden registrar cobros.",
        );
      }

      // Las cuotas y los pagos heredan el negocio de la venta (padre). Si la
      // venta es anterior al multi-tenant, manda el negocio del acceso.
      const negocioId = negocioParaEscritura(getAccesoActual(), venta);
      const tenenciaHija = negocioId ? { negocio_id: negocioId } : undefined;

      // Todas las cuotas de la venta: el pago se reparte en orden de cuota.
      const cuotasDeLaVenta = await db.cuotas
        .where("venta_id")
        .equals(cuota.venta_id)
        .toArray();

      const plan = planificarPago(
        cuotasDeLaVenta.map((fila) => ({
          id: fila.id,
          numero_cuota: fila.numero_cuota,
          monto: fila.monto,
          monto_pagado: fila.monto_pagado ?? 0,
          estado: fila.estado,
        })),
        monto,
        venta.devuelto_total ?? undefined,
      );

      if (!plan.ok) {
        throw new Error(plan.error ?? "No se pudo registrar el pago.");
      }

      const ahoraISO = new Date().toISOString();
      const pagos: Pago[] = [];
      const cuotasActualizadas: Cuota[] = [];

      // Regla de caja: cada fila de `pagos` guarda SOLO lo imputado a su cuota.
      for (const aplicacion of plan.aplicaciones) {
        const original = cuotasDeLaVenta.find(
          (fila) => fila.id === aplicacion.cuotaId,
        );
        if (!original) continue;

        const cambios: Partial<Cuota> = {
          monto_pagado: aplicacion.nuevoMontoPagado,
          estado: aplicacion.estado,
          fecha_pago:
            aplicacion.estado === "pagada" ? ahoraISO : original.fecha_pago,
          updated_at: ahoraISO,
          ...(tenenciaHija ?? {}),
        };

        await db.cuotas.update(aplicacion.cuotaId, cambios);
        const actualizada: Cuota = { ...original, ...cambios };
        cuotasActualizadas.push(actualizada);
        // La cuota no se encola: el trigger `f15_pagos_after` de Supabase la
        // recalcula a partir del pago. Encolarla antes del pago la haría
        // rebotar contra la protección financiera no-admin.

        const pago: Pago = {
          id: crypto.randomUUID(),
          // Autoría del padre: el pago pertenece a la venta de ese cliente.
          user_id: original.user_id,
          cuota_id: aplicacion.cuotaId,
          venta_id: original.venta_id,
          monto: aplicacion.aplicado,
          fecha_pago: ahoraISO,
          metodo_pago: metodoPago,
          comprobante_numero: comprobanteNumero,
          notas,
          created_at: ahoraISO,
          ...(tenenciaHija ?? {}),
        };

        await db.pagos.put(pago);
        await encolarOperacion("pagos", "INSERT", pago.id, pago);
        pagos.push(pago);
      }

      if (pagos.length === 0) {
        throw new Error("No se pudo registrar ningún pago.");
      }

      // D2: la venta se completa cuando no queda saldo NETO: el saldo de las
      // cuotas ya descuenta la devolución parcial (sin alterar las cuotas).
      const cuotasParaSaldo = cuotasDeLaVenta.map((fila) => {
        const actualizada = cuotasActualizadas.find(
          (otra) => otra.id === fila.id,
        );
        return actualizada ?? fila;
      });
      const saldoVenta = saldoNetoVenta(venta, cuotasParaSaldo);

      const ventaCompletada = saldoVenta <= TOLERANCIA_MONTO;

      if (ventaCompletada && venta.estado === "activa") {
        const ventaActualizada: Venta = {
          ...venta,
          estado: "completada",
          updated_at: ahoraISO,
          ...(tenenciaHija ?? {}),
        };
        await db.ventas.update(cuota.venta_id, {
          estado: "completada",
          updated_at: ahoraISO,
          ...(tenenciaHija ?? {}),
        });
        await encolarOperacion(
          "ventas",
          "UPDATE",
          cuota.venta_id,
          ventaActualizada,
        );
      }

      // Compatibilidad: `cuota`/`pago` apuntan a la cuota elegida (o a la primera).
      const principal =
        cuotasActualizadas.find((fila) => fila.id === cuotaId) ??
        cuotasActualizadas[0];
      const pagoPrincipal =
        pagos.find(
          (fila) => fila.cuota_id === (principal?.id ?? cuotaId),
        ) ?? pagos[0];
      const saldosNetosDespues = saldosNetosPorCuota(
        venta,
        cuotasParaSaldo,
      );

      return {
        cuota: principal ?? cuota,
        pago: pagoPrincipal,
        pagos,
        cuotasActualizadas,
        aplicadoTotal: plan.aplicadoTotal,
        restante: plan.restante,
        saldoRestante: principal
          ? (saldosNetosDespues.get(principal.id) ?? saldoCuota(principal))
          : 0,
        saldoVenta,
        ventaCompletada,
      };
    });

  // Recién con la transacción cerrada: si se disparara antes, el sync podría
  // leer una cola a medio escribir o quedar en lock con el rw de cuotas/pagos.
  intentarSincronizarEnSegundoPlano();
  return resultado;
}

/**
 * Reprograma una cuota impaga y deja el evento en su historial.
 *
 * No crea pagos ni toca caja/balance: sólo mueve la fecha de vencimiento y
 * guarda el acuerdo. La cuota se encola como UPDATE normal para que el motor
 * de sync existente la suba con el resto de la libreta.
 */
export async function reprogramarCuotaLocal(params: {
  cuotaId: string;
  fechaVencimiento: string;
  nota?: string | null;
}) {
  const { cuotaId, fechaVencimiento } = params;
  const nota = sanitizarNotaPromesa(params.nota);

  return db.transaction(
    "rw",
    [db.cuotas, db.ventas, db.clientes, db.sync_queue],
    async () => {
      const cuota = await db.cuotas.get(cuotaId);
      if (!cuota) throw new Error("Cuota no encontrada.");

      const venta = await db.ventas.get(cuota.venta_id);
      if (!venta) throw new Error("Venta no encontrada.");

      // D1: no se reprograma la cuota de una venta devuelta o cancelada.
      if (ventaSinEfecto(venta)) {
        throw new Error(
          venta.estado === "devuelta"
            ? "Esta venta fue devuelta: no se puede reprogramar la cuota."
            : "Esta venta está cancelada: no se puede reprogramar la cuota.",
        );
      }

      const acceso = getAccesoActual();
      const rol = normalizarRolEfectivo(acceso?.rol ?? null);
      if (!rol || rol === "superadmin") {
        throw new Error("No tenés permiso para reprogramar esta cuota.");
      }

      // La revendedora sólo puede tocar cuotas de sus propios clientes.
      if (rol === "revendedor") {
        const cliente = await db.clientes.get(venta.cliente_id);
        if (!cliente || cliente.creado_por !== acceso?.userId) {
          throw new Error("Esta cuota no pertenece a tu cartera.");
        }
      }

      const hoy = todayISO();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaVencimiento)) {
        throw new Error("Elegí una fecha de vencimiento válida.");
      }
      if (fechaVencimiento < hoy) {
        throw new Error("La nueva fecha no puede ser anterior a hoy.");
      }
      if (cuota.estado === "pagada" || saldoCuota(cuota) <= TOLERANCIA_MONTO) {
        throw new Error("Esta cuota ya está saldada.");
      }

      const ahora = new Date().toISOString();
      const actualizada = aplicarReprogramacion(cuota, {
        fechaNueva: fechaVencimiento,
        nota,
        ahora,
        usuarioId: acceso?.userId ?? null,
      });

      await db.cuotas.put(actualizada);
      await encolarOperacion("cuotas", "UPDATE", cuota.id, actualizada);
      intentarSincronizarEnSegundoPlano();
      return actualizada;
    },
  );
}

export interface ClienteEdicionInput {
  nombre: string;
  telefono: string | null;
  direccion: string | null;
  notas: string | null;
}

export async function actualizarClienteLocal(
  clienteId: string,
  datos: ClienteEdicionInput,
) {
  return db.transaction("rw", [db.clientes, db.sync_queue], async () => {
    const actual = await db.clientes.get(clienteId);
    if (!actual) throw new Error("Cliente no encontrado.");

    const actualizado: Cliente = {
      ...actual,
      nombre: datos.nombre.trim(),
      telefono: datos.telefono?.trim() || null,
      direccion: datos.direccion?.trim() || null,
      notas: datos.notas?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    await db.clientes.put(actualizado);
    await encolarOperacion("clientes", "UPDATE", clienteId, actualizado);
    intentarSincronizarEnSegundoPlano();
    return actualizado;
  });
}

export async function eliminarClienteLocal(clienteId: string) {
  return db.transaction("rw", [db.clientes, db.sync_queue], async () => {
    await db.clientes.update(clienteId, { activo: false });
    await encolarOperacion("clientes", "UPDATE", clienteId, { activo: false });
  });
}

/**
 * Republica un producto de la papelera.
 *
 * Solo dueña/admin y solo si el plan tiene lugar. Los pausados por plan no se
 * tocan desde acá: tienen su propia pantalla y su propio RPC. No borra ni
 * modifica stock, ventas, precios ni fotografías.
 */
export async function restaurarProductoLocal(
  productoId: string,
  limiteProductos?: number | null,
): Promise<Producto> {
  const acceso = getAccesoActual();
  if (!acceso || !esAdmin(normalizarRolEfectivo(acceso.rol))) {
    throw new Error("Solo la dueña o un admin puede republicar productos.");
  }

  return db.transaction("rw", [db.productos, db.sync_queue], async () => {
    const actual = await db.productos.get(productoId);
    if (!actual) throw new Error("Producto no encontrado.");
    if (!esProductoEnPapelera(actual)) {
      throw new Error("El producto no está en la papelera.");
    }

    const activos = await db.productos
      .filter(
        (producto) =>
          producto.activo !== false && producto.pausado_por_plan !== true,
      )
      .count();
    if (
      typeof limiteProductos === "number" &&
      Number.isFinite(limiteProductos) &&
      limiteProductos >= 0 &&
      activos >= limiteProductos
    ) {
      throw new Error(
        `Tu plan permite ${limiteProductos} producto${limiteProductos === 1 ? "" : "s"} activo${limiteProductos === 1 ? "" : "s"}. Mejorá el plan o dá de baja otro producto antes de republicar.`,
      );
    }

    const actualizado: Producto = {
      ...actual,
      activo: true,
      pausado_por_plan: false,
      updated_at: new Date().toISOString(),
    };
    await db.productos.put(actualizado);
    await encolarOperacion(
      "productos",
      "UPDATE",
      productoId,
      productoSinCostoParaCola(actualizado),
    );
    intentarSincronizarEnSegundoPlano();
    return actualizado;
  });
}

/**
 * Vacía la papelera local: eliminación física solo de productos en papelera.
 *
 * - Solo dueña/admin.
 * - Excluye pausados por plan.
 * - No toca ventas, venta_items, cuotas ni pagos: el historial queda igual.
 * - Encola DELETE para que Supabase aplique sus cascadas (combos, favoritos,
 *   testeos, promociones, eventos, tráfico y tenencia).
 *
 * `syncEngine.ts` ya tiene la rama DELETE; no requiere cambios.
 */
export async function vaciarPapeleraLocal(): Promise<number> {
  const acceso = getAccesoActual();
  if (!acceso || !esAdmin(normalizarRolEfectivo(acceso.rol))) {
    throw new Error("Solo la dueña o un admin puede vaciar la papelera.");
  }

  return db.transaction("rw", [db.productos, db.sync_queue], async () => {
    const todos = await db.productos.toArray();
    const papelera = filtrarProductosPapelera(todos).filter(
      (producto) =>
        !acceso.negocioId ||
        !producto.negocio_id ||
        producto.negocio_id === acceso.negocioId,
    );

    for (const producto of papelera) {
      await db.productos.delete(producto.id);
      await encolarOperacion("productos", "DELETE", producto.id, {
        id: producto.id,
      });
    }
    if (papelera.length > 0) intentarSincronizarEnSegundoPlano();
    return papelera.length;
  });
}

/**
 * Baja lógica en lote, solo para dueña/admin.
 *
 * No borra filas ni toca ventas/historial: marca `activo: false` y encola un
 * UPDATE por producto. Los pausados por plan no se tocan.
 */
export async function eliminarProductosLocal(
  productoIds: readonly string[],
): Promise<number> {
  const acceso = getAccesoActual();
  if (!acceso || !esAdmin(normalizarRolEfectivo(acceso.rol))) {
    throw new Error("Solo la dueña o un admin puede dar de baja productos en lote.");
  }

  const ids = [...new Set(productoIds.filter(Boolean))];
  if (ids.length === 0) return 0;

  return db.transaction("rw", [db.productos, db.sync_queue], async () => {
    let bajas = 0;
    for (const productoId of ids) {
      const actual = await db.productos.get(productoId);
      if (!actual || actual.activo === false || actual.pausado_por_plan === true) {
        continue;
      }
      const actualizado: Producto = {
        ...actual,
        activo: false,
        updated_at: new Date().toISOString(),
      };
      await db.productos.put(actualizado);
      await encolarOperacion(
        "productos",
        "UPDATE",
        productoId,
        productoSinCostoParaCola(actualizado),
      );
      bajas += 1;
    }
    if (bajas > 0) intentarSincronizarEnSegundoPlano();
    return bajas;
  });
}

export async function eliminarProductoLocal(productoId: string): Promise<Producto> {
  const acceso = getAccesoActual();
  if (!acceso || !esAdmin(normalizarRolEfectivo(acceso.rol))) {
    throw new Error(
      "Solo la dueña o un admin puede dar de baja productos.",
    );
  }

  return db.transaction("rw", [db.productos, db.sync_queue], async () => {
    const actual = await db.productos.get(productoId);
    if (!actual) throw new Error("Producto no encontrado.");
    if (actual.activo === false || actual.pausado_por_plan === true) {
      throw new Error("El producto no está disponible para dar de baja.");
    }

    const actualizado: Producto = {
      ...actual,
      activo: false,
      updated_at: new Date().toISOString(),
    };

    await db.productos.put(actualizado);
    await encolarOperacion(
      "productos",
      "UPDATE",
      productoId,
      productoSinCostoParaCola(actualizado),
    );
    intentarSincronizarEnSegundoPlano();
    return actualizado;
  });
}

/**
 * Anula un pago con **borrado lógico**.
 *
 * Nunca se elimina la fila: se marca `anulado_en` y se recalcula la cuota con
 * los pagos vigentes. El registro queda visible (con cartel ANULADO) y se puede
 * auditar. Así “anular” deja de destruir datos de dinero en producción.
 */
export async function anularPagoLocal({ pagoId }: { pagoId: string }) {
  return db.transaction(
    "rw",
    [db.pagos, db.cuotas, db.ventas, db.sync_queue],
    async () => {
      const pago = await db.pagos.get(pagoId);
      if (!pago) return { ok: false, motivo: "no-existe" as const };

      // Idempotente: si ya estaba anulado, no se vuelve a tocar.
      if (pago.anulado_en) return { ok: true, yaAnulado: true };

      const cuota = await db.cuotas.get(pago.cuota_id);
      if (!cuota) return { ok: false, motivo: "cuota-inexistente" as const };

      const actor = getActiveUserId();
      const actorEsUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        actor,
      );

      const anulado: Pago = {
        ...pago,
        anulado_en: ahoraISO(),
        // `anulado_por` es UUID en Supabase: en modo invitado va null.
        anulado_por: actorEsUuid ? actor : null,
      };

      // UPDATE, no DELETE: la fila se conserva y se sincroniza como cambio.
      await db.pagos.put(anulado);
      await encolarOperacion("pagos", "UPDATE", pago.id, anulado);

      // Solo los pagos vigentes cuentan para el saldo de la cuota.
      const pagosDeLaCuota = await db.pagos
        .where("cuota_id")
        .equals(cuota.id)
        .toArray();
      const vigentes = pagosDeLaCuota.filter(esPagoVigente);
      const montoPagado = redondear2(
        vigentes.reduce((total, item) => total + Number(item.monto || 0), 0),
      );

      const estado =
        montoPagado >= cuota.monto - TOLERANCIA_MONTO ? "pagada" : "pendiente";
      const ultimoPagoVigente = [...vigentes].sort((a, b) =>
        a.fecha_pago < b.fecha_pago ? 1 : -1,
      )[0];

      const actualizada: Cuota = {
        ...cuota,
        monto_pagado: Math.min(cuota.monto, montoPagado),
        estado,
        fecha_pago: estado === "pagada" ? ultimoPagoVigente?.fecha_pago ?? null : null,
        updated_at: ahoraISO(),
      };
      await db.cuotas.put(actualizada);
      // Igual que al registrar: el trigger del pago recalcula la cuota.
      // No se encola una actualización directa que el trigger financiero
      // rechazaría para empleada/revendedora.

      // Si la venta estaba completada y ahora debe plata, vuelve a activa.
      const venta = await db.ventas.get(cuota.venta_id);
      if (venta && !ventaSinEfecto(venta)) {
        const cuotasDeLaVenta = await db.cuotas
          .where("venta_id")
          .equals(venta.id)
          .toArray();

        // D2: el saldo de la venta ya descuenta las devoluciones parciales.
        const saldoVenta = saldoNetoVenta(venta, cuotasDeLaVenta);

        const estadoVenta = saldoVenta <= TOLERANCIA_MONTO ? "completada" : "activa";

        if (estadoVenta !== venta.estado) {
          const actualizadaVenta: Venta = {
            ...venta,
            estado: estadoVenta,
            updated_at: ahoraISO(),
          };
          await db.ventas.put(actualizadaVenta);
          await encolarOperacion(
            "ventas",
            "UPDATE",
            venta.id,
            actualizadaVenta,
          );
        }
      }

      return { ok: true, yaAnulado: false };
    },
  );
}

export function seedInitialDataIfNeeded() {
  return seedDemoDataIfEmpty();
}

export function clearLocalData(): Promise<void> {
  return db.transaction("rw", db.tables, async () => {
    for (const table of db.tables) {
      if (table.name !== "settings" && table.name !== "user_profile") {
        await table.clear();
      }
    }
  });
}

/** Convierte errores a mensajes legibles. */
function mensajeDeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Ocurrió un error inesperado.";
}

/* -------------------------------------------------------------------------- */
/* Formateo                                                                   */
/* -------------------------------------------------------------------------- */

export function formatMoneyParts(valor: number): { integer: string; decimals: string } {
  const [integer, decimals] = Math.abs(valor).toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).split(",");
  return { integer, decimals };
}

export function formatMoney(valor: number): string {
  return valor.toLocaleString("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function parseMoney(str: string): number {
  return parseFloat(str.replace(/[^0-9.,-]/g, "").replace(",", ".")) || 0;
}

export function daysFromToday(fechaISO: string): number {
  const hoy = todayISO();
  const fecha = new Date(fechaISO);
  const hoyDate = new Date(hoy);
  return Math.round((fecha.getTime() - hoyDate.getTime()) / 86400000);
}

export function formatDateShort(fechaISO: string): string {
  try {
    return new Date(fechaISO).toLocaleDateString("es-AR", {
      day: "numeric",
      month: "short",
    });
  } catch {
    return fechaISO;
  }
}

export function formatDateTime(fechaISO: string): string {
  try {
    return new Date(fechaISO).toLocaleString("es-AR", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return fechaISO;
  }
}

export function formatDateLong(fechaISO: string): string {
  try {
    return new Date(fechaISO).toLocaleDateString("es-AR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return fechaISO;
  }
}

/* -------------------------------------------------------------------------- */
/* Egresos / pagos a proveedores (Fase 47)                                    */
/* -------------------------------------------------------------------------- */

/** Los egresos son contabilidad de la dueña (la RLS también lo exige). */
function exigirAdminParaGastos(): void {
  const acceso = getAccesoActual();
  if (isSupabaseConfigured() && !puedeVerContabilidad(acceso?.rol ?? null)) {
    throw new Error("Los pagos a proveedores son solo para la dueña.");
  }
}

/** Valida el formulario y devuelve los datos normalizados (o lanza). */
function gastoValidado(datos: GastoInput): GastoInput {
  const validacion = validarGasto(datos, { hoy: todayISO() });
  if (!validacion.ok) throw new Error(validacion.error);
  return validacion.gasto;
}

/** Alta de un egreso (pago a proveedor) en el dispositivo. */
export function crearGastoLocal(gastoData: GastoInput, userId?: string) {
  exigirAdminParaGastos();
  const datos = gastoValidado(gastoData);

  return db.transaction("rw", [db.gastos, db.sync_queue], async () => {
    const ahora = new Date().toISOString();
    const uid = userIdDeEscritura(userId);

    const base: Gasto = {
      id: crypto.randomUUID(),
      user_id: uid,
      negocio_id: getAccesoActual()?.negocioId ?? null,
      proveedor: datos.proveedor,
      categoria: datos.categoria,
      monto: datos.monto,
      medio: datos.medio,
      fecha: datos.fecha,
      notas: datos.notas ?? null,
      activo: true,
      created_at: ahora,
      updated_at: ahora,
    };

    const nuevo = estamparEscritura(base, userId);
    await db.gastos.put(nuevo);
    await encolarOperacion("gastos", "INSERT", nuevo.id, nuevo);
    intentarSincronizarEnSegundoPlano();
    return nuevo;
  });
}

/** Edición de un egreso. Mantiene `id`, autoría y fecha de creación. */
export async function actualizarGastoLocal(
  gastoId: string,
  gastoData: GastoInput,
) {
  exigirAdminParaGastos();
  const datos = gastoValidado(gastoData);

  return db.transaction("rw", [db.gastos, db.sync_queue], async () => {
    const actual = await db.gastos.get(gastoId);
    if (!actual) throw new Error("Ese gasto ya no existe en este dispositivo.");

    const ahora = new Date().toISOString();
    const actualizado: Gasto = {
      ...actual,
      ...datos,
      updated_at: ahora,
    };

    await db.gastos.put(actualizado);
    await encolarOperacion("gastos", "UPDATE", gastoId, actualizado);
    intentarSincronizarEnSegundoPlano();
    return actualizado;
  });
}

/**
 * Baja lógica de un egreso (`activo = false`).
 *
 * No se borra la fila: el historial del balance tiene que seguir mostrando el
 * gasto aunque esté anulado, igual que los productos.
 */
export async function eliminarGastoLocal(gastoId: string): Promise<void> {
  exigirAdminParaGastos();

  await db.transaction("rw", [db.gastos, db.sync_queue], async () => {
    const actual = await db.gastos.get(gastoId);
    if (!actual || actual.activo === false) return;

    const ahora = new Date().toISOString();
    const actualizado: Gasto = { ...actual, activo: false, updated_at: ahora };
    await db.gastos.put(actualizado);
    await encolarOperacion("gastos", "UPDATE", gastoId, actualizado);
    intentarSincronizarEnSegundoPlano();
  });
}

/**
 * Gastos del mes (`YYYY-MM`) o todos los activos, con sus totales.
 *
 * La UI usa el mismo `resumen` que la caja y el balance, para no recalcular
 * reglas distintas en cada pantalla.
 */
export function useGastos(mes?: string): {
  gastos: Gasto[];
  resumen: TotalesGastos;
  porCategoria: Array<{ categoria: string; total: number; cantidad: number }>;
  isLoading: boolean;
  error: string | null;
} {
  const dbStatus = useDbStatus();
  const { data, isLoading, error } = useDexieLiveQueryWithTimeout(
    async () => {
      const filas = await db.gastos.toArray();
      const activos = filas.filter((gasto) => gasto.activo !== false);
      const delMes = mes ? gastosDelMes(activos, mes) : activos;

      delMes.sort((a, b) =>
        a.fecha === b.fecha
          ? String(b.created_at).localeCompare(String(a.created_at))
          : String(b.fecha).localeCompare(String(a.fecha)),
      );

      return {
        gastos: delMes,
        resumen: totalesGastos(delMes),
        porCategoria: totalesPorCategoria(delMes),
      };
    },
    [mes],
    {
      timeoutMs: 10_000,
      maxRetries: 2,
      retryDelayMs: 1_000,
    },
  );

  return {
    gastos: data?.gastos ?? [],
    resumen: data?.resumen ?? totalesGastos([]),
    porCategoria: data?.porCategoria ?? [],
    isLoading,
    error: error?.message ?? dbStatus.error,
  };
}

/* -------------------------------------------------------------------------- */
/* Reporte interno: ventas por link (Fase 55)                                 */
/* -------------------------------------------------------------------------- */

/**
 * Ventas con `origen_ref` del negocio activo (atribución interna).
 *
 * No calcula comisiones: sólo alimenta el reporte "Ventas por link".
 */
export function useVentasPorLink(): {
  ventas: Venta[];
  isLoading: boolean;
  error: string | null;
} {
  const dbStatus = useDbStatus();
  const { acceso } = useAcceso();
  const { data, isLoading, error } = useDexieLiveQueryWithTimeout(
    async () => {
      const filas = await db.ventas.toArray();
      const negocioId = acceso?.negocioId ?? null;
      return filas.filter(
        (venta) =>
          Boolean(venta.origen_ref) &&
          (!negocioId ||
            venta.negocio_id === negocioId ||
            venta.negocio_id == null),
      );
    },
    [acceso?.negocioId],
    {
      timeoutMs: 10_000,
      maxRetries: 2,
      retryDelayMs: 1_000,
    },
  );

  return {
    ventas: data ?? [],
    isLoading,
    error: error?.message ?? dbStatus.error,
  };
}

/* -------------------------------------------------------------------------- */
/* Cierre de Caja / Arqueo Diario                                             */
/* -------------------------------------------------------------------------- */

/** Calcula los totales de cobro de un día local. */
async function obtenerResumenDelDia(fecha: string = todayISO()): Promise<{
  total_cobrado: number;
  efectivo_sistema: number;
  transferencia_sistema: number;
  gastos_total: number;
  gastos_efectivo: number;
  gastos_transferencia: number;
  fecha: string;
}> {
  const { inicio, fin } = rangoDiaLocal(fecha);

  const pagos = await db.pagos
    .where("fecha_pago")
    .aboveOrEqual(inicio.toISOString())
    .and((p) => p.fecha_pago < fin.toISOString())
    .toArray();

  let totalCobrado = 0;
  let efectivoSistema = 0;
  let transferenciaSistema = 0;

  for (const pago of pagos) {
    // Un pago anulado no entra en el arqueo del día.
    if (!esPagoVigente(pago)) continue;
    const monto = Number(pago.monto) || 0;
    totalCobrado += monto;
    if (pago.metodo_pago === "efectivo") {
      efectivoSistema += monto;
    } else {
      transferenciaSistema += monto;
    }
  }

  // Fase 47: los pagos a proveedores del día salen de la caja.
  const gastos = await db.gastos.toArray();
  const egresos = gastosDelDia(gastos, fecha);

  return {
    total_cobrado: redondear2(totalCobrado),
    // Fase 47: el esperado en caja es NETO (cobros − egresos del día).
    efectivo_sistema: redondear2(efectivoSistema - egresos.efectivo),
    transferencia_sistema: redondear2(
      transferenciaSistema - egresos.transferencia,
    ),
    gastos_total: egresos.total,
    gastos_efectivo: egresos.efectivo,
    gastos_transferencia: egresos.transferencia,
    fecha,
  };
}

export async function obtenerCierreCajaHoy(): Promise<CashClosure | null> {
  const negocioId = getAccesoActual()?.negocioId ?? null;
  const cierres = await db.cash_closures
    .where("fecha")
    .equals(todayISO())
    .toArray();
  return cierres.find((cierre) => cierreDelNegocio(cierre, negocioId)) ?? null;
}

export async function obtenerCierreCaja(fecha: string): Promise<CashClosure | null> {
  const negocioId = getAccesoActual()?.negocioId ?? null;
  const cierres = await db.cash_closures.where("fecha").equals(fecha).toArray();
  return cierres.find((cierre) => cierreDelNegocio(cierre, negocioId)) ?? null;
}

export async function obtenerHistorialCierres(limit = 30): Promise<CashClosure[]> {
  const negocioId = getAccesoActual()?.negocioId ?? null;
  const cierres = await db.cash_closures
    .orderBy("fecha")
    .reverse()
    .toArray();
  return cierres
    .filter((cierre) => cierreDelNegocio(cierre, negocioId))
    .slice(0, limit);
}

export async function calcularCierreDelDia(
  fecha: string = todayISO(),
): Promise<CashClosureCalculado | null> {
  try {
    const resumen = await obtenerResumenDelDia(fecha);
    const cierreExistente = await db.cash_closures.where("fecha").equals(fecha).first();

    if (cierreExistente) {
      return {
        fecha: cierreExistente.fecha,
        efectivo_sistema: cierreExistente.efectivo_sistema,
        transferencia_sistema: cierreExistente.transferencia_sistema,
        total_cobrado: cierreExistente.total_cobrado,
        gastos_total: resumen.gastos_total,
        gastos_efectivo: resumen.gastos_efectivo,
        gastos_transferencia: resumen.gastos_transferencia,
      };
    }

    return {
      fecha: resumen.fecha,
      efectivo_sistema: resumen.efectivo_sistema,
      transferencia_sistema: resumen.transferencia_sistema,
      total_cobrado: resumen.total_cobrado,
      gastos_total: resumen.gastos_total,
      gastos_efectivo: resumen.gastos_efectivo,
      gastos_transferencia: resumen.gastos_transferencia,
    };
  } catch (e) {
    console.error("Error calculando cierre del día:", e);
    return null;
  }
}

export async function cerrarCajaLocal(input: CashClosureInput): Promise<CashClosure> {
  const ahoraISO = new Date().toISOString();
  const fecha = String(input.fecha ?? "").trim();
  if (!isISODate(fecha)) {
    throw new Error("La fecha del cierre no es válida.");
  }
  const acceso = getAccesoActual();

  // El cierre de caja es contabilidad de la dueña (RLS también lo exige). Lo
  // frenamos acá para no escribir ni encolar un cierre que la nube va a
  // rechazar. Sin Supabase configurado no hay roles ni RLS: manda el dueño
  // del dispositivo (modo local puro).
  if (isSupabaseConfigured() && !puedeVerContabilidad(acceso?.rol ?? null)) {
    throw new Error("El cierre de caja es solo para la dueña.");
  }

  // La cuenta activa manda: con sesión es el uid real (para que RLS lo acepte);
  // sin sesión queda "local-user" y `claimLocalData` lo reclama al entrar.
  const userId = acceso?.userId ?? getActiveUserId();

  // Guarda de negocio: un cierre por día POR NEGOCIO (H-02), no global al
  // usuario. Así una cuenta admin de dos negocios puede cerrar ambos.
  const negocioId = acceso?.negocioId ?? null;
  const cierresDelDia = await db.cash_closures.where("fecha").equals(fecha).toArray();
  const yaExiste = cierresDelDia.find((cierre) => cierreDelNegocio(cierre, negocioId));
  if (yaExiste) {
    throw new Error("La caja de ese día ya está cerrada. Reabrirla requiere un ajuste manual.");
  }

  const resumen = await obtenerResumenDelDia(fecha);
  const diferencia = input.efectivo_real - resumen.efectivo_sistema;

  const cierre: CashClosure = {
    id: crypto.randomUUID(),
    user_id: userId,
    fecha,
    ...(acceso?.negocioId ? { negocio_id: acceso.negocioId } : {}),
    efectivo_sistema: resumen.efectivo_sistema,
    transferencia_sistema: resumen.transferencia_sistema,
    total_cobrado: resumen.total_cobrado,
    efectivo_real: input.efectivo_real,
    diferencia,
    estado: "cerrado",
    notas: input.notas ?? null,
    creado_por: userId,
    creado_en: ahoraISO,
    cerrado_en: ahoraISO,
  };

  await db.cash_closures.put(cierre);
  await encolarOperacion("cash_closures", "INSERT", cierre.id, cierre);

  return cierre;
}

/**
 * ¿Este cierre pertenece al negocio activo?
 *
 * H-02: la unicidad de caja es por negocio, así que todas las lecturas/guardas
 * deben mirar `negocio_id`. Las filas viejas sin `negocio_id` se aceptan como
 * legado para no bloquear a quien todavía no volvió a sincronizar.
 */
function cierreDelNegocio(
  cierre: Pick<CashClosure, "negocio_id">,
  negocioId: string | null | undefined,
): boolean {
  if (!negocioId) return true;
  return cierre.negocio_id === negocioId || cierre.negocio_id == null;
}

export function useCierreCajaHoy() {
  const { acceso } = useAcceso();
  const { data } = useDexieLiveQueryWithTimeout(
    async () => {
      const cierres = await db.cash_closures
        .where("fecha")
        .equals(todayISO())
        .toArray();
      return cierres.find((cierre) => cierreDelNegocio(cierre, acceso?.negocioId)) ?? null;
    },
    [todayISO(), acceso?.negocioId],
  );

  return data;
}

export function useCierresCaja(limit = 30) {
  const { acceso } = useAcceso();
  const { data } = useDexieLiveQueryWithTimeout(
    async () => {
      const cierres = await db.cash_closures
        .orderBy("fecha")
        .reverse()
        .toArray();
      return cierres
        .filter((cierre) => cierreDelNegocio(cierre, acceso?.negocioId))
        .slice(0, limit);
    },
    [limit, acceso?.negocioId],
  );

  return data;
}

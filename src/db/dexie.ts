import Dexie, { type EntityTable } from "dexie";
import { getDbNameForUser } from "@/lib/session";
import type {
  Cliente,
  Cuota,
  Gasto,
  Pago,
  Producto,
  Venta,
  VentaItem,
  CashClosure,
  Usuario,
  Notificacion,
} from "@/types/models";

/**
 * Base local de CrediControl (IndexedDB vía Dexie).
 *
 * v2 agrega la tabla `settings` (ajustes key/value), índices compuestos útiles
 * para las consultas de la libreta y una migración que repara cuotas históricas
 * mal marcadas como `pagada` sin el monto completo. La v1 no se pierde: Dexie
 * aplica el upgrade sobre los datos existentes.
 *
 * Actualizaciones entre pestañas: si otra pestaña quedó abierta con una versión
 * anterior, IndexedDB bloquea el upgrade y toda consulta queda esperando. Este
 * módulo expone ese estado (`dbBlocked`, `subscribeDbStatus`, `useDbStatus`) para
 * que la UI avise "Cerrá la otra pestaña" en lugar de quedar en un skeleton
 * infinito, y cierra la conexión vieja cuando otra pestaña pide actualizar.
 */

export type SyncTable =
  | "clientes"
  | "productos"
  | "ventas"
  | "venta_items"
  | "cuotas"
  | "pagos"
  | "cash_closures"
  | "gastos"
  | "usuarios";

export type SyncAction = "INSERT" | "UPDATE" | "DELETE";
export type SyncStatus = "pending" | "syncing" | "failed" | "synced";

export interface SyncQueueItem {
  id: string;
  table: SyncTable;
  action: SyncAction;
  recordId: string;
  /** Snapshot serializable del registro. `unknown`: cada tabla tiene su forma. */
  payload: unknown;
  status: SyncStatus;
  errorMessage?: string;
  retryCount: number;
  /** Próximo intento permitido (ISO) cuando se aplica backoff. */
  nextRetryAt?: string;
  /** Plan 2.5: reencolados automáticos del padre (tope 2). */
  requeueCount?: number;
  created_at: string;
  updated_at: string;
}

export interface SettingsRow {
  key: string;
  /** Valor serializado en JSON (permite guardar objetos completos). */
  value: string;
  updated_at: string;
}

export interface LocalUserProfile {
  id: string;
  email: string;
  nombre: string;
  negocio_nombre?: string;
  telefono?: string;
  last_synced_at?: string;
}

/** Tolerancia usada por la migración (igual a `TOLERANCIA_MONTO` del dominio). */
const TOLERANCIA_MIGRACION = 0.01;

class CrediControlDatabase extends Dexie {
  clientes!: EntityTable<Cliente, "id">;
  productos!: EntityTable<Producto, "id">;
  ventas!: EntityTable<Venta, "id">;
  venta_items!: EntityTable<VentaItem, "id">;
  cuotas!: EntityTable<Cuota, "id">;
  pagos!: EntityTable<Pago, "id">;
  cash_closures!: EntityTable<CashClosure, "id">;
  gastos!: EntityTable<Gasto, "id">;
  usuarios!: EntityTable<Usuario, "id">;
  notificaciones!: EntityTable<Notificacion, "id">;
  sync_queue!: EntityTable<SyncQueueItem, "id">;
  user_profile!: EntityTable<LocalUserProfile, "id">;
  settings!: EntityTable<SettingsRow, "key">;

  constructor(nombre: string = getDbNameForUser()) {
    super(nombre);

    this.version(1).stores({
      clientes: "id, user_id, nombre, telefono, activo, created_at",
      productos: "id, user_id, nombre, categoria, activo, stock_actual, created_at",
      ventas: "id, user_id, cliente_id, fecha, estado, created_at",
      venta_items: "id, user_id, venta_id, producto_id, created_at",
      cuotas: "id, user_id, venta_id, fecha_vencimiento, estado, created_at",
      pagos: "id, user_id, cuota_id, venta_id, fecha_pago, created_at",
      cash_closures: "id, user_id, fecha, estado, creado_por, creado_en, cerrado_en",
      sync_queue: "id, table, action, recordId, status, created_at",
      user_profile: "id, email",
    });

    this.version(2)
      .stores({
        // IndexedDB no indexa booleanos: `activo` se filtra en memoria.
        clientes: "id, user_id, nombre, telefono, created_at",
        productos: "id, user_id, nombre, categoria, stock_actual, created_at, [categoria+nombre]",
        ventas:
          "id, user_id, cliente_id, fecha, estado, created_at, [cliente_id+estado]",
        venta_items: "id, user_id, venta_id, producto_id, created_at",
        cuotas:
          "id, user_id, venta_id, fecha_vencimiento, estado, created_at, [venta_id+numero_cuota], [estado+fecha_vencimiento]",
        pagos: "id, user_id, cuota_id, venta_id, fecha_pago, created_at, [venta_id+fecha_pago]",
        cash_closures: "id, user_id, fecha, estado, creado_por, creado_en, cerrado_en",
        sync_queue:
          "id, table, action, recordId, status, created_at, [status+created_at]",
        user_profile: "id, email",
        settings: "key, updated_at",
      })
      .upgrade(async (transaccion) => {
        const ahora = new Date().toISOString();

        // Repara cuotas históricas marcadas "pagada" sin haber cobrado el total.
        // Quedan pendientes conservando lo efectivamente pagado.
        await transaccion
          .table<Cuota>("cuotas")
          .toCollection()
          .modify((cuota) => {
            const pagado = Number(cuota.monto_pagado ?? 0);
            if (
              cuota.estado === "pagada" &&
              pagado < Number(cuota.monto ?? 0) - TOLERANCIA_MIGRACION
            ) {
              cuota.estado = "pendiente";
              cuota.fecha_pago = null;
              cuota.updated_at = ahora;
            }
          });

        // Recalcula el estado de las ventas: una cuota reabierta por la
        // reparación anterior no puede dejar la venta como "completada".
        const cuotas = await transaccion.table<Cuota>("cuotas").toArray();
        const porVenta = new Map<string, { total: number; pagado: number }>();
        for (const cuota of cuotas) {
          const acumulado = porVenta.get(cuota.venta_id) ?? {
            total: 0,
            pagado: 0,
          };
          acumulado.total += Number(cuota.monto ?? 0);
          acumulado.pagado += Number(cuota.monto_pagado ?? 0);
          porVenta.set(cuota.venta_id, acumulado);
        }
        await transaccion
          .table<Venta>("ventas")
          .toCollection()
          .modify((venta) => {
            if (venta.estado === "cancelada") return;
            const acumulado = porVenta.get(venta.id);
            if (!acumulado || acumulado.total <= 0) return;
            const saldada =
              acumulado.pagado >= acumulado.total - TOLERANCIA_MIGRACION;
            venta.estado = saldada ? "completada" : "activa";
            venta.updated_at = ahora;
          });

        // Limpia las operaciones que quedaron "synced" en versiones anteriores.
        await transaccion
          .table<SyncQueueItem>("sync_queue")
          .where("status")
          .equals("synced")
          .delete();
      });

    // v3: tabla de usuarios con rol (superadmin / admin / user) para el panel
    // de superadmin. No toca datos existentes.
    this.version(3).stores({
      usuarios: "id, user_id, email, rol, creado_en",
    });

    // v4: centro de notificaciones (campanita). Se borra y se regenera sola a
    // partir de los datos, así que no necesita sincronizarse.
    this.version(4).stores({
      notificaciones: "id, clave, tipo, leida_en, creada_en",
    });

    // v5: egresos / pagos a proveedores (Fase 47). Tabla nueva, no toca datos
    // existentes. `activo` no se indexa (IndexedDB no indexa booleanos).
    this.version(5).stores({
      gastos: "id, user_id, negocio_id, fecha, created_at, [negocio_id+fecha]",
    });

    // v6 (Tramo T2): índice por `codigo` (SKU) para validar duplicados con
    // `where("codigo")` sin leer toda la tabla de productos. No cambia datos ni
    // toca las demás tablas: IndexedDB arma el índice al aplicar la versión.
    // Se conservan los índices previos de `productos` (v2).
    this.version(6).stores({
      productos:
        "id, user_id, nombre, categoria, stock_actual, created_at, [categoria+nombre], codigo",
    });
  }
}

export const db = new CrediControlDatabase();

/**
 * Abre una base con un nombre explícito. Se usa para migrar los datos del modo
 * invitado a la base de una cuenta sin tocar la conexión activa.
 */
export function crearConexionDb(nombre: string): CrediControlDatabase {
  return new CrediControlDatabase(nombre);
}

/* -------------------------------------------------------------------------- */
/* Estado de apertura y bloqueo entre pestañas                                */
/* -------------------------------------------------------------------------- */

export type EstadoBaseDatos =
  | "inicial"
  | "abriendo"
  | "lista"
  | "bloqueada"
  | "error";

export interface DbStatus {
  estado: EstadoBaseDatos;
  /** true mientras otra pestaña impide el upgrade de la base. */
  bloqueada: boolean;
  /** Mensaje en español listo para mostrar en la UI. */
  error: string | null;
}

export const MENSAJE_BASE_BLOQUEADA =
  "Cerrá la otra pestaña de GADU Control para actualizar la libreta.";

export const MENSAJE_BASE_ACTUALIZADA =
  "La libreta se actualizó desde otra pestaña. Recargá esta pestaña para seguir.";

/** Error tipado para cuando IndexedDB está bloqueada por otra pestaña. */
export class BaseDatosBloqueadaError extends Error {
  constructor(mensaje: string = MENSAJE_BASE_BLOQUEADA) {
    super(mensaje);
    this.name = "BaseDatosBloqueadaError";
  }
}

/** Error tipado para cualquier otra falla al abrir/consultar IndexedDB. */
export class BaseDatosNoDisponibleError extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "BaseDatosNoDisponibleError";
  }
}

/** Cuánto esperamos un upgrade antes de asumir que otra pestaña lo bloquea. */
const TIEMPO_MAXIMO_APERTURA_MS = 8_000;

let estadoActual: DbStatus = {
  estado: "inicial",
  bloqueada: false,
  error: null,
};

/**
 * Espejo booleano de `getDbStatus().estado === "bloqueada"`.
 * Exportado como binding vivo: los importadores ven el valor actualizado.
 */
export let dbBlocked = false;

const oyentes = new Set<(estado: DbStatus) => void>();

function publicarEstado(parcial: Partial<DbStatus>): void {
  estadoActual = { ...estadoActual, ...parcial };
  dbBlocked = estadoActual.estado === "bloqueada";

  for (const oyente of [...oyentes]) {
    try {
      oyente(estadoActual);
    } catch {
      // Un listener roto no puede frenar al resto de la UI.
    }
  }
}

/** Estado actual de la base (sin suscribirse). */
export function getDbStatus(): DbStatus {
  return estadoActual;
}

/**
 * Suscribe un listener a los cambios de estado de la base.
 * Devuelve la función para desuscribirse (ideal para `useEffect`).
 */
export function subscribeDbStatus(
  oyente: (estado: DbStatus) => void,
): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

/** ¿La base está bloqueada por otra pestaña con una versión anterior? */
export function isDbBlocked(): boolean {
  return estadoActual.estado === "bloqueada";
}

/** ¿La base está abierta y lista para consultar? */
export function isDbReady(): boolean {
  return db.isOpen() && estadoActual.estado === "lista";
}

let aperturaEnCurso: Promise<void> | null = null;
let resolverApertura: (() => void) | null = null;
let rechazarApertura: ((error: Error) => void) | null = null;
let temporizadorApertura: ReturnType<typeof setTimeout> | null = null;

function finalizarApertura(): void {
  resolverApertura = null;
  rechazarApertura = null;
  if (temporizadorApertura !== null) {
    clearTimeout(temporizadorApertura);
    temporizadorApertura = null;
  }
}

function resolverAperturaPendiente(): void {
  const resolver = resolverApertura;
  finalizarApertura();
  resolver?.();
}

function rechazarAperturaPendiente(error: Error): void {
  const rechazar = rechazarApertura;
  finalizarApertura();
  rechazar?.(error);
}

function mensajeDeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "No pudimos abrir la libreta en este dispositivo.";
}

/**
 * Abre la base y resuelve cuando está lista.
 *
 * Rechaza con `BaseDatosBloqueadaError` si otra pestaña la mantiene bloqueada
 * (con un tope de espera para no quedar colgada) y con
 * `BaseDatosNoDisponibleError` ante cualquier otra falla. Es seguro llamarla
 * varias veces: comparte el mismo intento en curso.
 */
export function openDatabase(): Promise<void> {
  if (db.isOpen()) {
    if (estadoActual.estado !== "lista" || estadoActual.error) {
      publicarEstado({ estado: "lista", bloqueada: false, error: null });
    }
    return Promise.resolve();
  }

  if (aperturaEnCurso) return aperturaEnCurso;

  // Al reintentar, dejamos el mensaje de bloqueo visible hasta que abra.
  const errorPrevio =
    estadoActual.estado === "bloqueada" ? estadoActual.error : null;
  publicarEstado({ estado: "abriendo", bloqueada: false, error: errorPrevio });

  aperturaEnCurso = new Promise<void>((resolve, reject) => {
    resolverApertura = resolve;
    rechazarApertura = reject;

    temporizadorApertura = setTimeout(() => {
      if (db.isOpen()) return;
      publicarEstado({
        estado: "bloqueada",
        bloqueada: true,
        error: MENSAJE_BASE_BLOQUEADA,
      });
      rechazarAperturaPendiente(new BaseDatosBloqueadaError());
    }, TIEMPO_MAXIMO_APERTURA_MS);

    try {
      db.open()
        .then(() => {
          publicarEstado({ estado: "lista", bloqueada: false, error: null });
          resolverAperturaPendiente();
        })
        .catch((error: unknown) => {
          const mensaje = mensajeDeError(error);
          publicarEstado({ estado: "error", bloqueada: false, error: mensaje });
          rechazarAperturaPendiente(new BaseDatosNoDisponibleError(mensaje));
        });
    } catch (error) {
      // Algunos navegadores tiran sincrónicamente si IndexedDB no existe.
      const mensaje = mensajeDeError(error);
      publicarEstado({ estado: "error", bloqueada: false, error: mensaje });
      rechazarAperturaPendiente(new BaseDatosNoDisponibleError(mensaje));
    }
  }).finally(() => {
    aperturaEnCurso = null;
  });

  return aperturaEnCurso;
}

/**
 * Otra pestaña pidió actualizar la base: cerramos esta conexión para liberar el
 * lock (si no, el upgrade queda bloqueado para siempre) y avisamos a la UI.
 */
db.on("versionchange", () => {
  db.close();
  publicarEstado({
    estado: "error",
    bloqueada: false,
    error: MENSAJE_BASE_ACTUALIZADA,
  });
  rechazarAperturaPendiente(
    new BaseDatosNoDisponibleError(MENSAJE_BASE_ACTUALIZADA),
  );
});

/** Otra pestaña con una versión anterior impide el upgrade. */
db.on("blocked", () => {
  publicarEstado({
    estado: "bloqueada",
    bloqueada: true,
    error: MENSAJE_BASE_BLOQUEADA,
  });
  rechazarAperturaPendiente(new BaseDatosBloqueadaError());
});

/** La base terminó de abrir (o se desbloqueó porque cerraron la otra pestaña). */
db.on("ready", () => {
  publicarEstado({ estado: "lista", bloqueada: false, error: null });
  resolverAperturaPendiente();
});

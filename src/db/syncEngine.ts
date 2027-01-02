import type { EntityTable } from "dexie";
import {
  db,
  openDatabase,
  type SyncAction,
  type SyncQueueItem,
  type SyncTable,
} from "@/db/dexie";
import type { Acceso } from "@/lib/accesoActual";
import { getAccesoActual, esAdmin, puedeVerPrecioCosto } from "@/lib/accesoActual";
import { leerAccesoCache } from "@/lib/accesoNube";
import { LAST_SYNC_KEY, USER_ID_LOCAL } from "@/lib/constants";
import { registrarBackgroundSync } from "@/lib/backgroundSync";
import { esperaParaSyncAutomatico } from "@/lib/syncAutomatico";
import {
  protegerAnulacionPago,
  protegerDevolucionVenta,
} from "@/lib/syncDevoluciones";
import {
  clienteAptoParaVenta,
  esHijaDeVenta,
  evaluarDependenciaHija,
  ordenarColaParaPush,
  perteneceAlEquipo,
  type EquipoSync,
} from "@/lib/tenencia";
import {
  getSupabaseClient,
  getSupabaseSession,
  isSupabaseConfigured,
} from "@/lib/supabase/client";

/**
 * Motor de sincronización local ↔ Supabase.
 *
 * Principios:
 * - Sin credenciales reales no hay cliente fantasma: todo queda local y se
 *   informa el estado en vez de fallar en silencio.
 * - Toda escritura pasa por la cola (`sync_queue`) con reintentos y backoff
 *   exponencial con tope; los que superan el tope quedan `failed` a la vista.
 * - Antes de subir se "reclaman" los datos locales (`local-user`) para el
 *   usuario real, para cumplir las políticas RLS sin perder lo cargado offline.
 * - Multi-tenant: la pertenencia es por `negocio_id`, NO por `user_id`. La
 *   empleada y la revendedora escriben con su propio uid, pero todo el equipo
 *   comparte el negocio y la dueña ve/contabiliza esas filas. El pull ya no
 *   descarta filas de otro `user_id` del mismo negocio (antes las borraba).
 * - Modo legado (sin `negocio_id` resuelto): se mantiene el filtro histórico
 *   por `user_id` para no mezclar cuentas.
 */

export { isSupabaseConfigured };

/** Reintentos antes de dejar una operación como fallida definitiva. */
export const MAX_REINTENTOS_SYNC = 5;

const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 5 * 60_000;

/**
 * Tablas que se bajan de Supabase.
 *
 * `cash_closures` no está: es contabilidad de la dueña y solo se sube (RLS
 * rechaza a los demás roles, y `cerrarCajaLocal` ya los bloquea antes de
 * encolar). Su merge local con el remoto no tiene caso de uso todavía.
 */
const TABLAS_SYNC: readonly SyncTable[] = [
  "clientes",
  "productos",
  "ventas",
  "venta_items",
  "cuotas",
  "pagos",
  "gastos",
];

/**
 * Fase 150: la lectura de productos baja por la vista que enmascara
 * `precio_costo` para empleadas/revendedoras. Las escrituras siguen yendo a
 * `productos` y no cambian.
 */
function tablaDeLectura(tabla: SyncTable): string {
  return tabla === "productos" ? "productos_equipo" : tabla;
}

/** ¿El error es “la vista/tabla todavía no existe” (migración sin aplicar)? */
function esRelacionInexistente(error: {
  code?: string | null;
  message?: string | null;
}): boolean {
  const codigo = (error.code ?? "").toUpperCase();
  const mensaje = (error.message ?? "").toLowerCase();
  return (
    codigo === "42P01" ||
    codigo === "PGRST205" ||
    mensaje.includes("does not exist") ||
    mensaje.includes("no existe")
  );
}

/**
 * Tablas que pueden no existir todavía en un despliegue (SQL de una fase sin
 * aplicar). Su error de lectura no debe tumbar el pull entero: se tratan como
 * “sin filas”, y como el pull nunca borra cuando no hay filas de un lado, no
 * se pierde nada local.
 */
const TABLAS_OPCIONALES: ReadonlySet<SyncTable> = new Set<SyncTable>(["gastos"]);

export interface ResultadoSincronizacion {
  successCount: number;
  failedCount: number;
  /** Plan 2.5: hijas que esperan a que suba su padre (no gastan reintentos). */
  deferredCount?: number;
  /** Último error real de PostgreSQL/Supabase, si hubo. */
  lastError?: string;
}

export interface SyncState {
  configured: boolean;
  authenticated: boolean;
  online: boolean;
  syncing: boolean;
  pendingCount: number;
  failedCount: number;
  /** Plan 2.5: cambios esperando a que suba la venta/cliente. */
  waitingCount: number;
  lastSyncedAt: string | null;
}

export interface ResultadoSincronizacionCompleta extends ResultadoSincronizacion {
  pullOk: boolean;
  /** true cuando el cooldown evitó ejecutar la sincronización. */
  skipped?: boolean;
}

function esOnline(): boolean {
  return typeof navigator === "undefined" ? false : navigator.onLine;
}

/** Objeto serializable a partir de un payload `unknown` de la cola. */
function comoRegistro(valor: unknown): Record<string, unknown> {
  if (typeof valor === "object" && valor !== null && !Array.isArray(valor)) {
    return valor as Record<string, unknown>;
  }
  return {};
}

function mensajeDeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Error desconocido";
}

async function guardarUltimaSincronizacion(iso: string): Promise<void> {
  await db.settings.put({
    key: LAST_SYNC_KEY,
    value: iso,
    updated_at: iso,
  });
}

/** Encola una operación sin disparar la sincronización (usable dentro de transacciones). */
export async function encolarOperacion(
  tabla: SyncTable,
  accion: SyncAction,
  recordId: string,
  payload: unknown,
): Promise<SyncQueueItem> {
  const ahora = new Date().toISOString();
  const item: SyncQueueItem = {
    id: crypto.randomUUID(),
    table: tabla,
    action: accion,
    recordId,
    payload,
    status: "pending",
    retryCount: 0,
    created_at: ahora,
    updated_at: ahora,
  };

  await db.sync_queue.put(item);
  return item;
}

/** Compatibilidad: encola y, si se puede, sincroniza en segundo plano. */
export async function queueSyncOperation(
  tabla: SyncTable,
  accion: SyncAction,
  recordId: string,
  payload: unknown,
): Promise<void> {
  await encolarOperacion(tabla, accion, recordId, payload);
  intentarSincronizarEnSegundoPlano();
}

/** Dispara un intento de sincronización sin bloquear a quien llama. */
/** Evento global para que la UI muestre el estado de la sincronización auto. */
export const EVENTO_SYNC_AUTOMATICO = "pm:sync-auto";
export type EstadoSyncAutomatico = "idle" | "subiendo" | "ok";

function emitirEstadoSyncAutomatico(estado: EstadoSyncAutomatico): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(EVENTO_SYNC_AUTOMATICO, { detail: { estado } }),
  );
}

let temporizadorSyncAutomatico: ReturnType<typeof setTimeout> | null = null;
/** Marca (ms) del último disparo automático; alimenta el cooldown anti-ráfaga. */
let ultimoDisparoSyncAutomatico: number | null = null;

/**
 * Dispara un intento de sincronización sin bloquear a quien llama.
 *
 * - No muestra toast: si falla, la operación queda en la cola.
 * - Debounce corto (`esperaParaSyncAutomatico`): agrupa varias escrituras de
 *   una misma transacción y arranca a los ~60 ms en vez de 300 ms.
 * - Cooldown: tras un disparo no se inicia otro hasta pasado el intervalo
 *   mínimo (300 ms), para no saturar la red con ráfagas de guardados.
 * - Registra Background Sync para que el SO despierte la PWA al reconectar.
 */
export function intentarSincronizarEnSegundoPlano(): void {
  // Se registra incluso si ahora no hay red: el navegador lo ejecuta al volver.
  void registrarBackgroundSync();

  if (!esOnline() || !isSupabaseConfigured()) return;

  if (temporizadorSyncAutomatico) clearTimeout(temporizadorSyncAutomatico);

  const espera = esperaParaSyncAutomatico(
    Date.now(),
    ultimoDisparoSyncAutomatico,
  );
  temporizadorSyncAutomatico = setTimeout(() => {
    temporizadorSyncAutomatico = null;
    if (!esOnline() || !isSupabaseConfigured()) return;
    ultimoDisparoSyncAutomatico = Date.now();

    emitirEstadoSyncAutomatico("subiendo");
    void syncPendingQueue()
      .then((resultado) => {
        emitirEstadoSyncAutomatico(
          resultado.failedCount > 0 ? "idle" : "ok",
        );
      })
      .catch(() => {
        // El error queda en la cola con su backoff; no se propaga a la UI.
        emitirEstadoSyncAutomatico("idle");
      });
  }, espera);
}

/* -------------------------------------------------------------------------- */
/* Pertenencia del equipo (multi-tenant)                                      */
/* -------------------------------------------------------------------------- */

type ContextoEquipo = EquipoSync;

/**
 * Acceso vigente para decidir la pertenencia de las filas.
 *
 * Si `AccesoProvider` todavía no resolvió (`getAccesoActual()` null), usamos el
 * cache del dispositivo. En el arranque, confundir un equipo multi-tenant con
 * "modo legado" haría que el pull descartara filas de otras cuentas del mismo
 * negocio (las ventas de la empleada).
 */
async function contextoDeEquipo(userId: string): Promise<ContextoEquipo> {
  const acceso: Acceso | null =
    getAccesoActual() ?? (await leerAccesoCache().catch(() => null));

  return { userId, negocioId: acceso?.negocioId ?? null };
}

/** La regla vive en `tenencia.ts` para poder testearla sin Dexie. */
function filaDelEquipo(fila: unknown, contexto: EquipoSync): boolean {
  if (typeof fila !== "object" || fila === null) return false;
  return perteneceAlEquipo(
    fila as { user_id?: string | null; negocio_id?: string | null },
    contexto,
  );
}

/**
 * Reclama las filas locales de una tabla: pasa `user_id` de `local-user` al
 * usuario real y estampa el `negocio_id` que falte.
 */
async function reapropiarTabla<
  T extends { id: string; user_id: string; negocio_id?: string | null },
>(
  tabla: EntityTable<T, "id">,
  userId: string,
  negocioId: string | null,
  ahora: string,
  /** Campo de versión a estampar; `null` para tablas sin versión (pagos). */
  campo: CampoVersion | null = "updated_at",
): Promise<number> {
  let total = 0;

  // 1. Autoría: lo cargado offline pasa a nombre de la cuenta real.
  total += await tabla
    .filter((fila) => fila.user_id === USER_ID_LOCAL)
    .modify((fila) => {
      const registro = fila as unknown as Record<string, unknown>;
      registro.user_id = userId;
      if (campo) registro[campo] = ahora;
    });

  // 2. Negocio: completa las filas viejas (sin tenant). No pisamos un negocio
  //    distinto: podría ser data de otra cuenta que quedó en este dispositivo.
  if (negocioId) {
    total += await tabla
      .filter((fila) => !fila.negocio_id)
      .modify((fila) => {
        const registro = fila as unknown as Record<string, unknown>;
        registro.negocio_id = negocioId;
        if (campo) registro[campo] = ahora;
      });
  }

  return total;
}

/**
 * Reasigna al usuario real los registros creados offline con `local-user`,
 * incluidos los payloads todavía encolados. Devuelve cuántos reclamó.
 *
 * También estampa el `negocio_id` del acceso en las filas y payloads que no lo
 * tengan, para que el push cumpla la pertenencia multi-tenant.
 *
 * Se llama antes de subir (y en el login) para que RLS no rechace los datos.
 */
export async function claimLocalData(userId: string): Promise<number> {
  if (!userId || userId === USER_ID_LOCAL) return 0;
  await openDatabase();
  const ahora = new Date().toISOString();
  const { negocioId } = await contextoDeEquipo(userId);
  let total = 0;

  await db.transaction(
    "rw",
    [
      db.clientes,
      db.productos,
      db.ventas,
      db.venta_items,
      db.cuotas,
      db.pagos,
      db.cash_closures,
      db.gastos,
      db.sync_queue,
    ],
    async () => {
      total += await reapropiarTabla(db.clientes, userId, negocioId, ahora);
      total += await reapropiarTabla(db.productos, userId, negocioId, ahora);
      total += await reapropiarTabla(db.ventas, userId, negocioId, ahora);
      total += await reapropiarTabla(db.venta_items, userId, negocioId, ahora);
      total += await reapropiarTabla(db.cuotas, userId, negocioId, ahora);
      // `pagos` no tiene updated_at: no se le estampa una versión inexistente.
      total += await reapropiarTabla(db.pagos, userId, negocioId, ahora, null);
      total += await reapropiarTabla(db.gastos, userId, negocioId, ahora);
      // Los cierres usan `actualizado_en` como marca de versión.
      total += await reapropiarTabla(
        db.cash_closures,
        userId,
        negocioId,
        ahora,
        "actualizado_en",
      );

      // `creado_por` es UUID en Supabase: "local-user" haría fallar el insert.
      await db.cash_closures
        .filter((fila) => String(fila.creado_por) === USER_ID_LOCAL)
        .modify({ creado_por: userId } as never);

      const pendientes = await db.sync_queue
        .where("status")
        .anyOf("pending", "failed")
        .toArray();

      for (const item of pendientes) {
        const registro = comoRegistro(item.payload);
        const esLocal = registro.user_id === USER_ID_LOCAL;
        const cierreLocal =
          item.table === "cash_closures" &&
          registro.creado_por === USER_ID_LOCAL;
        const faltaNegocio =
          Boolean(negocioId) &&
          (registro.negocio_id === null ||
            registro.negocio_id === undefined ||
            registro.negocio_id === "");

        if (!esLocal && !cierreLocal && !faltaNegocio) continue;

        await db.sync_queue.update(item.id, {
          payload: {
            ...registro,
            ...(esLocal ? { user_id: userId } : {}),
            ...(cierreLocal ? { creado_por: userId } : {}),
            ...(faltaNegocio ? { negocio_id: negocioId } : {}),
          },
          updated_at: ahora,
        });
      }
    },
  );

  return total;
}

let sincronizacionEnCurso: Promise<ResultadoSincronizacion> | null = null;

/**
 * Procesa la cola pendiente contra Supabase.
 *
 * Los reintentos usan backoff exponencial (5 s → 10 s → … hasta 5 min) y se
 * cortan a los `MAX_REINTENTOS_SYNC`; al superarlo la fila queda `failed` con
 * el mensaje de error para mostrarlo en Admin. Las exitosas se eliminan.
 */
export function syncPendingQueue(): Promise<ResultadoSincronizacion> {
  if (sincronizacionEnCurso) return sincronizacionEnCurso;

  sincronizacionEnCurso = ejecutarSincronizacion().finally(() => {
    sincronizacionEnCurso = null;
  });

  return sincronizacionEnCurso;
}

async function ejecutarSincronizacion(): Promise<ResultadoSincronizacion> {
  const sinResultado: ResultadoSincronizacion = {
    successCount: 0,
    failedCount: 0,
  };

  if (!esOnline() || !isSupabaseConfigured()) return sinResultado;

  const cliente = getSupabaseClient();
  if (!cliente) return sinResultado;

  const session = await getSupabaseSession();
  const userId = session?.user?.id;
  if (!userId) return sinResultado;

  try {
    await openDatabase();
  } catch {
    return sinResultado;
  }

  // Si una sincronización anterior se cortó a mitad (cierre de pestaña, móvil),
  // las filas quedaron "syncing" y nunca se reintentarían. Las devolvemos a
  // "pending" para que esta corrida las procese.
  await db.sync_queue
    .where("status")
    .equals("syncing")
    .modify({ status: "pending", updated_at: new Date().toISOString() });

  // Contexto de pertenencia: por negocio (multi-tenant) o por usuario (legado).
  const contexto = await contextoDeEquipo(userId);

  // Fase 28: las empleadas/revendedoras no reciben ni envían `precio_costo`.
  // Al omitirlo en INSERT/UPDATE, PostgreSQL conserva el costo original o
  // aplica el default; además se evita el trigger F19 que rechaza 0/null.
  const acceso = getAccesoActual();
  const omitirCosto = Boolean(acceso && !esAdmin(acceso.rol));

  // Lo cargado offline pasa a nombre del usuario real antes de subir.
  await claimLocalData(userId);

  // Plan 2.5: la cola se lee de IndexedDB por clave primaria (UUID aleatorio),
  // así que hay que ordenarla para que los padres suban antes que sus hijos.
  const pendientes = ordenarColaParaPush(
    await db.sync_queue.where("status").equals("pending").toArray(),
  );

  let successCount = 0;
  let failedCount = 0;
  let deferredCount = 0;
  let lastError: string | undefined;
  const ahoraMs = Date.now();

  // Plan 2.5: estado de padres. La nube manda (S1); el local solo es respaldo.
  interface PadreNube {
    existe: boolean;
    negocio_id: string | null;
    venta_id?: string | null;
  }
  const cacheNube = new Map<string, PadreNube>();
  const padreEnNube = async (
    tabla: "ventas" | "cuotas" | "clientes",
    id: string,
  ): Promise<PadreNube> => {
    const clave = `${tabla}:${id}`;
    const cacheado = cacheNube.get(clave);
    if (cacheado) return cacheado;

    const { data, error } = await cliente
      .from(tabla)
      .select(
        tabla === "cuotas" ? "id, negocio_id, venta_id" : "id, negocio_id",
      )
      .eq("id", id)
      .maybeSingle();

    const fila = (data as Record<string, unknown> | null) ?? null;
    const valor: PadreNube = {
      existe: !error && Boolean(fila),
      negocio_id:
        typeof fila?.negocio_id === "string" ? fila.negocio_id : null,
      venta_id: typeof fila?.venta_id === "string" ? fila.venta_id : null,
    };
    cacheNube.set(clave, valor);
    return valor;
  };

  // Padres con operación en la cola (para priorizarlos si una hija los espera).
  const colaPadre = new Map<string, SyncQueueItem>();
  for (const fila of await db.sync_queue
    .where("status")
    .anyOf("pending", "failed")
    .toArray()) {
    colaPadre.set(`${fila.table}:${fila.recordId}`, fila);
  }

  const REQUEUE_MAX = 2;
  // Padres que ya se encolaron en esta corrida (evita duplicados).
  const padresEncolados = new Set<string>();

  /**
   * Deja el padre listo para el próximo intento: si estaba en backoff le quita
   * la espera; si había fallado lo reencola (máximo 2 veces, S2).
   */
  const priorizarPadre = async (
    tabla: "ventas" | "clientes" | "cuotas",
    recordId: string,
  ): Promise<boolean> => {
    const candidato = colaPadre.get(`${tabla}:${recordId}`);
    const actual = candidato ? await db.sync_queue.get(candidato.id) : null;
    const ahora = new Date().toISOString();

    if (actual) {
      if (actual.status === "failed") {
        const conteo = actual.requeueCount ?? 0;
        if (conteo >= REQUEUE_MAX) return false;
        await db.sync_queue.update(actual.id, {
          status: "pending",
          retryCount: 0,
          requeueCount: conteo + 1,
          nextRetryAt: undefined,
          errorMessage: undefined,
          updated_at: ahora,
        });
        return true;
      }
      if (actual.status === "pending" && actual.nextRetryAt) {
        await db.sync_queue.update(actual.id, {
          nextRetryAt: undefined,
          updated_at: ahora,
        });
      }
      return actual.status === "pending";
    }

    // Sin item en la cola (venta/cliente creada antes del motor): se encola.
    const clave = `${tabla}:${recordId}`;
    if (padresEncolados.has(clave)) return true;

    const local =
      tabla === "ventas"
        ? await db.ventas.get(recordId)
        : tabla === "clientes"
          ? await db.clientes.get(recordId)
          : await db.cuotas.get(recordId);
    if (!local) return false;

    await encolarOperacion(tabla, "INSERT", recordId, local);
    padresEncolados.add(clave);
    return true;
  };

  // S3: esperar al padre sin gastar reintentos.
  const deferirHija = async (item: SyncQueueItem, mensaje: string) => {
    await db.sync_queue.update(item.id, {
      status: "pending",
      errorMessage: mensaje,
      nextRetryAt: new Date(Date.now() + 45_000).toISOString(),
      updated_at: new Date().toISOString(),
    });
    deferredCount += 1;
    lastError = mensaje;
  };

  // S5: error accionable que no entra en loop de reintentos.
  const fallarDirecto = async (item: SyncQueueItem, mensaje: string) => {
    await db.sync_queue.update(item.id, {
      status: "failed",
      errorMessage: mensaje,
      retryCount: Math.max(item.retryCount, MAX_REINTENTOS_SYNC),
      nextRetryAt: undefined,
      updated_at: new Date().toISOString(),
    });
    failedCount += 1;
    lastError = mensaje;
  };

  for (const item of pendientes) {
    if (item.nextRetryAt) {
      const proximo = new Date(item.nextRetryAt).getTime();
      if (Number.isFinite(proximo) && proximo > ahoraMs) continue;
    }

    await db.sync_queue.update(item.id, {
      status: "syncing",
      updated_at: new Date().toISOString(),
    });

    try {
      if (item.action === "DELETE") {
        const { error } = await cliente
          .from(item.table)
          .delete()
          .eq("id", item.recordId);
        if (error) throw new Error(error.message);
      } else {
        const base = { ...comoRegistro(item.payload) };
        if (item.table === "productos" && omitirCosto) {
          delete base.precio_costo;
        }

        // No pisamos la autoría de una fila válida: la empleada escribe con SU
        // uid y cambiarlo la haría pasar por Paula. Solo completamos el
        // placeholder local o un valor vacío.
        const autor = base.user_id;
        const user_id =
          autor === USER_ID_LOCAL ||
          autor === null ||
          autor === undefined ||
          autor === ""
            ? userId
            : autor;

        let registro: Record<string, unknown> = { ...base, user_id };

        // El negocio del acceso completa payloads viejos (filas sin tenant).
        if (
          contexto.negocioId &&
          (registro.negocio_id === null ||
            registro.negocio_id === undefined ||
            registro.negocio_id === "")
        ) {
          registro.negocio_id = contexto.negocioId;
        }

        // Plan 2.5: una hija nunca sube si su padre aún no está en la nube.
        // Espera sin gastar reintentos y prioriza al padre (S1/S3).
        if (esHijaDeVenta(item.table) && contexto.negocioId) {
          const ventaId = String(registro.venta_id ?? "").trim();
          if (!ventaId) {
            await fallarDirecto(
              item,
              `La fila (${item.table}) no tiene venta; no se puede subir.`,
            );
            continue;
          }

          // Para `pagos`, primero tiene que existir la cuota en la nube.
          if (item.table === "pagos") {
            const cuotaId = String(registro.cuota_id ?? "").trim();
            if (!cuotaId) {
              await fallarDirecto(
                item,
                "El pago no tiene cuota; no se puede subir.",
              );
              continue;
            }

            const cuotaNube = await padreEnNube("cuotas", cuotaId);
            if (!cuotaNube.existe) {
              const localCuota = await db.cuotas.get(cuotaId);
              const priorizada =
                localCuota && (await priorizarPadre("cuotas", cuotaId));
              if (!priorizada) {
                await fallarDirecto(
                  item,
                  "La cuota de este pago no está en la nube ni en la cola; reintentá manualmente.",
                );
                continue;
              }
              await deferirHija(item, "Esperando que suba la cuota del pago…");
              continue;
            }

            if (cuotaNube.venta_id && cuotaNube.venta_id !== ventaId) {
              await fallarDirecto(
                item,
                "El pago apunta a una cuota de otra venta. Corregilo y reintentá.",
              );
              continue;
            }
          }

          const ventaNube = await padreEnNube("ventas", ventaId);
          const localVenta = await db.ventas.get(ventaId);
          const decision = evaluarDependenciaHija({
            padreEnNube: ventaNube.existe,
            padreLocal: Boolean(localVenta),
            padreEnCola: colaPadre.has(`ventas:${ventaId}`),
          });

          if (decision === "fallar") {
            await fallarDirecto(
              item,
              `La venta de este cambio (${item.table}) no existe; no se puede subir sin su venta.`,
            );
            continue;
          }

          if (decision === "esperar") {
            const priorizada = await priorizarPadre("ventas", ventaId);
            if (!priorizada) {
              await fallarDirecto(
                item,
                "La venta padre quedó fallida y no se pudo reencolar. Reintentá manualmente.",
              );
              continue;
            }
            await deferirHija(item, "Esperando que suba la venta en la nube…");
            continue;
          }

          // S1: manda el negocio de la venta en la nube.
          registro.negocio_id = ventaNube.negocio_id ?? contexto.negocioId;
        }

        // Plan 2.5: antes de subir una venta, su cliente tiene que existir en
        // la nube y ser del mismo negocio (S4/S5).
        if (item.table === "ventas" && contexto.negocioId) {
          const clienteId = String(registro.cliente_id ?? "").trim();
          const negocioVenta = String(registro.negocio_id ?? "").trim();

          if (!clienteId) {
            await fallarDirecto(
              item,
              "La venta no tiene cliente. Corregila y reintentá.",
            );
            continue;
          }

          const clienteNube = await padreEnNube("clientes", clienteId);
          if (!clienteNube.existe) {
            const localCliente = await db.clientes.get(clienteId);
            const apto = clienteAptoParaVenta(localCliente, getAccesoActual());
            const negocioLocal = String(localCliente?.negocio_id ?? "").trim();
            // Fila legada sin negocio: el acceso lo completa al subir.
            const negocioLocalEfectivo =
              negocioLocal || String(contexto.negocioId ?? "");
            const coincide =
              negocioLocalEfectivo.length > 0 &&
              negocioVenta.length > 0 &&
              negocioLocalEfectivo === negocioVenta;

            if (!apto.ok || !localCliente || !coincide) {
              await fallarDirecto(
                item,
                `No se puede subir la venta: ${
                  apto.mensaje || "el cliente no coincide con el negocio de la venta."
                } Corregí el cliente y reintentá.`,
              );
              continue;
            }

            const priorizado = await priorizarPadre("clientes", clienteId);
            if (!priorizado) {
              await fallarDirecto(
                item,
                "El cliente de esta venta no está en la nube ni en la cola. Reintentá manualmente.",
              );
              continue;
            }
            await deferirHija(item, "Esperando que suba el cliente de la venta…");
            continue;
          }

          if (
            clienteNube.negocio_id &&
            negocioVenta &&
            clienteNube.negocio_id !== negocioVenta
          ) {
            await fallarDirecto(
              item,
              "El cliente de esta venta pertenece a otro negocio. Revisá el cliente y reintentá.",
            );
            continue;
          }
        }

        // D6: un payload pudo encolarse antes de que la RPC de devolución
        // (ventas) o la anulación (pagos) escribiera en la nube. Antes del
        // upsert miramos la fila remota y conservamos lo ya registrado:
        // devolución no se reduce; anulación de pago no se revierte.
        if (item.table === "ventas" || item.table === "pagos") {
          try {
            const { data: remotoActual, error: errorRemoto } = await cliente
              .from(item.table)
              .select("*")
              .eq("id", item.recordId)
              .maybeSingle();
            if (!errorRemoto && remotoActual) {
              const remoto = comoRegistro(remotoActual);
              registro =
                item.table === "ventas"
                  ? protegerDevolucionVenta(registro, remoto)
                  : protegerAnulacionPago(registro, remoto);
            }
          } catch {
            // Si no se puede leer la fila remota, sigue el upsert de siempre.
          }
        }

        // `cash_closures` es contabilidad: RLS solo deja subirlos a la dueña.
        // `cerrarCajaLocal` ya los bloquea para los demás roles; si quedó
        // alguno encolado antes, va a quedar `failed` con el error de RLS.
        //
        // Fase 150: `productos` no puede usar upsert porque `authenticated`
        // ya no tiene SELECT de tabla (solo por columna, sin `precio_costo`).
        if (item.table === "productos") {
          await guardarProductoEnNube(cliente, registro, item.recordId);
        } else {
          const { error } = await cliente.from(item.table).upsert(registro);
          if (error) throw new Error(error.message);
        }
      }

      // Éxito: se marca synced y la limpieza de filas viejas se hace al final.
      await db.sync_queue.update(item.id, {
        status: "synced",
        errorMessage: undefined,
        nextRetryAt: undefined,
        updated_at: new Date().toISOString(),
      });
      successCount += 1;
    } catch (error) {
      failedCount += 1;
      const reintentos = item.retryCount + 1;
      const mensaje = mensajeDeError(error);
      lastError = mensaje;
      const fecha = new Date().toISOString();

      if (reintentos >= MAX_REINTENTOS_SYNC) {
        await db.sync_queue.update(item.id, {
          status: "failed",
          errorMessage: mensaje,
          retryCount: reintentos,
          nextRetryAt: undefined,
          updated_at: fecha,
        });
      } else {
        const espera = Math.min(
          BACKOFF_MAX_MS,
          BACKOFF_BASE_MS * 2 ** item.retryCount,
        );
        await db.sync_queue.update(item.id, {
          status: "pending",
          errorMessage: mensaje,
          retryCount: reintentos,
          nextRetryAt: new Date(Date.now() + espera).toISOString(),
          updated_at: fecha,
        });
      }
    }
  }

  if (successCount > 0) {
    // Limpieza: las operaciones ya sincronizadas no necesitan seguir en la cola.
    await db.sync_queue.where("status").equals("synced").delete();
    await guardarUltimaSincronizacion(new Date().toISOString());
  }

  return { successCount, failedCount, deferredCount, lastError };
}

type ClienteSupabase = NonNullable<ReturnType<typeof getSupabaseClient>>;

/**
 * Guarda un producto sin `upsert`.
 *
 * Fase 150 revocó el SELECT de tabla de `productos` para `authenticated` y
 * dejó grants por columna (sin `precio_costo`). PostgreSQL exige SELECT de
 * tabla para `INSERT ... ON CONFLICT DO UPDATE`; el upsert fallaba con
 * "permission denied for table productos". Acá usamos UPDATE + INSERT:
 *
 * - UPDATE primero: si la fila ya existe, no necesita el SELECT de tabla.
 * - Si el UPDATE afecta 0 filas (fila ausente), INSERT.
 * - Si el INSERT choca con una clave duplicada (reintento de una subida que
 *   sí llegó), se reintenta el UPDATE una vez.
 *
 * El costo sigue protegido: no se agrega ningún permiso SELECT sobre la tabla.
 */
async function guardarProductoEnNube(
  cliente: ClienteSupabase,
  registro: Record<string, unknown>,
  recordId: string,
): Promise<void> {
  const { data, error } = await cliente
    .from("productos")
    .update(registro)
    .eq("id", recordId)
    .select("id");

  if (error) throw new Error(error.message);
  if (Array.isArray(data) && data.length > 0) return;

  const { error: errorInsercion } = await cliente
    .from("productos")
    .insert(registro);
  if (!errorInsercion) return;

  // Reintento idempotente: la fila pudo aparecer por una subida parcial previa.
  if (errorInsercion.code === "23505") {
    const { error: errorReintento } = await cliente
      .from("productos")
      .update(registro)
      .eq("id", recordId);
    if (!errorReintento) return;
    throw new Error(errorReintento.message);
  }

  throw new Error(errorInsercion.message);
}

/** Reinicia los fallidos definitivos y vuelve a intentar. Devuelve cuántos. */
export async function reintentarFallidos(): Promise<number> {
  try {
    await openDatabase();
  } catch {
    return 0;
  }

  const fallidos = await db.sync_queue
    .where("status")
    .equals("failed")
    .toArray();

  for (const item of fallidos) {
    await db.sync_queue.update(item.id, {
      status: "pending",
      errorMessage: undefined,
      retryCount: 0,
      requeueCount: 0,
      nextRetryAt: undefined,
      updated_at: new Date().toISOString(),
    });
  }

  // No disparamos sync acá: el llamador (Sincronizar ahora) lo hace después.
  return fallidos.length;
}

/** Estado real de la sincronización para la pantalla de Cuenta. */
export async function getSyncState(): Promise<SyncState> {
  try {
    await openDatabase();
  } catch {
    return {
      configured: isSupabaseConfigured(),
      authenticated: false,
      online: esOnline(),
      syncing: false,
      pendingCount: 0,
      failedCount: 0,
      waitingCount: 0,
      lastSyncedAt: null,
    };
  }

  const [items, session, ultima] = await Promise.all([
    db.sync_queue.toArray(),
    getSupabaseSession(),
    db.settings.get(LAST_SYNC_KEY),
  ]);

  return {
    configured: isSupabaseConfigured(),
    authenticated: Boolean(session?.user),
    online: esOnline(),
    syncing: sincronizacionEnCurso !== null,
    pendingCount: items.filter(
      (item) => item.status === "pending" || item.status === "syncing",
    ).length,
    failedCount: items.filter((item) => item.status === "failed").length,
    waitingCount: items.filter(
      (item) =>
        item.status === "pending" &&
        String(item.errorMessage ?? "").startsWith("Esperando"),
    ).length,
    lastSyncedAt: ultima?.value ?? null,
  };
}

/**
 * Campo de versión de cada tabla: la mayoría usa `updated_at`.
 *
 * `pagos` no tiene `updated_at` en la base: su único cambio posterior al alta
 * es la anulación, así que se compara por `anulado_en` (su fecha).
 */
type CampoVersion = "updated_at" | "actualizado_en" | "anulado_en";

const VERSION_POR_TABLA: Record<string, CampoVersion> = {
  clientes: "updated_at",
  productos: "updated_at",
  ventas: "updated_at",
  venta_items: "updated_at",
  cuotas: "updated_at",
  pagos: "anulado_en",
  cash_closures: "actualizado_en",
  gastos: "updated_at",
};

interface ContextoMezcla {
  userId: string;
  /** Negocio activo; `null` en modo legado (sin multi-tenant). */
  negocioId: string | null;
  campo: CampoVersion;
  /** ids con cambios activos (pending/syncing): no se pisan ni se borran. */
  protegidos: Set<string>;
  /**
   * ids con operaciones failed. No se borran si son locales-only, pero no
   * impiden que una fila remota existente converja cuando no hay una edición
   * activa en la cola.
   */
  fallidos: Set<string>;
  /** Marca de inicio del pull: lo editado después no se toca. */
  desdeISO: string;
  tabla: SyncTable;
}

function versionDe(fila: unknown, campo: CampoVersion): string {
  if (typeof fila !== "object" || fila === null) return "";
  const valor = (fila as Record<string, unknown>)[campo];
  return typeof valor === "string" ? valor : "";
}

/**
 * Mezcla lo remoto con lo local sin perder cambios.
 *
 * Reglas:
 * 1. Nunca se tocan filas con operaciones pendientes en la cola.
 * 2. Si la local es más nueva, gana la local y se encola para subirla.
 * 3. Si la remota es más nueva (o no hay local), se aplica la remota.
 * 4. Se borran las locales que ya no existen arriba, salvo las protegidas o
 *    editadas después de empezar el pull. Si arriba no hay nada, no se borra.
 */
async function mezclarTabla<
  T extends { id: string; user_id: string; negocio_id?: string | null },
>(
  tabla: EntityTable<T, "id">,
  filasRemotas: unknown[],
  contexto: ContextoMezcla,
): Promise<{ aplicadas: number; conservadas: number; borradas: number }> {
  const {
    userId,
    negocioId,
    campo,
    protegidos,
    fallidos,
    desdeISO,
    tabla: nombre,
  } = contexto;
  const equipo: ContextoEquipo = { userId, negocioId };

  // Nunca mezclamos equipos: lo de otro negocio (o de otra cuenta en modo
  // legado) se descarta. Las filas sin negocio_id son legado y se conservan.
  await tabla
    .filter(
      (fila) => !filaDelEquipo(fila, equipo) && fila.user_id !== USER_ID_LOCAL,
    )
    .delete();

  const locales = await tabla.toArray();
  const localesPorId = new Map(locales.map((fila) => [fila.id, fila]));

  // En multi-tenant la pertenencia es por negocio: entran también las filas
  // que cargó la empleada o la revendedora (mismo negocio, otro user_id).
  const propias = filasRemotas.filter((fila): fila is T =>
    filaDelEquipo(fila, equipo),
  );

  let aplicadas = 0;
  let conservadas = 0;
  const idsRemotos = new Set<string>();

  for (const remota of propias) {
    idsRemotos.add(remota.id);

    if (protegidos.has(remota.id)) {
      conservadas += 1;
      continue;
    }

    const local = localesPorId.get(remota.id);
    const versionLocal = local ? versionDe(local, campo) : "";
    // La local sólo gana si hay una edición ocurrida DURANTE este pull. Un
    // reloj adelantado deja la versión local por encima de la remota para
    // siempre; sin esta cota, cada pull reencolaría la misma fila sin fin.
    if (local && versionLocal > versionDe(remota, campo) && versionLocal >= desdeISO) {
      // Edición local concurrente al pull: se respeta y se encola para subir.
      conservadas += 1;
      // D6: antes de reencolarla, conservar la devolución/anulación que ya
      // está registrada en la nube (el payload local puede ser viejo).
      const registroLocal = comoRegistro(local);
      const fusion =
        nombre === "ventas"
          ? protegerDevolucionVenta(registroLocal, comoRegistro(remota))
          : nombre === "pagos"
            ? protegerAnulacionPago(registroLocal, comoRegistro(remota))
            : registroLocal;
      if (fusion !== registroLocal) {
        await tabla.put(fusion as T);
      }
      await encolarOperacion(nombre, "UPDATE", remota.id, fusion);
      continue;
    }

    await tabla.put(remota);
    aplicadas += 1;
    // Si había una operación failed para esta fila, el remoto ya es la verdad
    // más reciente: retirar el fallo evita que un reintento posterior vuelva
    // a escribir el payload viejo y bloquee la convergencia.
    if (fallidos.has(remota.id)) {
      await db.sync_queue
        .where("recordId")
        .equals(remota.id)
        .filter((item) => item.table === nombre && item.status === "failed")
        .delete();
    }
  }

  // Propagación de borrados: si arriba no hay ninguna fila, no se borra nada
  // (protege el primer sync y los datos cargados sin conexión).
  let borradas = 0;

  if (propias.length > 0) {
    // `id` es string en todas estas tablas; el cast evita pelear con el genérico.
    const tablaCruda = tabla as unknown as EntityTable<
      { id: string; user_id: string },
      "id"
    >;

    for (const local of locales) {
      if (!filaDelEquipo(local, equipo)) continue;
      // Lo cargado offline se reclama al subir; no se borra en un pull.
      if (local.user_id === USER_ID_LOCAL) continue;
      if (idsRemotos.has(local.id)) continue;
      if (protegidos.has(local.id)) continue;
      // Un alta/edición local que nunca llegó a la nube y quedó failed no se
      // borra por propagación: el remoto no la contiene y sería pérdida de datos.
      if (fallidos.has(local.id)) continue;
      if (versionDe(local, campo) >= desdeISO) continue;

      await tablaCruda.delete(local.id);
      borradas += 1;
    }
  }

  return { aplicadas, conservadas, borradas };
}

/**
 * Fase 150: barre el costo cacheado de IndexedDB cuando el rol activo no es
 * admin/dueña ni tiene `ver_precio_costo` habilitado. Es idempotente y no toca
 * la nube. Fase 175: el gestor_catalogo autorizado conserva la copia local
 * para poder leerla offline; si el permiso está apagado, se limpia a 0.
 */
export async function limpiarCostoLocalNoAdmin(): Promise<void> {
  const acceso =
    getAccesoActual() ?? (await leerAccesoCache().catch(() => null));
  if (acceso && puedeVerPrecioCosto(acceso.rol, acceso.verPrecioCosto)) return;

  try {
    await openDatabase();
    await db.productos
      .toCollection()
      .modify((producto) => {
        producto.precio_costo = 0;
      });
  } catch {
    /* sin IndexedDB: no hay nada local que limpiar */
  }
}

/**
 * Baja los datos del negocio (o del usuario en modo legado) y los mezcla con
 * lo local. Devuelve `false` si no hay configuración/sesión/conexión o si
 * falla la red.
 */
export async function pullDataFromSupabase(): Promise<boolean> {
  if (!esOnline() || !isSupabaseConfigured()) return false;

  const cliente = getSupabaseClient();
  if (!cliente) return false;

  const session = await getSupabaseSession();
  const userId = session?.user?.id;
  if (!userId) return false;

  try {
    await openDatabase();
  } catch {
    return false;
  }

  // Se resuelve una sola vez por pull (RLS ya limita las filas que bajan).
  const equipo = await contextoDeEquipo(userId);

  const desdeISO = new Date().toISOString();

  const resultados = await Promise.all(
    TABLAS_SYNC.map((tabla) =>
      cliente.from(tablaDeLectura(tabla)).select("*"),
    ),
  );

  const datos = new Map<SyncTable, unknown[]>();
  let productosLecturaOk = true;
  for (const [indice, resultado] of resultados.entries()) {
    const tabla = TABLAS_SYNC[indice];
    if (resultado.error) {
      // `productos_equipo` es la lectura del catálogo de este pull. Cualquier
      // error (vista ausente, RLS, red) deja los productos desactualizados:
      // seguimos mezclando las demás tablas, pero el pull NO se declara ok.
      if (tabla === "productos") {
        productosLecturaOk = false;
        datos.set(tabla, []);
        continue;
      }
      // Una fase sin aplicar no puede romper toda la sincronización. Sólo la
      // ausencia real de la tabla/vista se tolera; un error de permisos o de
      // red no puede convertirse silenciosamente en "sin filas" y pullOk.
      if (TABLAS_OPCIONALES.has(tabla) && esRelacionInexistente(resultado.error)) {
        datos.set(tabla, []);
        continue;
      }
      return false;
    }
    datos.set(tabla, resultado.data ?? []);
  }

  // pending/syncing: cambios activos; no se pisan ni se borran en este pull.
  const enCola = await db.sync_queue.toArray();
  const protegidos = new Set(
    enCola
      .filter((item) => item.status === "pending" || item.status === "syncing")
      .map((item) => item.recordId),
  );
  // failed no es una edición activa: no bloquea la convergencia de una fila
  // remota, pero sí impide borrar una fila local-only que nunca subió. Si el
  // remoto reemplaza la fila, el fallo se retira en mezclarTabla.
  const fallidos = new Set(
    enCola
      .filter((item) => item.status === "failed")
      .map((item) => item.recordId),
  );

  const contexto = (tabla: SyncTable): ContextoMezcla => ({
    userId,
    negocioId: equipo.negocioId,
    campo: VERSION_POR_TABLA[tabla] ?? "updated_at",
    protegidos,
    fallidos,
    desdeISO,
    tabla,
  });

  await db.transaction(
    "rw",
    [
      db.clientes,
      db.productos,
      db.ventas,
      db.venta_items,
      db.cuotas,
      db.pagos,
      db.cash_closures,
      db.gastos,
      db.sync_queue,
    ],
    async () => {
      await mezclarTabla(db.clientes, datos.get("clientes") ?? [], contexto("clientes"));
      await mezclarTabla(db.productos, datos.get("productos") ?? [], contexto("productos"));
      await mezclarTabla(db.ventas, datos.get("ventas") ?? [], contexto("ventas"));
      await mezclarTabla(db.venta_items, datos.get("venta_items") ?? [], contexto("venta_items"));
      await mezclarTabla(db.cuotas, datos.get("cuotas") ?? [], contexto("cuotas"));
      await mezclarTabla(db.pagos, datos.get("pagos") ?? [], contexto("pagos"));
      await mezclarTabla(db.cash_closures, datos.get("cash_closures") ?? [], contexto("cash_closures"));
      await mezclarTabla(db.gastos, datos.get("gastos") ?? [], contexto("gastos"));
    },
  );

  // Fase 150: aunque el pull ya llega enmascarado, una sesión anterior pudo
  // haber guardado el costo en IndexedDB. Para roles no-admin lo quitamos del
  // dispositivo y se recupera recién si la cuenta pasa a admin/dueña.
  await limpiarCostoLocalNoAdmin();

  if (!productosLecturaOk) return false;

  await guardarUltimaSincronizacion(new Date().toISOString());
  return true;
}

/** Reclama datos locales, sube la cola y baja lo del negocio (o usuario). */
/** Borra las operaciones fallidas definitivas de la cola local. */
export async function limpiarColaErrores(): Promise<number> {
  try {
    await openDatabase();
  } catch {
    return 0;
  }
  return db.sync_queue.where("status").equals("failed").delete();
}

/** Destraba la cola y fuerza una bajada fresca desde Supabase. */
export async function limpiarColaErroresYRecargar(): Promise<{
  eliminados: number;
  pullOk: boolean;
}> {
  const eliminados = await limpiarColaErrores();
  const pullOk = await pullDataFromSupabase();
  return { eliminados, pullOk };
}

export async function sincronizarAhora(): Promise<ResultadoSincronizacionCompleta> {
  let push: ResultadoSincronizacion = { successCount: 0, failedCount: 0 };
  try {
    await openDatabase();
  } catch {
    return { successCount: 0, failedCount: 0, pullOk: false };
  }

  try {
    const session = await getSupabaseSession();
    if (session?.user?.id) await claimLocalData(session.user.id);

    // "Sincronizar ahora" también reintenta los fallidos definitivos; si no,
    // quedarían visibles para siempre en Admin.
    await reintentarFallidos();
  } catch (fallo) {
    return {
      successCount: 0,
      failedCount: 0,
      pullOk: false,
      lastError: mensajeDeError(fallo),
    };
  }

  try {
    push = await syncPendingQueue();
  } catch (fallo) {
    // Un rechazo inesperado tampoco es éxito: se devuelve un resultado fallido
    // para que el badge/toasts no se queden con el último "ok" en memoria.
    push = {
      successCount: 0,
      failedCount: 0,
      lastError: mensajeDeError(fallo),
    };
  }

  let pullOk = false;
  let errorPull: string | undefined;
  try {
    pullOk = await pullDataFromSupabase();
  } catch (fallo) {
    // pullDataFromSupabase puede lanzar por IDB; el resultado debe seguir
    // siendo explícitamente no exitoso y publicado por backgroundSync.
    pullOk = false;
    errorPull = mensajeDeError(fallo);
  }

  return {
    ...push,
    pullOk,
    ...(errorPull && !push.lastError ? { lastError: errorPull } : {}),
  };
}

/**
 * Dispara una sincronización apenas se encola una escritura. El `setTimeout`
 * deja que la transacción de Dexie termine antes de leer la cola.
 */
db.sync_queue.hook("creating", () => {
  setTimeout(() => intentarSincronizarEnSegundoPlano(), 0);
});

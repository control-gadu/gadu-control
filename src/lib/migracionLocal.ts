import { crearConexionDb } from "@/db/dexie";
import { GUEST_DB_NAME, GUEST_USER_ID, getDbNameForUser } from "@/lib/session";

/**
 * Copia los datos del modo invitado a la base de una cuenta.
 *
 * - Se ejecuta una sola vez por dispositivo (la cuenta queda marcada como
 *   dueña de los datos invitados en `session.ts`).
 * - Reescribe `user_id` (y `creado_por` / payloads de sync) al uid real.
 * - Limpia la base invitada para que otra cuenta en el mismo dispositivo no
 *   pueda ver ni reclamar esos datos.
 */
const TABLAS = [
  "clientes",
  "productos",
  "ventas",
  "venta_items",
  "cuotas",
  "pagos",
  "cash_closures",
  "usuarios",
  "sync_queue",
  "user_profile",
  "settings",
] as const;

type FilaGenerica = Record<string, unknown>;

function reescribir(fila: FilaGenerica, userId: string, tabla: string): FilaGenerica {
  const copia: FilaGenerica = { ...fila };

  if ("user_id" in copia) copia.user_id = userId;
  if ("creado_por" in copia && copia.creado_por === GUEST_USER_ID) {
    copia.creado_por = userId;
  }

  if (tabla === "sync_queue" && copia.payload && typeof copia.payload === "object") {
    const payload = { ...(copia.payload as FilaGenerica) };
    if ("user_id" in payload) payload.user_id = userId;
    // ventas/clientes tienen creado_por uuid en Supabase. Si no se reescribe
    // también aquí, el payload heredado del invitado manda "local-user" y el
    // INSERT falla con "invalid input syntax for type uuid" al sincronizar.
    if ("creado_por" in payload && payload.creado_por === GUEST_USER_ID) {
      payload.creado_por = userId;
    }
    copia.payload = payload;
  }

  return copia;
}

export async function migrarDatosInvitadoAUsuario(userId: string): Promise<number> {
  if (typeof window === "undefined") return 0;
  const destinoNombre = getDbNameForUser(userId);
  if (destinoNombre === GUEST_DB_NAME) return 0;

  const origen = crearConexionDb(GUEST_DB_NAME);
  const destino = crearConexionDb(destinoNombre);
  let copiados = 0;

  try {
    await origen.open();
    await destino.open();

    for (const tabla of TABLAS) {
      const filas = (await origen.table(tabla).toArray()) as FilaGenerica[];
      if (!filas.length) continue;

      const normalizadas = filas.map((fila) => reescribir(fila, userId, tabla));
      await destino.table(tabla).bulkPut(normalizadas);
      copiados += normalizadas.length;
    }

    // Los datos ya viven en la base del usuario: vaciamos la invitada.
    for (const tabla of TABLAS) {
      await origen.table(tabla).clear();
    }

    return copiados;
  } finally {
    try {
      destino.close();
    } catch {
      /* ya cerrada */
    }
    try {
      origen.close();
    } catch {
      /* ya cerrada */
    }
  }
}

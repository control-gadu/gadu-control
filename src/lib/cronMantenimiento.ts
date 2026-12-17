import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Tramo C1 — mantenimiento diario vía Vercel Cron.
 *
 * El route sólo debe poder ejecutar estas tres RPC de `service_role` con el
 * límite fijo. No recibe nombres de función, parámetros, texto ni JSON del
 * request: todo lo que se manda a Supabase está fijado acá.
 *
 * La respuesta se sanea: únicamente devuelve conteos numéricos de las RPC,
 * nunca el cuerpo crudo (que podría traer datos de negocios) ni los secretos.
 */

export const LIMITE_MANTENIMIENTO = 200;

export const TAREAS_MANTENIMIENTO = [
  "f4_cerrar_founders_vencidos",
  "f4_cerrar_creditos_pro_vencidos",
  "consolidar_referidos",
] as const;

export type TareaMantenimiento = (typeof TAREAS_MANTENIMIENTO)[number];

export interface ClienteRpcMantenimiento {
  rpc(
    nombre: TareaMantenimiento,
    parametros: { p_limit: number },
  ): PromiseLike<{ data: unknown; error: unknown }>;
}

export interface ResultadoTareaMantenimiento {
  tarea: TareaMantenimiento;
  ok: boolean;
  /** Sólo los contadores públicos de la RPC (nunca datos de negocios). */
  conteos: Record<string, number>;
  /** Código seguro y acotado para diagnóstico; nunca el mensaje crudo. */
  codigoError?: string;
}

export interface ResultadoMantenimientoDiario {
  ok: boolean;
  tareas: ResultadoTareaMantenimiento[];
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return typeof valor === "object" && valor !== null
    ? (valor as Record<string, unknown>)
    : null;
}

function digerir(valor: string): Buffer {
  return createHash("sha256").update(valor, "utf8").digest();
}

/**
 * Valida `Authorization: Bearer <CRON_SECRET>`.
 *
 * - Fail-closed: sin header o sin secreto configurado devuelve `false`.
 * - Compara los SHA-256 con `timingSafeEqual`: ambos buffers miden siempre 32
 *   bytes, así que el tiempo no depende del largo del secreto ni de cuántos
 *   bytes coinciden.
 */
export function autorizacionCronValida(
  authorization: string | null | undefined,
  secreto: string | null | undefined,
): boolean {
  if (
    typeof authorization !== "string" ||
    typeof secreto !== "string" ||
    secreto.length === 0
  ) {
    return false;
  }
  const prefijo = "Bearer ";
  const authLower = authorization.toLowerCase();
  const prefijoLower = prefijo.toLowerCase();
  if (!authLower.startsWith(prefijoLower)) return false;
  const recibido = authorization.slice(prefijo.length).trim();
  if (!recibido) return false;
  return timingSafeEqual(digerir(recibido), digerir(secreto));
}

const CLAVES_CONTEO = ["revisados", "cerrados", "consolidados"] as const;

function conteosSeguros(cuerpo: Record<string, unknown>): Record<string, number> {
  const conteos: Record<string, number> = {};
  for (const clave of CLAVES_CONTEO) {
    const valor = cuerpo[clave];
    if (typeof valor === "number" && Number.isFinite(valor) && valor >= 0) {
      conteos[clave] = valor;
    }
  }
  return conteos;
}

function codigoDeError(error: unknown): string | null {
  const datos = objeto(error);
  const codigo = datos && typeof datos.code === "string" ? datos.code : null;
  if (codigo && /^[A-Za-z0-9_]{1,32}$/.test(codigo)) return codigo;
  return null;
}

/**
 * Ejecuta las tres tareas en orden con `p_limit` fijo. Si una falla (error de
 * Supabase, excepción o `ok:false` en el jsonb), se registra el fallo y se
 * continúa con la siguiente. El resultado global es ok sólo si las tres
 * terminaron bien.
 */
export async function ejecutarMantenimientoDiario(
  cliente: ClienteRpcMantenimiento,
): Promise<ResultadoMantenimientoDiario> {
  const tareas: ResultadoTareaMantenimiento[] = [];

  for (const tarea of TAREAS_MANTENIMIENTO) {
    try {
      const { data, error } = await cliente.rpc(tarea, {
        p_limit: LIMITE_MANTENIMIENTO,
      });
      const cuerpo = objeto(data);
      if (error || !cuerpo || cuerpo.ok !== true) {
        tareas.push({
          tarea,
          ok: false,
          conteos: {},
          codigoError:
            codigoDeError(error) ??
            (cuerpo ? "rpc_no_ok" : "rpc_sin_respuesta"),
        });
        continue;
      }
      tareas.push({
        tarea,
        ok: true,
        conteos: conteosSeguros(cuerpo),
      });
    } catch (error) {
      tareas.push({
        tarea,
        ok: false,
        conteos: {},
        codigoError: codigoDeError(error) ?? "excepcion",
      });
    }
  }

  return { ok: tareas.every((tarea) => tarea.ok), tareas };
}

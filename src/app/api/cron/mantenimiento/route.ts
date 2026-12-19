import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import {
  autorizacionCronValida,
  ejecutarMantenimientoDiario,
} from "@/lib/cronMantenimiento";

/**
 * Tramo C1 — cron diario de mantenimiento (Vercel Cron, `0 7 * * *`).
 *
 * GET /api/cron/mantenimiento
 *
 * La ruta es pública para el middleware (no tiene cookie de sesión), pero el
 * route exige `Authorization: Bearer <CRON_SECRET>` y falla cerrado. Sólo usa
 * variables de entorno del servidor y RPC fijas de service_role; no lee query
 * string, body ni parámetros del request.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function respuesta(cuerpo: unknown, status: number): NextResponse {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const secreto = process.env.CRON_SECRET ?? "";
  if (secreto.trim().length === 0) {
    console.warn("[cron] CRON_SECRET no configurado en el entorno");
    return respuesta({ ok: false, error: "cron_no_configurado" }, 503);
  }
  if (!autorizacionCronValida(request.headers.get("authorization"), secreto)) {
    return respuesta({ ok: false, error: "no_autorizado" }, 401);
  }

  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!url || !serviceKey) {
    console.warn(
      "[cron] Supabase no configurado en el entorno (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).",
    );
    return respuesta({ ok: false, error: "supabase_no_configurado" }, 503);
  }

  try {
    const cliente = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    const resultado = await ejecutarMantenimientoDiario({
      rpc: async (nombre, parametros) => {
        const { data, error } = await cliente.rpc(nombre, parametros);
        return { data, error };
      },
    });
    // Sólo conteos saneados (resultado.tareas nunca trae PII ni secretos).
    if (resultado.ok) {
      console.info("[cron] mantenimiento ok:", JSON.stringify(resultado.tareas));
    } else {
      console.warn(
        "[cron] mantenimiento con fallos:",
        JSON.stringify(resultado.tareas),
      );
    }
    return respuesta(resultado, resultado.ok ? 200 : 500);
  } catch (error) {
    // No devolvemos el error crudo: podría incluir detalles internos.
    console.error(
      "[cron] error interno:",
      error instanceof Error ? error.name : "desconocido",
    );
    return respuesta({ ok: false, error: "error_interno" }, 500);
  }
}

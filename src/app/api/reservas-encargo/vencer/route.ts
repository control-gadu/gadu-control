import { NextResponse } from "next/server";

import {
  estadoReserva,
  momentoEnMs,
  normalizarReservasEncargo,
  type MomentoReserva,
  type ReservaEncargo,
} from "@/lib/reservaEncargo";

/**
 * Vencimiento de reservas por encargo — esqueleto sin SQL.
 *
 * `POST /api/reservas-encargo/vencer`
 *
 * Recibe `{ reservas, ahora? }` (las reservas local-first del dispositivo o de
 * la futura tabla remota), marca como "vencidas" las que pasaron su
 * `vence_en`, y devuelve la lista actualizada. Al dejar de estar vigentes,
 * `stockVisible()` las ignora: el stock visible se libera solo.
 *
 * El endpoint es stateless: no lee ni escribe Supabase, no usa secretos y no
 * persiste nada. La persistencia real del tramo B es local (Dexie/settings) y
 * la corre `useReservasEncargo().vencerReservas()`. Cuando exista la tabla
 * remota (Tramo C), este handler es el lugar para llamar a la RPC de
 * vencimiento con la misma semántica de `estadoReserva`.
 *
 * Respuesta: `{ ok, ahora, vencidas: ids, liberadas, reservas, vigentes }`.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "no-store" } as const;
const MAX_RESERVAS = 1000;

function json(cuerpo: Record<string, unknown>, estado: number = 200) {
  return NextResponse.json(cuerpo, { status: estado, headers: SIN_CACHE });
}

export async function GET() {
  return NextResponse.json(
    { ok: false, error: "Usá POST con { reservas, ahora? }." },
    { status: 405, headers: { ...SIN_CACHE, Allow: "POST" } },
  );
}

export async function POST(request: Request) {
  let texto = "";
  try {
    texto = await request.text();
  } catch {
    return json({ ok: false, error: "No se pudo leer el cuerpo." }, 400);
  }

  let cuerpo: unknown = {};
  if (texto.trim()) {
    try {
      cuerpo = JSON.parse(texto);
    } catch {
      return json({ ok: false, error: "El cuerpo no es JSON válido." }, 400);
    }
  }

  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo)) {
    return json({ ok: false, error: "El cuerpo debe ser un objeto." }, 400);
  }

  const entrada = cuerpo as Record<string, unknown>;
  const crudas = entrada.reservas;

  if (crudas !== undefined && !Array.isArray(crudas)) {
    return json({ ok: false, error: "`reservas` debe ser un arreglo." }, 400);
  }
  if (Array.isArray(crudas) && crudas.length > MAX_RESERVAS) {
    return json(
      { ok: false, error: `Máximo ${MAX_RESERVAS} reservas por pedido.` },
      413,
    );
  }

  const ahoraCrudo = entrada.ahora;
  let momento: MomentoReserva = Date.now();
  if (typeof ahoraCrudo === "string" || typeof ahoraCrudo === "number") {
    momento = ahoraCrudo;
  } else if (ahoraCrudo !== undefined) {
    return json({ ok: false, error: "`ahora` debe ser ISO o milisegundos." }, 400);
  }

  const ms = momentoEnMs(momento);
  if (!Number.isFinite(ms)) {
    return json({ ok: false, error: "La fecha `ahora` no es válida." }, 400);
  }
  const iso = new Date(ms).toISOString();

  const reservas = normalizarReservasEncargo(crudas ?? []);
  const vencidas: string[] = [];

  const actualizadas: ReservaEncargo[] = reservas.map((reserva) => {
    if (
      reserva.estado === "vigente" &&
      estadoReserva(reserva, ms) === "vencida"
    ) {
      vencidas.push(reserva.id);
      return {
        ...reserva,
        estado: "vencida",
        liberada_en: reserva.liberada_en ?? iso,
        updated_at: iso,
      };
    }
    return reserva;
  });

  const vigentes = actualizadas
    .filter((reserva) => estadoReserva(reserva, ms) === "vigente")
    .map((reserva) => reserva.id);

  return json({
    ok: true,
    ahora: iso,
    total: actualizadas.length,
    vencidas,
    liberadas: vencidas.length,
    vigentes,
    reservas: actualizadas,
  });
}

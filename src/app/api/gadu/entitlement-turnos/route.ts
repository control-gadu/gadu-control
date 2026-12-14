import { NextResponse } from "next/server";

import {
  CABECERA_FIRMA,
  CABECERA_SECRETO,
  CABECERA_TIMESTAMP,
  MAX_CUERPO_BYTES,
  consultarEntitlementPorEmail,
  dentroDeVentana,
  entitlementARespuesta,
  firmaValida,
  legadoV1Habilitado,
  parsearCuerpo,
  respuestaRechazo,
  secretoConfigurado,
  segundosDe,
  verificarSecreto,
} from "@/lib/entitlementTurnosServer";

/**
 * Fase 118 · Entitlement de GADU Turnos, servidor a servidor.
 *
 * `POST /api/gadu/entitlement-turnos`
 *
 * - Lo llama el edge function `sync-gadu-pro` de GADU Turnos, nunca el navegador.
 * - Canal: `x-gadu-secret` (obligatorio) + `x-gadu-timestamp` y
 *   `x-gadu-signature` = HMAC-SHA256(`"<timestamp>.<cuerpo crudo>"`).
 *   La firma es obligatoria. El modo v1 (solo secreto) sólo se acepta si
 *   `GADU_ALLOW_LEGACY_V1=true`, para una ventana de migración explícita.
 * - Resuelve el email ya verificado en el JWT de Turnos contra `auth.users`
 *   de Control y devuelve el contrato v1 saneado (sin precios, cupos, CBU,
 *   pagos ni clientes).
 * - Si Supabase o la RPC no están listos: 503 `sin_sql` (el llamador degrada,
 *   no interpreta "freemium").
 *
 * Runtime `nodejs` obligatorio: `node:crypto` y la service_role key no existen
 * en el edge runtime.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "no-store" } as const;

function json(cuerpo: Record<string, unknown>, estado: number = 200) {
  return NextResponse.json(cuerpo, { status: estado, headers: SIN_CACHE });
}

export async function GET() {
  return NextResponse.json(
    respuestaRechazo("metodo_no_permitido", "Usá POST."),
    { status: 405, headers: { ...SIN_CACHE, Allow: "POST" } },
  );
}

export async function POST(req: Request) {
  const secreto = secretoConfigurado();
  if (!secreto) {
    return json(
      respuestaRechazo(
        "no_configurado",
        "Falta GADU_INTERNAL_SECRET (mínimo 24 caracteres) o es demasiado corto.",
      ),
      503,
    );
  }

  if (!verificarSecreto(req.headers.get(CABECERA_SECRETO), secreto)) {
    return json(respuestaRechazo("secreto_invalido"), 401);
  }

  let texto: string;
  try {
    texto = await req.text();
  } catch {
    return json(respuestaRechazo("cuerpo_invalido", "No se pudo leer el cuerpo."), 400);
  }

  if (new TextEncoder().encode(texto).length > MAX_CUERPO_BYTES) {
    return json(respuestaRechazo("cuerpo_invalido", "Cuerpo demasiado grande."), 413);
  }

  // La firma es obligatoria. La v1 sin HMAC queda sólo para una ventana
  // explícita de migración y NUNCA se habilita por defecto.
  const timestamp = req.headers.get(CABECERA_TIMESTAMP);
  const firma = req.headers.get(CABECERA_FIRMA);
  if (timestamp || firma) {
    if (!dentroDeVentana(segundosDe(timestamp))) {
      return json(
        respuestaRechazo("timestamp_invalido", "Timestamp ausente o fuera de ventana."),
        401,
      );
    }
    if (!firmaValida({ secreto, timestamp, firma, cuerpo: texto })) {
      return json(respuestaRechazo("firma_invalida"), 401);
    }
  } else if (!legadoV1Habilitado()) {
    return json(
      respuestaRechazo(
        "firma_requerida",
        "Faltan x-gadu-timestamp y x-gadu-signature. El modo v1 está deshabilitado.",
      ),
      401,
    );
  }

  const cuerpo = parsearCuerpo(texto);
  if (!cuerpo.ok) {
    return json(respuestaRechazo("cuerpo_invalido", cuerpo.detalle), 400);
  }

  const entitlement = await consultarEntitlementPorEmail(
    cuerpo.cuerpo.email,
    cuerpo.cuerpo.controlNegocioId,
  );

  if (!entitlement.ok) {
    // Control sin SQL listo no es "sin beneficio": que el llamador reintente
    // más tarde en vez de cachear un freemium falso.
    const estado = entitlement.motivo === "sin_sql" ? 503 : 200;
    if (estado === 503) {
      console.warn("[gadu/entitlement-turnos] sin SQL:", entitlement.error);
    }
    return json(entitlementARespuesta(entitlement), estado);
  }

  return json(entitlementARespuesta(entitlement));
}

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

/** Log de rechazo: sólo el motivo. Nunca headers, body, email ni secretos. */
function avisarRechazo(motivo: string): void {
  console.warn("[gadu/entitlement-turnos] rechazo:", motivo);
}

export async function GET() {
  avisarRechazo("metodo_no_permitido");
  return NextResponse.json(
    respuestaRechazo("metodo_no_permitido", "Usá POST."),
    { status: 405, headers: { ...SIN_CACHE, Allow: "POST" } },
  );
}

export async function POST(req: Request) {
  const secreto = secretoConfigurado();
  if (!secreto) {
    avisarRechazo("no_configurado");
    return json(
      respuestaRechazo(
        "no_configurado",
        "Falta GADU_INTERNAL_SECRET (mínimo 24 caracteres) o es demasiado corto.",
      ),
      503,
    );
  }

  if (!verificarSecreto(req.headers.get(CABECERA_SECRETO), secreto)) {
    avisarRechazo("secreto_invalido");
    return json(respuestaRechazo("secreto_invalido"), 401);
  }

  let texto: string;
  try {
    texto = await req.text();
  } catch {
    avisarRechazo("cuerpo_invalido");
    return json(respuestaRechazo("cuerpo_invalido", "No se pudo leer el cuerpo."), 400);
  }

  if (new TextEncoder().encode(texto).length > MAX_CUERPO_BYTES) {
    avisarRechazo("cuerpo_invalido");
    return json(respuestaRechazo("cuerpo_invalido", "Cuerpo demasiado grande."), 413);
  }

  // La firma es obligatoria. La v1 sin HMAC queda sólo para una ventana
  // explícita de migración y NUNCA se habilita por defecto.
  const timestamp = req.headers.get(CABECERA_TIMESTAMP);
  const firma = req.headers.get(CABECERA_FIRMA);
  if (timestamp || firma) {
    if (!dentroDeVentana(segundosDe(timestamp))) {
      avisarRechazo("timestamp_invalido");
      return json(
        respuestaRechazo("timestamp_invalido", "Timestamp ausente o fuera de ventana."),
        401,
      );
    }
    if (!firmaValida({ secreto, timestamp, firma, cuerpo: texto })) {
      avisarRechazo("firma_invalida");
      return json(respuestaRechazo("firma_invalida"), 401);
    }
  } else if (!legadoV1Habilitado()) {
    avisarRechazo("firma_requerida");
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
    avisarRechazo("cuerpo_invalido");
    return json(respuestaRechazo("cuerpo_invalido", cuerpo.detalle), 400);
  }

  const entitlement = await consultarEntitlementPorEmail(
    cuerpo.cuerpo.email,
    // controlNegocioId es opcional; si no se envía o es null, se usa el negocio más antiguo
    cuerpo.cuerpo.controlNegocioId ?? null,
  );

  if (!entitlement.ok) {
    if (entitlement.motivo === "sin_sql") {
      // Control sin SQL listo no es "sin beneficio": que el llamador reintente
      // más tarde en vez de cachear un freemium falso. No exponemos el error
      // crudo de Supabase ni en el log ni en la respuesta.
      avisarRechazo("sin_sql");
      return json({ ok: false, motivo: "sin_sql" }, 503);
    }
    avisarRechazo(entitlement.motivo);
    return json(entitlementARespuesta(entitlement));
  }

  console.info("[gadu/entitlement-turnos] ok", {
    plan: entitlement.plan,
    pro: entitlement.pro,
    trial: entitlement.trial,
  });
  return json(entitlementARespuesta(entitlement));
}

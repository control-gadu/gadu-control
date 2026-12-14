/**
 * Puente servidor a servidor GADU Control -> GADU Turnos (Fase 118).
 *
 * SOLO SERVIDOR. Usa `node:crypto` y la `service_role` key de Supabase, así que
 * no puede importarse desde un componente `"use client"` ni desde el navegador.
 *
 * Por qué existe: los dos proyectos tienen Auth SEPARADO. El `auth.users.id` de
 * Turnos no existe en Control, por lo que `mi_entitlement_turnos()` (que depende
 * de `auth.uid()`) no se puede invocar desde el edge function de Turnos.
 * El vínculo es el **email ya verificado en el JWT de Turnos** + un canal
 * autenticado con secreto compartido y HMAC.
 *
 * Reglas del contrato:
 * - Se devuelve el mismo contrato v1 de `entitlementTurnos.ts` en snake_case.
 * - Se descarta cualquier campo extra: nada de precios, cupos, CBU, pagos ni
 *   clientes.
 * - `es_pro` se agrega solo por compatibilidad con la v1 de `sync-gadu-pro`.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

import {
  parseEntitlementTurnos,
  type EntitlementTurnos,
} from "./entitlementTurnos.ts";

/** Cabeceras del canal servidor a servidor. */
export const CABECERA_SECRETO = "x-gadu-secret";
export const CABECERA_TIMESTAMP = "x-gadu-timestamp";
export const CABECERA_FIRMA = "x-gadu-signature";

/** Tolerancia de reloj para `x-gadu-timestamp` (segundos). */
export const MARGEN_RELOJ_SEGUNDOS = 300;

/** Tope del cuerpo del POST (bytes). El body real son ~120 bytes. */
export const MAX_CUERPO_BYTES = 4096;

/** Largo mínimo aceptable del secreto compartido. */
export const MIN_SECRETO = 24;

/** Variable que habilita temporalmente el modo v1 sin firma. */
export const ENV_LEGADO_V1 = "GADU_ALLOW_LEGACY_V1";

/** Motivos de rechazo del endpoint (no son del contrato de entitlement). */
export type MotivoRechazo =
  | "metodo_no_permitido"
  | "no_configurado"
  | "secreto_invalido"
  | "timestamp_invalido"
  | "firma_invalida"
  | "firma_requerida"
  | "cuerpo_invalido";

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Comparación en tiempo constante de dos strings UTF-8. */
function igualesSeguro(a: string, b: string): boolean {
  const izquierda = Buffer.from(a, "utf8");
  const derecha = Buffer.from(b, "utf8");
  if (izquierda.length === 0 || izquierda.length !== derecha.length) {
    return false;
  }
  return timingSafeEqual(izquierda, derecha);
}

/** `GADU_INTERNAL_SECRET` listo para usar, o `null` si falta o es muy corto. */
export function secretoConfigurado(): string | null {
  const valor = (process.env.GADU_INTERNAL_SECRET ?? "").trim();
  return valor.length >= MIN_SECRETO ? valor : null;
}

/**
 * Modo v1 sin HMAC, sólo para una ventana de migración explícita.
 *
 * Por defecto está prohibido. Para habilitarlo hay que declarar
 * `GADU_ALLOW_LEGACY_V1=true`; no se activa por NODE_ENV ni por accidente.
 */
export function legadoV1Habilitado(): boolean {
  return (process.env[ENV_LEGADO_V1] ?? "").trim().toLowerCase() === "true";
}

/** ¿El `x-gadu-secret` recibido es el esperado? */
export function verificarSecreto(
  recibido: string | null | undefined,
  esperado: string,
): boolean {
  if (typeof recibido !== "string" || !recibido.trim()) return false;
  return igualesSeguro(recibido.trim(), esperado);
}

/** `x-gadu-timestamp` en segundos Unix, o `null` si no es numérico. */
export function segundosDe(valor: string | null | undefined): number | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  if (!/^\d{1,12}$/.test(limpio)) return null;
  const numero = Number(limpio);
  return Number.isSafeInteger(numero) ? numero : null;
}

/** ¿El timestamp cae dentro de la tolerancia de reloj? */
export function dentroDeVentana(
  segundos: number | null,
  ahoraMs: number = Date.now(),
  margen: number = MARGEN_RELOJ_SEGUNDOS,
): boolean {
  if (segundos === null) return false;
  const diferencia = Math.abs(ahoraMs / 1000 - segundos);
  return diferencia <= margen;
}

/**
 * Firma HMAC-SHA256 de `"<timestamp>.<cuerpo crudo>"`.
 *
 * Se firma el cuerpo tal como llegó (sin re-serializar) para que Turnos y
 * Control no dependan del orden de las claves del JSON.
 */
export function firmaEsperada(
  secreto: string,
  timestamp: string,
  cuerpo: string,
): string {
  return createHmac("sha256", secreto)
    .update(`${timestamp}.${cuerpo}`, "utf8")
    .digest("hex");
}

/** Valida firma en tiempo constante (hex, sin distinguir mayúsculas). */
export function firmaValida(opciones: {
  secreto: string;
  timestamp: string | null;
  firma: string | null;
  cuerpo: string;
}): boolean {
  const { secreto, timestamp, firma, cuerpo } = opciones;
  if (!timestamp || !firma) return false;
  const esperada = firmaEsperada(secreto, timestamp, cuerpo);
  return igualesSeguro(firma.trim().toLowerCase(), esperada);
}

/** Email normalizado (minúsculas, sin espacios) o `null` si no es válido. */
export function normalizarEmail(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim().toLowerCase();
  if (!limpio || limpio.length > 320) return null;
  return EMAIL.test(limpio) ? limpio : null;
}

/** Cuerpo aceptado por el endpoint. `salon_id` es solo trazabilidad. */
export interface CuerpoEntitlement {
  email: string;
  salonId: string | null;
  controlNegocioId: string | null;
}

export type ResultadoCuerpo =
  | { ok: true; cuerpo: CuerpoEntitlement }
  | { ok: false; detalle: string };

/** Parsea y valida el cuerpo JSON del POST. */
export function parsearCuerpo(texto: string): ResultadoCuerpo {
  if (typeof texto !== "string" || !texto.trim()) {
    return { ok: false, detalle: "Cuerpo vacío." };
  }
  if (new TextEncoder().encode(texto).length > MAX_CUERPO_BYTES) {
    return { ok: false, detalle: "Cuerpo demasiado grande." };
  }

  let crudo: unknown;
  try {
    crudo = JSON.parse(texto);
  } catch {
    return { ok: false, detalle: "JSON inválido." };
  }

  if (typeof crudo !== "object" || crudo === null || Array.isArray(crudo)) {
    return { ok: false, detalle: "Se esperaba un objeto JSON." };
  }

  const fila = crudo as Record<string, unknown>;
  const email = normalizarEmail(fila.email);
  if (!email) return { ok: false, detalle: "Email inválido." };

  const salonCrudo = fila.salon_id ?? fila.salonId;
  const salonId =
    typeof salonCrudo === "string" && UUID.test(salonCrudo.trim())
      ? salonCrudo.trim().toLowerCase()
      : null;

  const negocioCrudo =
    fila.control_negocio_id ??
    fila.controlNegocioId ??
    fila.negocio_id ??
    fila.negocioId;
  let controlNegocioId: string | null = null;
  if (negocioCrudo !== undefined && negocioCrudo !== null) {
    const negocio = String(negocioCrudo).trim();
    if (negocio !== "") {
      if (!UUID.test(negocio)) {
        return { ok: false, detalle: "negocio_id inválido." };
      }
      controlNegocioId = negocio.toLowerCase();
    }
  }

  return { ok: true, cuerpo: { email, salonId, controlNegocioId } };
}

/** Respuesta de error del endpoint. */
export function respuestaRechazo(
  motivo: MotivoRechazo,
  detalle?: string,
): Record<string, unknown> {
  return detalle ? { ok: false, motivo, error: detalle } : { ok: false, motivo };
}

/**
 * Serializa el contrato a snake_case y **solo** con los campos permitidos.
 *
 * `asPro` es el alias de compatibilidad con `sync-gadu-pro` v1, que lee
 * `data.es_pro`. La v2 usa `features.turnos_pro` y puede ignorarlo.
 */
export function entitlementARespuesta(
  entitlement: EntitlementTurnos,
): Record<string, unknown> {
  if (!entitlement.ok) {
    return entitlement.error
      ? { ok: false, motivo: entitlement.motivo, error: entitlement.error }
      : { ok: false, motivo: entitlement.motivo };
  }

  return {
    ok: true,
    version: entitlement.version,
    subject: entitlement.subject,
    negocio_id: entitlement.negocioId,
    plan: entitlement.plan,
    pro: entitlement.pro,
    trial: entitlement.trial,
    source: entitlement.source,
    valid_until: entitlement.validUntil,
    trial_hasta: entitlement.trialHasta,
    features: { turnos_pro: entitlement.features.turnos_pro },
    issued_at: entitlement.issuedAt,
    es_pro: entitlement.pro,
  };
}

function esFuncionInexistente(error: {
  code?: string | null;
  message?: string | null;
} | null | undefined): boolean {
  if (!error) return false;
  const codigo = (error.code ?? "").toUpperCase();
  const mensaje = (error.message ?? "").toLowerCase();
  return (
    codigo === "PGRST202" ||
    codigo === "42883" ||
    codigo === "42P01" ||
    mensaje.includes("could not find the function") ||
    mensaje.includes("does not exist")
  );
}

/** Credenciales de servidor listas o `null` si falta alguna. */
function configuracionServicio(): { url: string; llave: string } | null {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const llave = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.SUPABASE_SERVICE_KEY ??
    ""
  ).trim();
  if (!url || !llave) return null;
  return { url, llave };
}

/**
 * Consulta `entitlement_turnos_por_email(email)` con la service_role key.
 *
 * Nunca lanza: si Supabase o la RPC fallan devuelve `ok:false`, y el llamador
 * degrada sin habilitar Pro.
 */
export async function consultarEntitlementPorEmail(
  email: string,
  negocioId: string | null = null,
): Promise<EntitlementTurnos> {
  const configuracion = configuracionServicio();
  if (!configuracion) {
    return {
      ok: false,
      motivo: "sin_sql",
      error: "Falta SUPABASE_SERVICE_ROLE_KEY o NEXT_PUBLIC_SUPABASE_URL.",
    };
  }

  try {
    const cliente = createClient(configuracion.url, configuracion.llave, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = negocioId
      ? await cliente.rpc("entitlement_turnos_por_email", {
          p_email: email,
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("entitlement_turnos_por_email", {
          p_email: email,
        });

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    return parseEntitlementTurnos(data);
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error:
        fallo instanceof Error
          ? fallo.message
          : "No pudimos leer el entitlement de Turnos.",
    };
  }
}

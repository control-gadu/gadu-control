/**
 * WebAuthn para la Bóveda de Contabilidad.
 *
 * Es una credencial de plataforma (FaceID/TouchID/Windows Hello) atada a este
 * dispositivo. La verificación del PIN sigue siendo la fuente principal; la
 * biometría es un desbloqueo local rápido para la sesión.
 */

const PREFIJO = "pm.boveda.credential.";

function claveCredencial(userId: string, negocioId: string): string {
  return `${PREFIJO}${userId}.${negocioId}`;
}

function aBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binario = "";
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return window.btoa(binario);
}

function desdeBase64(valor: string): ArrayBuffer {
  const binario = window.atob(valor);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) {
    bytes[i] = binario.charCodeAt(i);
  }
  return bytes.buffer as ArrayBuffer;
}

function desafio(): ArrayBuffer {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  return bytes.buffer as ArrayBuffer;
}

export function biometriaSoportada(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials?.create === "function" &&
    typeof navigator.credentials?.get === "function"
  );
}

export function biometriaRegistrada(
  userId: string,
  negocioId: string,
): boolean {
  if (typeof window === "undefined" || !userId || !negocioId) return false;
  try {
    return Boolean(window.localStorage.getItem(claveCredencial(userId, negocioId)));
  } catch {
    return false;
  }
}

export type MotivoFalloBiometria =
  | "no_soportado"
  | "sin_autenticador"
  | "sin_credencial"
  | "credencial_invalida"
  | "not_allowed"
  | "invalid_state"
  | "not_supported"
  | "security"
  | "timeout"
  | "error";

export interface ResultadoBiometria {
  ok: boolean;
  error?: string;
  /** Código estable para que la UI pueda distinguir cancelación de credencial inválida. */
  motivo?: MotivoFalloBiometria;
}

/**
 * `biometriaSoportada()` solo mira que existan las APIs. Este chequeo confirma
 * además que el dispositivo tenga un autenticador de plataforma (huella,
 * FaceID o PIN del sistema) realmente disponible.
 */
export async function autenticadorPlataformaDisponible(): Promise<boolean> {
  if (!biometriaSoportada()) return false;
  const credenciales = window.PublicKeyCredential as typeof PublicKeyCredential & {
    isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean>;
  };
  if (
    typeof credenciales.isUserVerifyingPlatformAuthenticatorAvailable !==
    "function"
  ) {
    return false;
  }
  try {
    return (
      (await credenciales.isUserVerifyingPlatformAuthenticatorAvailable()) ===
      true
    );
  } catch {
    return false;
  }
}

function nombreDeError(error: unknown): string {
  if (error && typeof error === "object" && "name" in error) {
    return String((error as { name?: unknown }).name ?? "");
  }
  return "";
}

function resultadoDeError(
  error: unknown,
  contexto: "registrar" | "desbloquear",
): ResultadoBiometria {
  const nombre = nombreDeError(error);
  if (nombre === "NotAllowedError") {
    return {
      ok: false,
      motivo: "not_allowed",
      error:
        contexto === "registrar"
          ? "No se completó el registro: cancelaste la solicitud o el sistema no permitió usar la biometría. Probá de nuevo."
          : "No se completó la verificación: cancelaste la solicitud, venció el tiempo o este dispositivo ya no tiene la credencial guardada. Probá de nuevo o desbloqueá con el PIN.",
    };
  }
  if (nombre === "InvalidStateError") {
    return {
      ok: false,
      motivo: "invalid_state",
      error:
        contexto === "registrar"
          ? "Este dispositivo ya tiene una credencial registrada para esta cuenta. Quitá la biometría y volvé a activarla si querés reemplazarla."
          : "La credencial de biometría está en un estado inválido. Quitala y volvé a activarla.",
    };
  }
  if (nombre === "NotSupportedError") {
    return {
      ok: false,
      motivo: "not_supported",
      error:
        "Este dispositivo no tiene un autenticador de plataforma disponible para huella o FaceID.",
    };
  }
  if (nombre === "SecurityError") {
    return {
      ok: false,
      motivo: "security",
      error:
        "El dominio actual no es válido para usar biometría. Abrí la app desde su dirección HTTPS habitual.",
    };
  }
  if (nombre === "TimeoutError" || nombre === "AbortError") {
    return {
      ok: false,
      motivo: "timeout",
      error:
        "La verificación de biometría tardó demasiado o se interrumpió. Probá de nuevo.",
    };
  }
  return {
    ok: false,
    motivo: "error",
    error:
      error instanceof Error && error.message
        ? error.message
        : "La biometría no se pudo completar.",
  };
}

export async function registrarBiometria(
  userId: string,
  negocioId: string,
  email: string,
  nombre: string,
): Promise<ResultadoBiometria> {
  if (!biometriaSoportada()) {
    return {
      ok: false,
      motivo: "no_soportado",
      error: "Este dispositivo no soporta biometría o no está en un contexto seguro (HTTPS).",
    };
  }
  if (!(await autenticadorPlataformaDisponible())) {
    return {
      ok: false,
      motivo: "sin_autenticador",
      error:
        "No pudimos confirmar que este dispositivo tenga huella, FaceID o PIN del sistema disponible. Configuralo e intentá de nuevo.",
    };
  }

  try {
    const credencial = (await navigator.credentials.create({
      publicKey: {
        challenge: desafio(),
        rp: {
          id: window.location.hostname,
          name: "GADU Control",
        },
        user: {
          id: new TextEncoder().encode(userId).buffer as ArrayBuffer,
          name: email || "duena",
          displayName: nombre || "Dueña",
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "preferred",
        },
        timeout: 60_000,
        attestation: "none",
      },
    })) as PublicKeyCredential | null;

    if (!credencial) {
      return { ok: false, motivo: "error", error: "No se creó la credencial." };
    }

    window.localStorage.setItem(
      claveCredencial(userId, negocioId),
      aBase64(credencial.rawId),
    );
    return { ok: true };
  } catch (error) {
    return resultadoDeError(error, "registrar");
  }
}

export async function desbloquearConBiometria(
  userId: string,
  negocioId: string,
): Promise<ResultadoBiometria> {
  if (!biometriaSoportada()) {
    return {
      ok: false,
      motivo: "no_soportado",
      error: "Este dispositivo no soporta biometría o no está en HTTPS.",
    };
  }
  if (!(await autenticadorPlataformaDisponible())) {
    return {
      ok: false,
      motivo: "sin_autenticador",
      error:
        "Este dispositivo no tiene huella, FaceID o PIN del sistema disponible. Podés desbloquear con tu PIN.",
    };
  }

  let credencialGuardada: string | null = null;
  try {
    credencialGuardada = window.localStorage.getItem(
      claveCredencial(userId, negocioId),
    );
  } catch {
    /* almacenamiento bloqueado */
  }

  if (!credencialGuardada) {
    return {
      ok: false,
      motivo: "sin_credencial",
      error: "Todavía no registraste biometría en este dispositivo.",
    };
  }

  let idCredencial: ArrayBuffer;
  try {
    idCredencial = desdeBase64(credencialGuardada);
    if (idCredencial.byteLength === 0) throw new Error("credencial vacía");
  } catch {
    return {
      ok: false,
      motivo: "credencial_invalida",
      error:
        "La credencial de biometría guardada en este dispositivo está dañada. Quitala desde Biometría y volvé a activarla.",
    };
  }

  try {
    const credencial = await navigator.credentials.get({
      publicKey: {
        challenge: desafio(),
        allowCredentials: [
          {
            type: "public-key",
            id: idCredencial,
          },
        ],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    if (!credencial) {
      return { ok: false, motivo: "error", error: "No se pudo verificar." };
    }
    const respuesta = credencial as PublicKeyCredential;
    if (
      !respuesta.rawId ||
      aBase64(respuesta.rawId) !== credencialGuardada
    ) {
      return {
        ok: false,
        motivo: "credencial_invalida",
        error:
          "El dispositivo respondió con una credencial distinta a la registrada. Quitala y volvé a activar la biometría.",
      };
    }
    return { ok: true };
  } catch (error) {
    return resultadoDeError(error, "desbloquear");
  }
}

export function olvidarBiometria(userId: string, negocioId: string): void {
  try {
    window.localStorage.removeItem(claveCredencial(userId, negocioId));
  } catch {
    /* almacenamiento bloqueado */
  }
}

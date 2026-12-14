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

export async function registrarBiometria(
  userId: string,
  negocioId: string,
  email: string,
  nombre: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!biometriaSoportada()) {
    return {
      ok: false,
      error: "Este dispositivo no soporta biometría o no está en un contexto seguro (HTTPS).",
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

    if (!credencial) return { ok: false, error: "No se creó la credencial." };

    window.localStorage.setItem(
      claveCredencial(userId, negocioId),
      aBase64(credencial.rawId),
    );
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo registrar la biometría.",
    };
  }
}

export async function desbloquearConBiometria(
  userId: string,
  negocioId: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!biometriaSoportada()) {
    return {
      ok: false,
      error: "Este dispositivo no soporta biometría o no está en HTTPS.",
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
    return { ok: false, error: "Todavía no registraste biometría en este dispositivo." };
  }

  try {
    const credencial = await navigator.credentials.get({
      publicKey: {
        challenge: desafio(),
        allowCredentials: [
          {
            type: "public-key",
            id: desdeBase64(credencialGuardada),
          },
        ],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    return credencial ? { ok: true } : { ok: false, error: "No se pudo verificar." };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "La biometría no se pudo completar.",
    };
  }
}

export function olvidarBiometria(userId: string, negocioId: string): void {
  try {
    window.localStorage.removeItem(claveCredencial(userId, negocioId));
  } catch {
    /* almacenamiento bloqueado */
  }
}

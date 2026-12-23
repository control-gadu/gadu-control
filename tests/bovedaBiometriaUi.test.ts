import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const boveda = readFileSync(
  new URL("../src/components/balance/balance-vault.tsx", import.meta.url),
  "utf8",
);

test("estado de PIN: timeout explícito y error sin fingir que hay que crear PIN", () => {
  assert.match(boveda, /import \{ conTimeout \} from "@\/lib\/conTimeout"/);
  assert.match(boveda, /const BOVEDA_ESTADO_PIN_TIMEOUT_MS = 8_000/);
  assert.match(
    boveda,
    /conTimeout\(\s*estadoPinSeguridad\(negocioId\),\s*BOVEDA_ESTADO_PIN_TIMEOUT_MS,/,
  );
  assert.match(boveda, /setErrorEstadoPin\(/);
  assert.match(boveda, /setConsultandoPin\(false\)/);
  // Ante fallo de red/RPC el estado queda desconocido (null), nunca "sin PIN".
  assert.doesNotMatch(boveda, /setTienePin\(false\)/);

  const inicio = boveda.indexOf("const consultarEstadoPin = useCallback(async () => {");
  const fin = boveda.indexOf("}, [usuarioId, negocioId]);", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const helper = boveda.slice(inicio, fin);
  assert.match(helper, /setTienePin\(null\)/);
  assert.match(helper, /setPuedeBiometria\(false\)/);
  assert.match(helper, /setListo\(true\)/);
});

test("error de estado: muestra Reintentar y deja el PIN disponible", () => {
  assert.match(
    boveda,
    /role="alert"[\s\S]{0,700}No pudimos verificar el estado de la Bóveda/,
  );
  assert.match(boveda, /Mientras tanto, podés desbloquear con tu PIN\./);
  assert.match(boveda, /onClick=\{\(\) => void consultarEstadoPin\(\)\}/);
  assert.match(boveda, />\s*Reintentar\s*</);
  // El error de estado no debe activar el formulario de "crear PIN".
  assert.match(
    boveda,
    /const creandoPin = tienePin === false \|\| modoRecuperacion;/,
  );
});

test("sin biometría automática: la única llamada está en el handler del botón", () => {
  assert.doesNotMatch(boveda, /intentoBiometrico/);
  const llamadas = boveda.match(/desbloquearConBiometria\(/g) ?? [];
  assert.equal(llamadas.length, 1);
  assert.doesNotMatch(boveda, /desbloquearConBiometria\(usuarioId, negocioId\)\.then/);

  const inicio = boveda.indexOf("const usarBiometria = async () => {");
  const fin = boveda.indexOf("const recuperar = async", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  assert.match(
    boveda.slice(inicio, fin),
    /desbloquearConBiometria\(usuarioId, negocioId\)/,
  );
});

test("plataforma real: el botón depende del chequeo asíncrono y hay ayuda clara", () => {
  assert.match(boveda, /autenticadorPlataformaDisponible/);
  assert.match(boveda, /plataformaDisponible === true/);
  assert.match(boveda, /setPlataformaDisponible\(disponible\)/);
  assert.match(
    boveda,
    /Este dispositivo no tiene huella, FaceID o PIN del sistema disponible\. Usá tu PIN para entrar\./,
  );
  assert.match(
    boveda,
    /Verificando si este dispositivo tiene biometría disponible…/,
  );
});

test("motivo WebAuthn: credencial inválida se limpia y ofrece reactivar; not_allowed no borra", () => {
  const inicio = boveda.indexOf("const usarBiometria = async () => {");
  const fin = boveda.indexOf("const recuperar = async", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const cuerpo = boveda.slice(inicio, fin);

  assert.match(cuerpo, /resultado\.motivo === "credencial_invalida"/);
  assert.match(cuerpo, /resultado\.motivo === "sin_credencial"/);
  assert.match(cuerpo, /olvidarBiometria\(usuarioId, negocioId\)/);
  assert.match(cuerpo, /setPuedeBiometria\(false\)/);
  assert.match(cuerpo, /setBiometriaRequiereRegistro\(true\)/);
  assert.doesNotMatch(cuerpo, /motivo === "not_allowed"/);
  assert.match(cuerpo, /setBiometriaRequiereRegistro\(false\)/);

  assert.match(boveda, /href="\/perfil"/);
  assert.match(boveda, /Volver a activar en Perfil/);
});

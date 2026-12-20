import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * C-01 — handoff de impersonación.
 * Tests de contrato: no hay DOM para simular localStorage completo.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const soporte = leer("src/lib/impersonacionNube.ts");
const banner = leer("src/components/superadmin/banner-soporte.tsx");
const salida = leer("src/lib/sesionSalida.ts");
const sessionGuard = leer("src/components/auth/SessionGuard.tsx");
const authGate = leer("src/components/auth/AuthGate.tsx");

test("el handoff no guarda tokens de superadmin ni los restaura", () => {
  assert.match(soporte, /sessionStorage\.getItem\(SOPORTE_KEY\)/);
  assert.match(soporte, /sessionStorage\.setItem\(SOPORTE_KEY/);
  assert.match(
    soporte,
    /window\.localStorage\.removeItem\(SOPORTE_KEY\)/,
  );
  assert.doesNotMatch(soporte, /localStorage\.setItem\(SOPORTE_KEY/);
  assert.doesNotMatch(soporte, /setSession/);
  assert.doesNotMatch(soporte, /salirDeSoporte/);
  assert.doesNotMatch(soporte, /accessToken:\s*tokens/);
  assert.doesNotMatch(soporte, /refreshToken:\s*tokens/);
});

test("la cuenta impersonada no puede restaurar al superadmin", () => {
  assert.match(banner, /cerrarSesionCompleta/);
  assert.doesNotMatch(banner, /salirDeSoporte/);
  assert.doesNotMatch(banner, /\/superadmin/);
});

test("la sesión se limpia en todos los cierres de sesión", () => {
  assert.match(salida, /limpiarSesionSoporte\(\)/);
  assert.match(sessionGuard, /limpiarSesionSoporte\(\)/);
  assert.match(authGate, /limpiarSesionSoporte\(\)/);
});

test("el banner valida que la cuenta activa sea la impersonada", () => {
  assert.match(banner, /sesionSoporteCoincide/);
  assert.match(banner, /soporteVigente/);
  assert.match(banner, /limpiarSesionSoporte/);
});

test("se conserva la validación por usuario o email del target", () => {
  assert.match(soporte, /targetUserId/);
  assert.match(soporte, /targetEmail/);
  assert.match(soporte, /emailActual/);
  assert.match(soporte, /emailObjetivo/);
});

test("etiquetaAccion para impersonacion_fin muestra texto correcto", () => {
  const leer = (ruta: string) =>
    readFileSync(new URL("../" + ruta, import.meta.url), "utf8");
  const pagina = leer("src/components/cuenta/registro-accesos.tsx");
  // Verificar directamente los strings en el source (UTF-8 real con acentos)
  assert.match(pagina, /Soporte salió del sistema/);
  assert.match(pagina, /Soporte ingresó al sistema/);
  assert.match(pagina, /Soporte consultó tu cuenta/);
  // Y que la funcion tiene los 3 branches
  const fnStart = pagina.indexOf("function etiquetaAccion");
  const fnEnd = pagina.indexOf("export function RegistroAccesos", fnStart);
  assert.ok(fnStart >= 0 && fnEnd > fnStart);
  const fnBody = pagina.slice(fnStart, fnEnd);
  assert.match(fnBody, /impersonacion_fin/);
  assert.match(fnBody, /impersonacion_inicio/);
  assert.match(fnBody, /soporte_ver_cuenta/);
});

test("el banner cierra automáticamente la sesión de soporte al vencer los 15 min", () => {
  assert.match(banner, /!soporteVigente\(actual\)/);
  assert.match(banner, /finalizarSesionSoporte\(\)/);
  assert.match(banner, /cerrarSesionCompleta\(\{ omitirFinalizarSoporte: true \}\)/);
});

test("el cierre automático solo aplica cuando la sesión de Supabase coincide con el target", () => {
  assert.match(banner, /sesionSoporteCoincide\(actual, sesionSupabase\.user\)/);
});

test("el cierre automático tiene guarda anti-bucle para no disparar dos veces", () => {
  assert.match(banner, /useRef\(false\)/);
  assert.match(banner, /cerrandoRef/);
});

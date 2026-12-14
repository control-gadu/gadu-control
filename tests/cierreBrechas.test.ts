import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * Cierre de brechas A-02 / A-03 / A-07.
 * Tests de contrato: no reemplazan una prueba E2E de la Edge Function.
 */

test("A-02: el banner finaliza la impersonación antes de cerrar la sesión", () => {
  const banner = leer("src/components/superadmin/banner-soporte.tsx");
  const soporte = leer("src/lib/impersonacionNube.ts");
  const salida = leer("src/lib/sesionSalida.ts");

  assert.match(banner, /finalizarSesionSoporte\(\)/);
  assert.match(
    banner,
    /finalizarSesionSoporte\(\)[\s\S]*cerrarSesionCompleta\(/,
  );
  assert.match(soporte, /accion:\s*"finalizar"/);
  assert.match(soporte, /impersonacion_id/);
  assert.match(soporte, /ya_finalizada/);
  assert.match(soporte, /finalizada_por/);
  assert.match(salida, /omitirFinalizarSoporte/);
  assert.match(salida, /finalizarSesionSoporte\(\)/);
});

test("A-02: la Edge permite al target cerrar su propia sesión y audita el fin", () => {
  const edge = leer("supabase/functions/impersonar/index.ts");

  assert.match(edge, /target_user_id/);
  assert.match(edge, /const esTarget/);
  assert.match(edge, /finalizada_por:\s*cerroTarget \? "target" : "superadmin"/);
  assert.match(edge, /accion:\s*"impersonacion_fin"/);
  assert.match(edge, /estado:\s*"finalizada"/);
  assert.match(edge, /finalizada_por_user_id/);
  assert.match(edge, /audit_log/);
});

test("A-02: no se reintroducen tokens de retorno ni localStorage", () => {
  const soporte = leer("src/lib/impersonacionNube.ts");
  const banner = leer("src/components/superadmin/banner-soporte.tsx");

  assert.doesNotMatch(soporte, /localStorage\.setItem\(SOPORTE_KEY/);
  assert.doesNotMatch(soporte, /setSession\(/);
  assert.doesNotMatch(banner, /localStorage\.setItem/);
  assert.doesNotMatch(banner, /setSession\(/);
  assert.doesNotMatch(banner, /\/superadmin/);
});

test("A-03: Registro de Accesos describe el alcance real del soporte", () => {
  const registro = leer("src/components/cuenta/registro-accesos.tsx");

  assert.doesNotMatch(registro, /no permite leer tus ventas, pagos ni\s+datos de clientas/);
  assert.match(registro, /puede ver y modificar los datos/);
  assert.match(registro, /opera con la sesión de la cuenta/);
  assert.match(registro, /queda auditado/);
});

test("A-07: el fallback de planes no publica tarifas hardcodeadas", () => {
  const planes = leer("src/lib/planesComerciales.ts");
  const inicio = leer("src/app/inicio/page.tsx");
  const demo = leer("src/app/demo/page.tsx");
  const registro = leer("src/app/registro/page.tsx");

  assert.doesNotMatch(planes, /return base/);
  assert.match(planes, /if \(!planesNube \|\| planesNube\.length === 0\) return \[\]/);
  for (const contenido of [inicio, demo, registro]) {
    assert.doesNotMatch(contenido, /35_000|70_000|35\.000|70\.000/);
  }
});

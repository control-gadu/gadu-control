import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Fases 1 y 2 — overlays no bloqueantes y nav estable mientras resuelve el rol.
 *
 * Son contratos de fuente: el repo no tiene runner DOM.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const globalLoading = leer("src/components/layout/GlobalLoading.tsx");
const intro = leer("src/components/layout/IntroSplash.tsx");
const bottom = leer("src/components/layout/bottom-nav.tsx");
const rail = leer("src/components/layout/rail-nav.tsx");
const suscripcion = leer("src/components/auth/SuscripcionProvider.tsx");
const campana = leer("src/components/notificaciones/campana.tsx");

test("los velos no bloquean clics y la intro usa refs vigentes", () => {
  assert.match(globalLoading, /pointer-events-none fixed inset-0/);
  assert.match(intro, /pointer-events-none fixed inset-0/);
  assert.match(intro, /visibleRef/);
  assert.match(intro, /fadingRef/);
  assert.match(intro, /document\.addEventListener\("click", cerrar/);
});

test("los overlays condicionales se cierran al cambiar de ruta", () => {
  assert.match(suscripcion, /setAvisoAbierto\(false\)/);
  assert.match(suscripcion, /\}, \[pathname\]\)/);
  assert.match(campana, /setAbierto\(false\)/);
  assert.match(campana, /\}, \[pathname\]\)/);
});

test("la nav no simula admin mientras carga el rol", () => {
  for (const nav of [bottom, rail]) {
    assert.match(nav, /const esperandoRol = cargando && !rol/);
    assert.match(nav, /aria-busy=\{esperandoRol/);
    assert.match(nav, /pointer-events-none/);
    assert.doesNotMatch(nav, /rol \?\? \(cargando \? "admin" : null\)/);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tests de integración: la página /combos usa el guard correcto.
 * No ejecuta la app; solo verifica el código fuente (estáticos).
 */

const page = readFileSync(
  new URL("../src/app/combos/page.tsx", import.meta.url),
  "utf8",
);

test("/combos importa y usa puedeGestionarCombos", () => {
  assert.match(page, /import.*puedeGestionarCombos/);
  assert.match(page, /from ".\/lib\/accesoActual"/);
});

test("El guard usa puedeGestionarCombos con rol, planPro y planCodigo", () => {
  assert.match(page, /const \{ rol, planPro, planCodigo/);
  assert.match(page, /const puedeGestionar = puedeGestionarCombos\(rol, planCodigo, planPro\)/);
});

test("El guard usa puedeGestionar (no editarProductos) para cargar y renderizar", () => {
  assert.match(page, /if \(!puedeGestionar\) return;/);
  assert.match(page, /if \(!puedeGestionar\) return;/);
  assert.doesNotMatch(page, /if \(!editarProductos\) return;/);
});

test("El mensaje de SinPermiso menciona Pro, Premium y Founder", () => {
  assert.match(page, /Pro, Premium o Founder/);
  // La codificación UTF-8 puede verse como dueÃ±a / empleada en el raw
  assert.match(page, /due.{1,2}a o una empleada/);
});

test("No usa editarProductos en la lógica de combos", () => {
  // El destructuring ya no debe traer editarProductos
  assert.doesNotMatch(page, /editarProductos/);
});

test("El mensaje de SinPermiso es claro y accionable", () => {
  assert.match(page, /Los combos los crean la due.{1,2}a o una empleada/);
  assert.match(page, /requieren plan Pro, Premium o Founder/);
});

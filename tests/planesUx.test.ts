import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tramo B — conversión y UX de planes.
 *
 * No hay runner DOM: se protege el cableado de CTAs, guards de Founder/staff y
 * el copy de garantía. La lógica pura de límites vive en `planPro.test.ts`.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const trial = leer("src/components/suscripcion/TrialProCard.tsx");
const contratar = leer("src/components/suscripcion/contratar-plan.tsx");
const pagina = leer("src/app/suscripcion/page.tsx");
const planPro = leer("src/lib/planPro.ts");

test("el CTA del trial lleva a Pro 30 días y conserva el origen", () => {
  assert.match(trial, /\/suscripcion\?plan=pro&dias=30#contratar-plan/);
  assert.match(trial, /href=\{hrefPlan\}/);
  assert.match(trial, /rutaConOrigen\(/);
});

test("el trial se oculta para staff y Founder", () => {
  assert.match(trial, /if \(!esAdmin\) return null/);
  assert.match(trial, /if \(suscripcion\.esLifetime \|\|/);
  assert.match(trial, /if \(!esPrueba && !esFreemium\) return null/);
  assert.match(pagina, /esAdmin=\{esAdmin\}/);
});

test("ContratarPlan no se muestra a Founder y la garantía es solo Pro", () => {
  assert.match(contratar, /if \(esFounder\) return null/);
  assert.match(contratar, /garantia: esPlanPro/);
  assert.match(contratar, /\{esPlanPro \? \(/);
  assert.match(contratar, /Garantía de 20 días/);
  assert.match(pagina, /esFounder=\{esFounder\}/);
});

test("el copy comercial coincide con 3 diseños Pro y 8 Premium", () => {
  assert.match(planPro, /3 temas y 3 diseños/);
  assert.match(planPro, /12 temas y 8 diseños/);
});

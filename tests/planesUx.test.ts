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

test("el flag global apagado oculta solo la oferta; conserva prueba activa y 'ya usada'", () => {
  assert.match(trial, /habilitada = false/);
  assert.match(trial, /if \(!habilitada\) return null;/);
  assert.match(pagina, /habilitada=\{pruebaProHabilitada\}/);
  assert.match(pagina, /consultarPruebaProGlobal/);

  const posActiva = trial.indexOf("if (esPrueba) {");
  const posUsada = trial.indexOf("if (usada) {");
  const posGate = trial.indexOf("if (!habilitada) return null;");
  const posOferta = trial.indexOf("Iniciar prueba Pro");
  assert.ok(posActiva >= 0, "no encontré el estado de prueba activa");
  assert.ok(posUsada > posActiva, "el estado 'ya usada' debe ir después del activo");
  assert.ok(posGate > posUsada, "el gate debe quedar después de activa/usada");
  assert.ok(posOferta > posGate, "el CTA de iniciar debe quedar después del gate");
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

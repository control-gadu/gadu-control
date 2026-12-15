import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const modal = leer("src/components/suscripcion/PlanProModal.tsx");
const pagina = leer("src/app/mi-pagina/page.tsx");

test("el modal de /mi-pagina puede mostrar Pro y Premium juntos", () => {
  assert.match(modal, /mostrarActual\?: boolean/);
  assert.match(
    modal,
    /const mostrarPro = planActual !== "pro" \|\| mostrarActual/,
  );
  assert.match(
    modal,
    /const mostrarPremium = planActual !== "premium" \|\| mostrarActual/,
  );
  assert.match(modal, /plan="pro"/);
  assert.match(modal, /plan="premium"/);
  assert.match(
    pagina,
    /<PlanUpgradeModal[\s\S]{0,240}mostrarActual/,
  );
});

test("el plan actual se marca y no muestra una activación duplicada", () => {
  assert.match(modal, /Tu plan actual/);
  assert.match(modal, /esActual=\{planActual === "pro"\}/);
  assert.match(modal, /esActual=\{planActual === "premium"\}/);
  assert.match(modal, /aria-disabled="true"/);
});

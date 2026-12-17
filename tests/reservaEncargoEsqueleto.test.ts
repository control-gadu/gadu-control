import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * Tramo B — contrato estático del esqueleto de reserva por encargo.
 * La lógica de fechas y stock está cubierta en `reservaEncargo.test.ts`.
 */

const hook = leer("src/hooks/useReservasEncargo.ts");
const modal = leer("src/components/ventas/reserva-encargo-modal.tsx");
const ruta = leer("src/app/api/reservas-encargo/vencer/route.ts");
const doc = leer("docs/reserva-encargo-tramo-b.md");

test("el hook local-first expone las cuatro operaciones del ciclo de vida", () => {
  assert.match(hook, /export function useReservasEncargo/);
  assert.match(hook, /crearReserva/);
  assert.match(hook, /vencerReservas/);
  assert.match(hook, /convertirReserva/);
  assert.match(hook, /liberarReserva/);
  assert.match(hook, /db\.settings/);
  assert.match(hook, /reservas\.encargo\.v1/);
});

test("el modal tiene selector 5h / 10h / Personalizado y botón Reservar", () => {
  assert.match(modal, /Reservar por encargo/);
  assert.match(modal, /label: "5h"/);
  assert.match(modal, /label: "10h"/);
  assert.match(modal, /label: "Personalizado"/);
  assert.match(modal, /Reservar/);
  assert.match(modal, /useReservasEncargo/);
  assert.match(modal, /role="radiogroup"/);
  assert.match(modal, /aria-checked=\{activo\}/);
});

test("el endpoint de vencimiento exporta POST y usa la lógica pura", () => {
  assert.match(ruta, /export async function POST/);
  assert.match(ruta, /estadoReserva/);
  assert.match(ruta, /normalizarReservasEncargo/);
  assert.match(ruta, /reservas/);
});

test("la documentación del Tramo C apunta a catalogo.ts y ventas/nueva", () => {
  assert.match(doc, /src\/lib\/catalogo\.ts/);
  assert.match(doc, /productosVisibles/);
  assert.match(doc, /src\/app\/ventas\/nueva\/page\.tsx/);
  assert.match(doc, /convertirReserva/);
  assert.match(doc, /stockVisible/);
});

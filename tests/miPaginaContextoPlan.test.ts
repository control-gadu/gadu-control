import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * A/B/C — aislamiento de cuenta, retorno a Turnos y estado de plan en /mi-pagina.
 *
 * Contratos de fuente: el repo no tiene runner DOM.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const guard = leer("src/components/auth/SessionGuard.tsx");
const pagina = leer("src/app/mi-pagina/page.tsx");

test("cambiar de cuenta real no hereda el puente de Turnos", () => {
  assert.match(
    guard,
    /if \(activo && activo !== GUEST_USER_ID\) \{[\s\S]{0,160}limpiarPuenteTodo\(\)/,
  );
  assert.match(
    guard,
    /if \(activo && activo !== GUEST_USER_ID\) \{[\s\S]{0,220}limpiarAvisoTurnos\(\)/,
  );
});

test("/mi-pagina reconoce origen=turnos sin puente y ofrece volver", () => {
  assert.match(pagina, /new URLSearchParams\(window\.location\.search\).*"origen"/);
  assert.match(pagina, /const urlVolverTurnos = urlTurnosDesdeControl\(/);
  assert.match(pagina, /Volver a GADU Turnos/);
  assert.match(pagina, /avisoTurnos \|\| origenTurnos/);
});

test("/mi-pagina no muestra bloqueo falso mientras carga plan/publicación", () => {
  assert.match(pagina, /cargando: cargandoSuscripcion/);
  assert.match(pagina, /cargando: cargandoAcceso/);
  assert.match(pagina, /const cargandoEstado/);
  assert.match(
    pagina,
    /mostrarAvisoNoPublicada =\s*!cargandoEstado &&/,
  );
  assert.match(pagina, /Cargando estado…/);
  assert.match(pagina, /esPruebaPro/);
});

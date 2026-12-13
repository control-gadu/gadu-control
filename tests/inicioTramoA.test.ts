import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tramo A — /inicio con sesión, acceso desde la app y 10 FAQ.
 * Sin SQL: sólo contrato de UI.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const acceso = leer("src/components/landing/inicio-acceso.tsx");
const railNav = leer("src/components/layout/rail-nav.tsx");

test("/inicio tiene exactamente 10 preguntas frecuentes", () => {
  assert.equal(
    (inicio.match(/pregunta:\s*(?:"|\n)/g) ?? []).length,
    10,
  );
  assert.match(inicio, /¿Pueden cargarme el catálogo\?/);
  assert.match(inicio, /enviar fotos, Excel o CSV/);
  assert.match(inicio, /visita al local/);
  assert.match(inicio, /cotiza a mano/);
  assert.match(inicio, /¿Cómo pido soporte o reporto una falla\?/);
  assert.match(inicio, /ticket/);
});

test("/inicio usa el acceso sensible a sesión sin bloquear la landing", () => {
  assert.match(inicio, /<InicioAcceso/);
  assert.match(acceso, /getSupabaseSessionConTiempo/);
  assert.match(acceso, /href="\/"/);
  assert.match(acceso, /suscripcionHref/);
  assert.match(acceso, /Volver al panel/);
  assert.match(acceso, /Iniciar sesión/);
  assert.match(acceso, /Empezar gratis/);
});

test("la app tiene acceso directo a /inicio desde el riel", () => {
  assert.match(railNav, /href="\/inicio"/);
  assert.match(railNav, /Ver landing y videos/);
});

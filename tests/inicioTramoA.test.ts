import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * /inicio con sesión, acceso desde la app, FAQ y bloque de seguridad.
 * Sin SQL: sólo contrato de UI.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const acceso = leer("src/components/landing/inicio-acceso.tsx");
const railNav = leer("src/components/layout/rail-nav.tsx");

test("/inicio incluye las preguntas frecuentes comerciales y de seguridad", () => {
  assert.equal(
    (inicio.match(/pregunta:\s*(?:"|\n)/g) ?? []).length,
    16,
  );
  assert.match(inicio, /¿Pueden cargarme el catálogo\?/);
  assert.match(inicio, /enviar fotos, Excel o CSV/);
  assert.match(inicio, /visita al local/);
  assert.match(inicio, /cotiza a mano/);
  assert.match(inicio, /¿Cómo pido soporte o reporto una falla\?/);
  assert.match(inicio, /ticket/);
  assert.match(inicio, /¿GADU reemplaza mi WhatsApp\?/);
  assert.match(inicio, /¿Qué pasa si no renuevo, bajo o pauso\?/);
  assert.doesNotMatch(inicio, /prueba Pro|prueba opt-in|15 días/i);
  assert.match(inicio, /¿Qué es Founder\?/);
});

test("/inicio explica seguridad, soporte y límites reales", () => {
  assert.match(inicio, /id="seguridad"/);
  assert.match(inicio, /segundo factor/i);
  assert.match(inicio, /15 minutos/);
  assert.match(inicio, /solo en escritura/i);
  assert.match(inicio, /Registro de\s+Accesos/);
  assert.match(inicio, /IndexedDB no está cifrada/i);
  assert.match(inicio, /Bóveda/);
  assert.match(inicio, /vista previa/i);
  assert.match(inicio, /landing publicada|publicar/i);
});

test("/inicio usa el acceso sensible a sesión sin bloquear la landing", () => {
  assert.match(inicio, /<InicioAcceso/);
  assert.match(acceso, /getSupabaseSessionConTiempo/);
  assert.match(acceso, /href="\/"/);
  assert.match(acceso, /suscripcionHref/);
  assert.match(acceso, /Volver al panel/);
  assert.match(acceso, /Iniciar sesión/);
  assert.match(acceso, /Crear cuenta/);
});

test("la app tiene acceso directo a /inicio desde el riel", () => {
  assert.match(railNav, /href="\/inicio"/);
  assert.match(railNav, /Ver landing y videos/);
});

test("/inicio muestra las FAQ en un bloque plegable cerrado por defecto", () => {
  const etiqueta =
    inicio.match(/<details[^>]*data-faq-plegable="true"[^>]*>/)?.[0] ?? "";
  assert.ok(etiqueta.length > 0);
  assert.doesNotMatch(etiqueta, /\sopen[\s=>]/);
  assert.match(inicio, /\{preguntas\.map\(\(item\) => \(/);
  assert.match(inicio, /\{item\.pregunta\}/);
  assert.match(inicio, /\{item\.respuesta\}/);
  assert.doesNotMatch(inicio, /data-faq-plegable="true"[^>]*\sopen/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * Contrato de la pantalla de apertura (logo + nombre + indicador de carga).
 *
 * El repo no tiene runner DOM: estos tests leen el componente y los tres
 * consumidores que lo montan (`AuthGate`, `IntroSplash`, `loading.tsx`) para
 * blindar lo que no queremos perder sin poder verlo en un test de render.
 */

const MARCA = "src/components/layout/marca-apertura.tsx";
const marca = leer(MARCA);

/** Quita comentarios para no confundir la prosa con el código real. */
function sinComentarios(texto: string): string {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ");
}

const marcaCodigo = sinComentarios(marca);

test("thinking-orbs queda declarado como dependencia del proyecto", () => {
  const pkg = JSON.parse(leer("package.json")) as {
    dependencies?: Record<string, string>;
  };
  assert.match(pkg.dependencies?.["thinking-orbs"] ?? "", /^\^?0\.3\.2$/);
});

test("el bloque de apertura muestra logo, nombre e indicador de carga", () => {
  assert.match(marca, /export function MarcaApertura/);
  assert.match(marca, /<LogoGadu/);
  assert.match(marca, /\{MARCA\.nombre\}/);
  assert.match(marca, /from "thinking-orbs"/);
  assert.match(marca, /<ThinkingOrb/);
  assert.match(marca, /state="breathing"/);
  assert.match(marca, /size=\{20\}/);
  assert.match(marca, /theme="auto"/);
  assert.match(marca, /Cargando/);
});

test("el orbe corre en cliente y delega el reduced-motion a thinking-orbs", () => {
  assert.match(marca, /^"use client";/);
  assert.match(marca, /<ThinkingOrb/);
  assert.doesNotMatch(marca, /animate-spin/);
});

test("el indicador es visual: no duplica el anuncio del contenedor", () => {
  // Los tres contenedores ya son role="status" con su aria-label.
  assert.match(marcaCodigo, /aria-hidden="true"/);
  assert.doesNotMatch(marcaCodigo, /role="status"/);
  assert.doesNotMatch(marcaCodigo, /aria-live/);
});

test("sin consultas, timers ni polling en la pantalla de apertura", () => {
  assert.doesNotMatch(marca, /fetch\(/);
  assert.doesNotMatch(marca, /supabase/i);
  assert.doesNotMatch(marca, /setInterval|setTimeout/);
});

test("contraste por tokens y sin desbordes horizontales", () => {
  // El orbe usa theme="auto" (tinta clara/oscura según el host) y el texto
  // conserva la tinta secundaria (AA en Día/Noche).
  assert.match(marca, /theme="auto"/);
  assert.match(marca, /text-ink-2/);
  // El bloque se limita al viewport y centra: 300–430px y escritorio.
  assert.match(marca, /w-full/);
  assert.match(marca, /max-w-\[min\(22rem,88vw\)\]/);
  assert.match(marca, /text-center/);
  assert.match(marca, /flex-col items-center/);
  // El texto no se parte en varias líneas raras y el logo escala.
  assert.match(marca, /text-balance/);
  assert.match(marca, /h-20 w-auto sm:h-24/);
});

test("los tres estados de apertura montan el mismo bloque", () => {
  const consumidores: Array<[string, RegExp]> = [
    ["src/components/auth/AuthGate.tsx", /estado === "revisando"/],
    ["src/components/layout/IntroSplash.tsx", /pm\.intro\.visto/],
    ["src/app/loading.tsx", /role="status"/],
  ];

  for (const [archivo, contexto] of consumidores) {
    const fuente = leer(archivo);
    assert.match(fuente, /MarcaApertura/, `${archivo} no usa MarcaApertura`);
    assert.doesNotMatch(
      fuente,
      /<LogoGadu[\s\S]{0,80}animate-pulse-subtle/,
      `${archivo} todavía renderiza el logo suelto`,
    );
    if (archivo.endsWith("AuthGate.tsx")) {
      assert.match(fuente, contexto);
    }
  }
});

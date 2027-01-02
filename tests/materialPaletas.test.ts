import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PALETAS, PALETAS_CATALOGO, tokensDesdePaleta } from "../src/lib/paletas.ts";

/**
 * E4 — Material por paleta: sombras, vidrio y relieve tintados.
 *
 * El objetivo no es "contraste de texto" (eso lo cubre paletasContraste), sino
 * que ningún modo caiga en blanco o negro puros cuando la paleta tiene tinte:
 * eso es lo que hacía que el vidrio y el relieve se vieran grises.
 */

const css = readFileSync(
  new URL("../src/app/paletas.css", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");

/** Bloques de paleta en paletas.css: app (15×2) + catálogo (5×2). */
const BLOQUES = (PALETAS.length + PALETAS_CATALOGO.length) * 2;

const globals = readFileSync(
  new URL("../src/app/globals.css", import.meta.url),
  "utf8",
);

/** Devuelve el cuerpo del bloque `:root[data-tema="id"]` (o su variante noche). */
function bloque(id: string, modo: "dia" | "noche"): string {
  const selector =
    modo === "dia"
      ? `:root[data-tema="${id}"]`
      : `:root.dark[data-tema="${id}"]`;
  const patron = new RegExp(
    `${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  );
  const match = css.match(patron);
  assert.ok(match, `no encontré el bloque ${selector}`);
  return match[1];
}

function valor(bloqueCss: string, nombre: string): string {
  const match = bloqueCss.match(new RegExp(`--${nombre}:\\s*([^;]+);`));
  assert.ok(match, `falta --${nombre}`);
  return match[1].trim();
}

const TINTADAS_NOCHE = [
  "fucsia",
  "violeta",
  "cobalto",
  "lavanda",
  "turquesa",
  "pizarra",
] as const;

test("cada paleta emite su material en Día y Noche", () => {
  for (const nombre of ["shadow-ink", "glass-hi-color", "neu-hi", "neu-lo"]) {
    assert.equal(
      (css.match(new RegExp(`--${nombre}:`, "g")) ?? []).length,
      BLOQUES,
      `--${nombre} debería aparecer en los ${BLOQUES} bloques`,
    );
  }
});

test("en Noche el material deja de ser blanco y negro puros", () => {
  for (const id of TINTADAS_NOCHE) {
    const cuerpo = bloque(id, "noche");

    assert.notEqual(
      valor(cuerpo, "shadow-ink"),
      "0 0 0",
      `${id} noche: la sombra sigue siendo negra pura`,
    );
    assert.notEqual(
      valor(cuerpo, "glass-hi-color"),
      "255 255 255",
      `${id} noche: el filo del vidrio sigue siendo blanco puro`,
    );
    assert.notEqual(
      valor(cuerpo, "neu-lo"),
      "0 0 0",
      `${id} noche: el relieve sigue usando negro puro`,
    );
    assert.notEqual(
      valor(cuerpo, "neu-hi"),
      "255 255 255",
      `${id} noche: el brillo del relieve sigue siendo blanco puro`,
    );
  }
});

test("en Día el material también acompaña al papel", () => {
  for (const id of ["pizarra", "durazno", "cobalto"] as const) {
    const cuerpo = bloque(id, "dia");
    assert.notEqual(valor(cuerpo, "neu-lo"), "0 0 0", `${id} día: relieve negro puro`);
    assert.notEqual(
      valor(cuerpo, "glass-hi-color"),
      "255 255 255",
      `${id} día: vidrio blanco puro`,
    );
  }
  // Bullion usa superficie blanca de libro: su vidrio puede ser blanco puro.
  assert.notEqual(valor(bloque("libreta", "dia"), "neu-lo"), "0 0 0");
});

test("el material calculado coincide con lo que dice el generador", () => {
  // Doble control: el CSS emitido no se editó a mano.
  for (const paleta of PALETAS) {
    for (const modo of ["dia", "noche"] as const) {
      const tokens = tokensDesdePaleta(paleta, modo);
      const cuerpo = bloque(paleta.id, modo);
      const esperado: ReadonlyArray<[string, string]> = [
        ["shadow-ink", tokens.shadowInk],
        ["glass-hi-color", tokens.glassHi],
        ["neu-hi", tokens.neuHi],
        ["neu-lo", tokens.neuLo],
      ];
      for (const [nombre, hex] of esperado) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.replace("#", "").slice(i - 1, i + 1), 16));
        assert.equal(
          valor(cuerpo, nombre),
          `${r} ${g} ${b}`,
          `${paleta.id} ${modo}: --${nombre} no coincide con el generador`,
        );
      }
    }
  }
});

test("las sombras usan el color tintado, no un negro fijo", () => {
  assert.match(globals, /--shadow-ink:\s*18 31 26;/);
  assert.match(globals, /--shadow-paper:[^\n]*rgb\(var\(--shadow-ink\)/);
  assert.match(globals, /--shadow-sheet:[^\n]*rgb\(var\(--shadow-ink\)/);
  // Ya no queda el negro viejo escrito en las sombras base.
  assert.doesNotMatch(globals, /--shadow-paper:[^\n]*25 23 18/);
  assert.doesNotMatch(globals, /--shadow-sheet:[^\n]*25 23 18/);
});

test("el vidrio tintado se usa en el filo del panel", () => {
  assert.match(
    globals,
    /\.glass-panel::before\s*\{[\s\S]*?rgb\(var\(--glass-hi-color, 255 255 255\)\s*\/\s*var\(--glass-hi/,
  );
});

test("la tarjeta del catálogo usa la superficie del tema", () => {
  assert.match(globals, /\.catalogo-card\s*\{\s*background-color:\s*rgb\(var\(--surface\)\);/);
  assert.doesNotMatch(globals, /\.catalogo-card\s*\{[^}]*#ffffff/);
  // Los overrides por tema/modo se conservan (y ahora dicen lo mismo).
  assert.match(globals, /body:has\(\[data-catalogo-tema="noir"\]\) \.catalogo-card/);
});

test("el relieve sigue apagado por defecto", () => {
  const layout = readFileSync(
    new URL("../src/app/layout.tsx", import.meta.url),
    "utf8",
  );
  assert.match(layout, /data-neu="off"/);
  assert.doesNotMatch(layout, /data-neu="on"/);
});

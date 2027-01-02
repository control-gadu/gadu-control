import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ALIAS_LEGACY,
  IDS_PALETAS,
  OBJETIVOS,
  PALETAS,
  PALETAS_CATALOGO,
  contraste,
  generarCssPaletas,
  migrarIdPaleta,
  peorContraste,
  tokensDesdePaleta,
  type ModoPaleta,
} from "../src/lib/paletas.ts";

/**
 * E1 — Fuente única de paletas.
 *
 * Verifica dos cosas que no queremos descubrir en producción:
 *  1. que cada paleta, en Día y Noche, cumpla AA sobre los tres fondos;
 *  2. que `src/app/paletas.css` sea exactamente lo que emite el generador.
 */

const css = readFileSync(
  new URL("../src/app/paletas.css", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");

const MODOS: ReadonlyArray<ModoPaleta> = ["dia", "noche"];

test("hay 15 paletas y los ids clásicos se conservan", () => {
  assert.equal(PALETAS.length, 15);
  assert.equal(IDS_PALETAS.length, 15);

  for (const id of ["libreta", "noir", "tinta", "rose", "bosque"]) {
    assert.ok(
      PALETAS.some((paleta) => paleta.id === id),
      `falta la paleta clásica ${id}`,
    );
  }
  for (const id of [
    "pizarra",
    "cobalto",
    "lavanda",
    "violeta",
    "durazno",
    "fucsia",
    "turquesa",
  ]) {
    assert.ok(
      PALETAS.some((paleta) => paleta.id === id),
      `falta la paleta estructurada ${id}`,
    );
  }
  for (const id of ["aurora", "sunset", "viola"]) {
    assert.ok(
      PALETAS.some((paleta) => paleta.id === id),
      `falta la paleta de gradiente ${id}`,
    );
  }
});

test("los ids guardados por versiones viejas migran sin romper", () => {
  assert.equal(migrarIdPaleta("cielo"), "tinta");
  assert.equal(migrarIdPaleta("ambar"), "noir");
  assert.equal(migrarIdPaleta("grafito"), "noir");
  assert.equal(migrarIdPaleta("libreta"), "libreta");
  assert.equal(migrarIdPaleta("pizarra"), "pizarra");
  assert.equal(migrarIdPaleta("neon"), null);
  assert.equal(migrarIdPaleta(null), null);
  assert.deepEqual(Object.keys(ALIAS_LEGACY).sort(), [
    "ambar",
    "cielo",
    "grafito",
  ]);
});

for (const paleta of PALETAS) {
  for (const modo of MODOS) {
    test(`AA ${paleta.id} · ${modo}`, () => {
      const tokens = tokensDesdePaleta(paleta, modo);
      const fondos = [tokens.paper, tokens.surface, tokens.surface2];

      const casos: ReadonlyArray<[string, string, number]> = [
        ["--ink", tokens.ink, OBJETIVOS.ink],
        ["--ink-2", tokens.ink2, OBJETIVOS.ink2],
        ["--ink-3", tokens.ink3, OBJETIVOS.ink3],
        ["--accent", tokens.accent, OBJETIVOS.accent],
        ["--accent-ink", tokens.accentInk, OBJETIVOS.accentInk],
        ["--secondary-ink", tokens.secondaryInk, OBJETIVOS.secondaryInk],
      ];

      for (const [nombre, color, objetivo] of casos) {
        const ratio = peorContraste(color, fondos);
        assert.ok(
          ratio >= objetivo,
          `${paleta.id} ${modo}: ${nombre} = ${ratio.toFixed(2)}:1 (mínimo ${objetivo}, fondos ${fondos.join(" ")})`,
        );
      }

      // Texto sobre los "soft": chips de acento y de secundario.
      assert.ok(
        contraste(tokens.accentInk, tokens.accentSoft) >= 4.5,
        `${paleta.id} ${modo}: accent-ink sobre accent-soft no llega a AA`,
      );
      assert.ok(
        contraste(tokens.secondaryInk, tokens.secondarySoft) >= 4.5,
        `${paleta.id} ${modo}: secondary-ink sobre secondary-soft no llega a AA`,
      );

      // Señales: stock bajo, errores y confirmaciones.
      for (const [nombre, color] of [
        ["--amber", tokens.amber],
        ["--danger", tokens.danger],
        ["--success", tokens.success],
      ] as const) {
        assert.ok(
          peorContraste(color, fondos) >= 4.5,
          `${paleta.id} ${modo}: ${nombre} no llega a AA sobre los fondos`,
        );
      }
    });
  }
}

test("Pizarra mantiene jerarquía: tarjeta más clara que el papel en Día", () => {
  const pizarra = PALETAS.find((paleta) => paleta.id === "pizarra");
  assert.ok(pizarra, "falta Pizarra");

  const dia = tokensDesdePaleta(pizarra, "dia");
  // La inversión original (Surface más oscura que Background) se corrigió:
  // el papel es el gris niebla y la tarjeta se aclara para poder leer.
  assert.ok(
    contraste(dia.surface, "#FFFFFF") < contraste(dia.paper, "#FFFFFF"),
    "la tarjeta de Pizarra debería ser más clara que el papel",
  );
  assert.ok(
    contraste(dia.ink, dia.surface) >= OBJETIVOS.ink,
    "Pizarra: el texto no cumple sobre la tarjeta",
  );

  const noche = tokensDesdePaleta(pizarra, "noche");
  assert.ok(
    contraste(noche.surface, "#000000") > contraste(noche.paper, "#000000"),
    "en Noche la tarjeta debe seguir siendo más clara que el papel",
  );
});

test("las paletas de gradiente traen paradas y acento sólido medido", () => {
  for (const id of ["aurora", "sunset", "viola"] as const) {
    const paleta = PALETAS.find((item) => item.id === id);
    assert.ok(paleta?.gradientes, `${id} no tiene paradas de degradé`);
    assert.equal(paleta.gradientes?.length, 4);

    for (const modo of MODOS) {
      const tokens = tokensDesdePaleta(paleta, modo);
      const fondos = [tokens.paper, tokens.surface, tokens.surface2];
      // El acento sólido es el que se usa en texto y controles.
      assert.ok(
        peorContraste(tokens.accent, fondos) >= OBJETIVOS.accent,
        `${id} ${modo}: el acento sólido no llega a AA`,
      );
    }
  }
});

test("paletas.css coincide con el generador (sin ediciones a mano)", () => {
  const esperado = generarCssPaletas().replace(/\r\n/g, "\n");
  assert.equal(
    css.trim(),
    esperado.trim(),
    "paletas.css quedó desactualizado: corré `npm run paletas:css`",
  );
});

test("cada paleta tiene bloque Día y bloque Noche en el CSS", () => {
  for (const paleta of PALETAS) {
    assert.match(
      css,
      new RegExp(`:root\\[data-tema="${paleta.id}"\\]\\s*\\{[\\s\\S]*?--paper:`),
      `falta el bloque Día de ${paleta.id}`,
    );
    assert.match(
      css,
      new RegExp(
        `:root\\.dark\\[data-tema="${paleta.id}"\\]\\s*\\{[\\s\\S]*?--paper:`,
      ),
      `falta el bloque Noche de ${paleta.id}`,
    );
  }

  // Los tres tokens de la secundaria existen en todos los bloques
  // (30 de la app + 10 del catálogo público).
  const bloques = (PALETAS.length + PALETAS_CATALOGO.length) * 2;
  assert.equal((css.match(/--secondary:/g) ?? []).length, bloques);
  assert.equal((css.match(/--secondary-soft:/g) ?? []).length, bloques);
  assert.equal((css.match(/--secondary-ink:/g) ?? []).length, bloques);
});

test("sólo las paletas de gradiente emiten --grad-*", () => {
  // 3 paletas × 2 modos × 4 paradas.
  assert.equal((css.match(/--grad-1:/g) ?? []).length, 6);
  assert.equal((css.match(/--grad-4:/g) ?? []).length, 6);
});

test("el selector de temas consume el registro, sin hex a mano", () => {
  const selector = readFileSync(
    new URL("../src/components/ui/theme-toggle.tsx", import.meta.url),
    "utf8",
  );

  assert.match(selector, /from "@\/lib\/paletas"/);
  assert.match(selector, /PALETAS\.map/);
  assert.match(selector, /tokensDesdePaleta/);
  // El array de colores ya no existe hardcodeado.
  assert.doesNotMatch(selector, /paper:\s*"#[0-9A-Fa-f]{6}"/);
  assert.doesNotMatch(selector, /accentDark:\s*"#[0-9A-Fa-f]{6}"/);
});

test("tailwind mapea secondary a los tokens nuevos", () => {
  const config = readFileSync(
    new URL("../tailwind.config.ts", import.meta.url),
    "utf8",
  );
  assert.match(config, /secondary:\s*\{[\s\S]*?DEFAULT:\s*v\("secondary"\)/);
  assert.match(config, /soft:\s*v\("secondary-soft"\)/);
  assert.match(config, /ink:\s*v\("secondary-ink"\)/);
});

test("globals.css importa las paletas y no las duplica", () => {
  const global = readFileSync(
    new URL("../src/app/globals.css", import.meta.url),
    "utf8",
  );

  assert.match(global, /@import\s+"\.\/paletas\.css";/);
  // Ninguna paleta se define dos veces.
  assert.doesNotMatch(global, /:root\[data-tema="noir"\]/);
  assert.doesNotMatch(global, /:root\[data-tema="pizarra"\]/);
  // El fallback de degradé de Libreta sigue en el tema base.
  assert.match(global, /--grad-1:/);
});

test("Bullion Día también rige /inicio y /demo aunque la app use otra paleta", () => {
  const global = readFileSync(
    new URL("../src/app/globals.css", import.meta.url),
    "utf8",
  );
  assert.match(
    global,
    /body:has\(\[data-bullion-publico\]\)\s*\{[\s\S]*?--paper:\s*247 246 242;[\s\S]*?--accent:\s*15 46 38;[\s\S]*?--shadow-ink:\s*3 6 5;/,
  );
  for (const ruta of ["../src/app/inicio/page.tsx", "../src/app/demo/page.tsx"]) {
    const pagina = readFileSync(new URL(ruta, import.meta.url), "utf8");
    assert.match(pagina, /data-bullion-publico="true"/, ruta);
  }
});

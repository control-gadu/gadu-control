import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { IDS_CATALOGO } from "../src/lib/paletas.ts";
import { TEMAS_CATALOGO } from "../src/lib/temaCatalogo.ts";
import {
  OPCIONES_TEMA_CATALOGO,
  PALETAS_HABILITADAS_CATALOGO,
  esPaletaHabilitadaCatalogo,
  estadoPuenteCatalogo,
  etiquetaPaleta,
  listaPaletasCatalogo,
} from "../src/lib/puenteCatalogo.ts";

/**
 * Puente apariencia → catálogo (Fase 93: 12 paletas, sin gradientes).
 *
 * La paleta de la libreta es por dispositivo; el tema del catálogo es del
 * negocio. Estas pruebas fijan qué se puede aplicar, qué se explica y qué
 * jamás debería habilitarse sin una migración nueva.
 */

const perfil = readFileSync(
  new URL("../src/app/perfil/page.tsx", import.meta.url),
  "utf8",
);
const cuenta = readFileSync(
  new URL("../src/app/cuenta/page.tsx", import.meta.url),
  "utf8",
);
const selector = readFileSync(
  new URL(
    "../src/components/perfil/selector-tema-catalogo.tsx",
    import.meta.url,
  ),
  "utf8",
);

const ESTRUCTURADAS = [
  "pizarra",
  "cobalto",
  "lavanda",
  "violeta",
  "durazno",
  "fucsia",
  "turquesa",
] as const;

const GRADIENTES = ["aurora", "sunset", "viola"] as const;

test("el catálogo admite 12 paletas y coincide con TEMAS_CATALOGO", () => {
  assert.equal(IDS_CATALOGO.length, 12);
  assert.equal(PALETAS_HABILITADAS_CATALOGO.length, 12);
  assert.deepEqual(
    PALETAS_HABILITADAS_CATALOGO.map((paleta) => paleta.id),
    TEMAS_CATALOGO.map((tema) => tema.id),
  );
  assert.equal(
    listaPaletasCatalogo(),
    "Azul Libreta, Noir, Tinta, Rosé, Bosque, Pizarra, Cobalto, Lavanda, Amatista, Durazno, Fucsia o Turquesa",
  );
});

test("Fucsia y las estructuradas están habilitadas", () => {
  for (const id of ESTRUCTURADAS) {
    assert.equal(esPaletaHabilitadaCatalogo(id), true, `${id} debería estar`);
  }
  for (const id of ["libreta", "noir", "tinta", "rose", "bosque"]) {
    assert.equal(esPaletaHabilitadaCatalogo(id), true, `${id} debería estar`);
  }
});

test("los 3 gradientes siguen fuera del catálogo", () => {
  for (const id of GRADIENTES) {
    assert.equal(esPaletaHabilitadaCatalogo(id), false, `${id} no debería estar`);
    assert.equal(
      OPCIONES_TEMA_CATALOGO.some((opcion) => (opcion.id as string) === id),
      false,
      `${id} no debería tener muestra en el selector`,
    );
  }
  assert.equal(esPaletaHabilitadaCatalogo("neon"), false);
});

test("etiqueta cualquier paleta, incluso los gradientes", () => {
  assert.equal(etiquetaPaleta("fucsia"), "Fucsia");
  assert.equal(etiquetaPaleta("aurora"), "Aurora");
  assert.equal(etiquetaPaleta("tinta"), "Tinta");
  assert.equal(etiquetaPaleta("neon"), "neon");
  assert.equal(etiquetaPaleta(null), "la libreta");
});

test("un gradiente explica por qué no se puede aplicar", () => {
  const aurora = estadoPuenteCatalogo("aurora", "libreta");
  assert.equal(aurora.estado, "no_habilitada");
  assert.equal(aurora.label, "Aurora");
  assert.match(aurora.detalle, /«Aurora» todavía no está habilitada/);
  assert.match(aurora.detalle, /este dispositivo/);
  assert.doesNotMatch(aurora.detalle, /aplicar/i);

  const viola = estadoPuenteCatalogo("viola", "libreta");
  assert.equal(viola.estado, "no_habilitada");
});

test("Fucsia ya se puede llevar al catálogo", () => {
  const estado = estadoPuenteCatalogo("fucsia", "libreta");
  assert.equal(estado.estado, "disponible");
  if (estado.estado !== "disponible") return;
  assert.equal(estado.tema, "fucsia");
  assert.equal(estado.label, "Fucsia");
  assert.equal(estado.actual, "Azul Libreta");
});

test("si el catálogo ya usa esa paleta, lo dice", () => {
  const estado = estadoPuenteCatalogo("fucsia", "fucsia");
  assert.equal(estado.estado, "ya_aplicado");
  assert.match(estado.detalle, /ya usa «Fucsia»/);
});

test("las 12 habilitadas se pueden aplicar cuando el catálogo usa otra", () => {
  for (const id of IDS_CATALOGO) {
    const actual = id === "libreta" ? "noir" : "libreta";
    const estado = estadoPuenteCatalogo(id, actual);
    assert.equal(estado.estado, "disponible", `${id} debería ser aplicable`);
  }
});

test("el selector del catálogo muestra las 12 con muestra Día|Noche", () => {
  assert.equal(OPCIONES_TEMA_CATALOGO.length, 12);
  for (const opcion of OPCIONES_TEMA_CATALOGO) {
    assert.match(opcion.paper, /^#[0-9A-F]{6}$/i);
    assert.match(opcion.paperDark, /^#[0-9A-F]{6}$/i);
    assert.notEqual(opcion.paper, opcion.paperDark);
    assert.ok(opcion.label.length > 0);
    assert.ok(opcion.descripcion.length > 0);
  }
});

test("el perfil usa el selector de muestras y conserva el puente", () => {
  assert.match(perfil, /SelectorTemaCatalogo/);
  assert.match(perfil, /estadoPuenteCatalogo/);
  assert.match(perfil, /listaPaletasCatalogo/);
  assert.match(perfil, /sólo para este dispositivo/);
  assert.match(perfil, /Llevar el tema al catálogo público/);
  // La escritura usa el flujo existente (sin SQL nuevo en la app).
  assert.match(perfil, /actualizarNegocio\(\{/);
  assert.match(perfil, /temaCatalogo: puente\.tema/);
  // Sólo la dueña puede tocar el negocio.
  assert.match(perfil, /\{esAdmin \? \(/);
  assert.match(perfil, /puente\.estado === "disponible"/);
});

test("el selector es accesible y no usa hex a mano", () => {
  assert.match(selector, /role="radiogroup"/);
  assert.match(selector, /role="radio"/);
  assert.match(selector, /aria-checked=\{activo\}/);
  assert.match(selector, /focus-ring/);
  assert.match(selector, /linear-gradient\(to right/);
  assert.doesNotMatch(selector, /#[0-9A-Fa-f]{6}\b/);
});

test("la cuenta también aclara que el tema es por dispositivo", () => {
  assert.match(cuenta, /sólo para este/);
  assert.match(cuenta, /catálogo público usa el tema del negocio/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  fechaActualizacion,
  textoActualizacion,
  tituloActualizacion,
} from "../src/lib/productoIndicadores.ts";

/**
 * P3 — Última actualización por tarjeta, sin consultas extra.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const pagina = leer("src/app/productos/page.tsx");
const AHORA = new Date("2026-12-14T15:00:00.000Z").getTime();

test("usa updated_at con fallback a created_at", () => {
  assert.equal(
    fechaActualizacion({
      updated_at: "2026-12-14T14:58:00.000Z",
      created_at: "2026-01-01T00:00:00.000Z",
    }),
    "2026-12-14T14:58:00.000Z",
  );
  assert.equal(
    fechaActualizacion({ created_at: "2026-01-01T00:00:00.000Z" }),
    "2026-01-01T00:00:00.000Z",
  );
  assert.equal(fechaActualizacion({ updated_at: "no-es-fecha" }), null);
  assert.equal(
    fechaActualizacion({
      updated_at: "no-es-fecha",
      created_at: "2026-01-01T00:00:00.000Z",
    }),
    "2026-01-01T00:00:00.000Z",
  );
  assert.equal(fechaActualizacion({}), null);
});

test("texto relativo liviano para minutos, horas y días", () => {
  assert.equal(
    textoActualizacion({ updated_at: "2026-12-14T14:59:30.000Z" }, AHORA),
    "Actualizado recién",
  );
  assert.equal(
    textoActualizacion({ updated_at: "2026-12-14T14:55:00.000Z" }, AHORA),
    "Actualizado hace 5 min",
  );
  assert.equal(
    textoActualizacion({ updated_at: "2026-12-14T13:00:00.000Z" }, AHORA),
    "Actualizado hace 2 h",
  );
  assert.equal(
    textoActualizacion({ updated_at: "2026-12-12T15:00:00.000Z" }, AHORA),
    "Actualizado hace 2 días",
  );
  assert.equal(textoActualizacion({}, AHORA), "Sin fecha de actualización");
});

test("el title usa fecha/hora completa y cae a texto seguro", () => {
  const title = tituloActualizacion({
    updated_at: "2026-12-14T14:58:00.000Z",
  });
  assert.match(title, /14 dic/i);
  assert.match(title, /11:58|14:58/);
  assert.equal(tituloActualizacion({}), "Sin fecha de actualización");
});

test("la tarjeta muestra el texto y el title sin consultas extra", () => {
  assert.match(pagina, /const actualizacion = textoActualizacion\(producto\)/);
  assert.match(pagina, /const tituloFechaActualizacion = tituloActualizacion\(producto\)/);
  assert.match(pagina, /title=\{tituloFechaActualizacion\}/);
  assert.match(pagina, /\{actualizacion\}/);
});

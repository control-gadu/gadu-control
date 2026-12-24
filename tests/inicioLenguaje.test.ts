import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const inicio = readFileSync(
  new URL("../src/app/inicio/page.tsx", import.meta.url),
  "utf8",
);

test("/inicio ya no muestra RLS, AAL2 ni HMAC en el cuerpo", () => {
  assert.doesNotMatch(inicio, /\b(?:RLS|AAL2|HMAC)\b/);
});

test("la seguridad se explica como beneficio en lenguaje claro", () => {
  assert.match(inicio, /Cada negocio ve solo lo suyo/);
  assert.match(inicio, /Cada negocio, por separado/);
  assert.match(inicio, /verificación en dos pasos/i);
  assert.match(inicio, /segundo factor/i);
  assert.match(inicio, /canal firmado\s+entre apps/);
});

test("los términos protegidos de soporte y seguridad siguen presentes", () => {
  assert.match(inicio, /15 minutos/);
  assert.match(inicio, /solo en escritura/i);
  assert.match(inicio, /Registro de\s+Accesos/);
  assert.match(inicio, /Bóveda/);
  assert.match(inicio, /IndexedDB no está cifrada/i);
});

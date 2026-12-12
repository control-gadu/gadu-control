import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  elegirMembresiaActiva,
  guardarNegocioActivo,
  leerNegocioActivo,
  limpiarNegocioActivo,
  type AlmacenPreferencia,
} from "../src/lib/negocioActivo.ts";

const USUARIO = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

function almacen(): AlmacenPreferencia & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => void datos.set(clave, valor),
    removeItem: (clave) => void datos.delete(clave),
  };
}

test("la preferencia es por usuario y usa la clave pm.negocio.activo.<uid>", () => {
  const mem = almacen();
  assert.equal(guardarNegocioActivo(USUARIO, A, mem), true);
  assert.equal(mem.datos.get(`pm.negocio.activo.${USUARIO}`), A);
  assert.equal(leerNegocioActivo(USUARIO, mem), A);
});

test("no guarda IDs inválidos y limpia sólo la preferencia del usuario", () => {
  const mem = almacen();
  assert.equal(guardarNegocioActivo(USUARIO, "no-es-uuid", mem), false);
  assert.equal(guardarNegocioActivo("", A, mem), false);

  guardarNegocioActivo(USUARIO, A, mem);
  guardarNegocioActivo("otro-user", B, mem);
  limpiarNegocioActivo(USUARIO, mem);

  assert.equal(leerNegocioActivo(USUARIO, mem), null);
  assert.equal(leerNegocioActivo("otro-user", mem), B);
});

test("preferencia válida gana; inválida o ausente cae al negocio más antiguo", () => {
  const membresias = [{ negocio_id: A }, { negocio_id: B }];

  assert.equal(elegirMembresiaActiva(membresias, B)?.negocio_id, B);
  assert.equal(elegirMembresiaActiva(membresias, A)?.negocio_id, A);
  assert.equal(elegirMembresiaActiva(membresias, "cccccccc-cccc-4ccc-8ccc-cccccccccccc")?.negocio_id, A);
  assert.equal(elegirMembresiaActiva(membresias, null)?.negocio_id, A);
  assert.equal(elegirMembresiaActiva([], A), null);
});

test("accesoNube lee la preferencia y no limita a una membresía", () => {
  const nube = leer("src/lib/accesoNube.ts");
  assert.match(nube, /leerNegocioActivo\(usuarioId\)/);
  assert.match(nube, /elegirMembresiaActiva\(filas, preferido\)/);
  assert.match(nube, /\.limit\(100\)/);
});

test("AccesoProvider valida la preferencia contra la lista, sin purgar IndexedDB", () => {
  const provider = leer("src/components/auth/AccesoProvider.tsx");
  const ui = leer("src/components/auth/negocios-asociados.tsx");
  assert.match(provider, /leerNegocioActivo\(usuarioId\)/);
  assert.match(provider, /limpiarNegocioActivo\(usuarioId\)/);
  assert.match(ui, /negocios\.length <= 1/);
  assert.doesNotMatch(provider, /db\.delete|indexedDB\.deleteDatabase/);
});

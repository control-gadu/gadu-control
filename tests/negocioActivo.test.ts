import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  debeLimpiarPreferencia,
  elegirMembresiaActiva,
  guardarNegocioActivo,
  leerNegocioActivo,
  limpiarNegocioActivo,
  preferenciaSigueVigente,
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

test("sólo limpia con lista confirmada que excluye la preferencia", () => {
  const lista = [{ negocioId: A }, { negocioId: B }];

  // Lista confirmada que todavía contiene la preferencia: se conserva.
  assert.equal(preferenciaSigueVigente(B, lista), true);
  assert.equal(debeLimpiarPreferencia(B, lista, true), false);

  // Lista confirmada que ya no la contiene: se limpia.
  assert.equal(preferenciaSigueVigente("cccccccc-cccc-4ccc-8ccc-cccccccccccc", lista), false);
  assert.equal(
    debeLimpiarPreferencia(
      "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      lista,
      true,
    ),
    true,
  );

  // Lista vacía confirmada: el usuario no tiene membresías activas.
  assert.equal(debeLimpiarPreferencia(B, [], true), true);

  // Lista vacía por error de red/RLS: no confirma nada; se conserva.
  assert.equal(debeLimpiarPreferencia(B, [], false), false);

  // Sin preferencia no hay nada que limpiar.
  assert.equal(debeLimpiarPreferencia(null, lista, true), false);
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
  assert.match(provider, /consultarNegociosAcceso\(usuarioId\)/);
  assert.match(
    provider,
    /debeLimpiarPreferencia\(preferido, resultado\.negocios, true\)/,
  );
  assert.match(provider, /if \(!resultado\.ok\) \{/);
  assert.match(
    provider,
    /await cargarNegocios\(resultado\.acceso\?\.userId \?\? null\)/,
  );
  assert.match(ui, /negocios\.length <= 1/);
  assert.doesNotMatch(provider, /db\.delete|indexedDB\.deleteDatabase/);
});

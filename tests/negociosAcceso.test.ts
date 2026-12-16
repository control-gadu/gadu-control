import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { normalizarNegociosAcceso } from "../src/lib/negociosAcceso.ts";

const USUARIO = "11111111-1111-4111-8111-111111111111";
const OTRO = "22222222-2222-4222-8222-222222222222";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

function fila(cambios: Record<string, unknown> = {}) {
  return {
    usuario_id: USUARIO,
    negocio_id: A,
    rol: "admin",
    activo: true,
    creado_en: "2026-01-01T00:00:00Z",
    negocios: { nombre_negocio: "Boutique A", slug: "boutique-a" },
    ...cambios,
  };
}

test("lista múltiples membresías activas del usuario actual", () => {
  const lista = normalizarNegociosAcceso(
    [
      fila(),
      fila({
        negocio_id: B,
        rol: "empleado",
        negocios: { nombre_negocio: "Boutique B", slug: "boutique-b" },
      }),
    ],
    USUARIO,
  );

  assert.deepEqual(lista, [
    { negocioId: A, nombre: "Boutique A", slug: "boutique-a", rol: "admin" },
    { negocioId: B, nombre: "Boutique B", slug: "boutique-b", rol: "empleado" },
  ]);
});

test("filtra otras cuentas, inactivas, roles inválidos y duplicados", () => {
  const lista = normalizarNegociosAcceso(
    [
      fila(),
      fila({ usuario_id: OTRO, negocio_id: B }),
      fila({ negocio_id: B, activo: false }),
      fila({ negocio_id: B, rol: "superadmin" }),
      fila(),
    ],
    USUARIO,
  );

  assert.equal(lista.length, 1);
  assert.equal(lista[0]?.negocioId, A);
});

test("sin membresías o con valores inválidos devuelve lista vacía", () => {
  assert.deepEqual(normalizarNegociosAcceso([], USUARIO), []);
  assert.deepEqual(normalizarNegociosAcceso(null, USUARIO), []);
  assert.deepEqual(normalizarNegociosAcceso([fila()], ""), []);
  assert.deepEqual(
    normalizarNegociosAcceso([fila({ negocio_id: "no-es-uuid" })], USUARIO),
    [],
  );
});

test("la lista no expone email, teléfono ni usuario_id", () => {
  const lista = normalizarNegociosAcceso(
    [
      fila({
        email: "otra@ejemplo.com",
        telefono: "11 5555 5555",
        negocios: {
          nombre_negocio: "Boutique A",
          slug: "boutique-a",
          telefono: "11 4444 4444",
          email: "negocio@ejemplo.com",
        },
      }),
    ],
    USUARIO,
  );

  assert.equal(lista.length, 1);
  assert.deepEqual(Object.keys(lista[0] ?? {}).sort(), [
    "negocioId",
    "nombre",
    "rol",
    "slug",
  ]);
});

test("la consulta filtra por usuario y activo, y la UI no toca IndexedDB directo", () => {
  const nube = leer("src/lib/accesoNube.ts");
  const ui = leer("src/components/auth/negocios-asociados.tsx");
  const provider = leer("src/components/auth/AccesoProvider.tsx");

  assert.match(nube, /\.eq\("usuario_id", objetivo\)/);
  assert.match(nube, /\.eq\("activo", true\)/);
  assert.match(nube, /normalizarNegociosAcceso\(respuesta\.data, objetivo\)/);
  assert.match(nube, /export async function consultarNegociosAcceso/);
  assert.doesNotMatch(nube, /select\([^)]*email|select\([^)]*telefono/);

  assert.match(ui, /negocios\.length <= 1/);
  assert.match(ui, /cambiar\(negocio\.negocioId\)/);
  assert.match(ui, /cambiarNegocio\(id\)/);
  assert.doesNotMatch(ui, /localStorage|indexedDB\.deleteDatabase/);
  assert.match(provider, /consultarNegociosAcceso\(usuarioId\)/);
});

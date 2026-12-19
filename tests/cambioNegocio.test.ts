import { test } from "node:test";
import assert from "node:assert/strict";

import {
  cambiarNegocioSeguro,
  type CambioNegocioDeps,
  type NegocioCambio,
  type PurgaLocalResultado,
} from "../src/lib/cambioNegocio.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const USUARIO = "11111111-1111-4111-8111-111111111111";

const NEGOCIOS: NegocioCambio[] = [{ negocioId: A }, { negocioId: B }];

function deps(
  cambios: Partial<CambioNegocioDeps> = {},
  purga: PurgaLocalResultado = { ok: true },
) {
  const llamadas: string[] = [];
  const base: CambioNegocioDeps = {
    usuarioId: USUARIO,
    nuevoNegocioId: B,
    negocioActivo: A,
    negocios: NEGOCIOS,
    guardarPreferencia: (id) => {
      llamadas.push(`guardar:${id}`);
      return true;
    },
    limpiarPreferencia: () => {
      llamadas.push("limpiar");
    },
    prepararPurga: async () => {
      llamadas.push("purga");
      return purga;
    },
    recargar: () => {
      llamadas.push("recargar");
    },
    ...cambios,
  };
  return { base, llamadas };
}

test("rechaza un negocio que no está entre las membresías activas", async () => {
  const { base, llamadas } = deps({ nuevoNegocioId: C });
  const r = await cambiarNegocioSeguro(base);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "no-miembro");
  assert.deepEqual(llamadas, []);
});

test("rechaza cambiar al mismo negocio activo", async () => {
  const { base, llamadas } = deps({ nuevoNegocioId: A });
  const r = await cambiarNegocioSeguro(base);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "mismo");
  assert.deepEqual(llamadas, []);
});

test("si la cola está pendiente, restaura la preferencia y no recarga", async () => {
  const { base, llamadas } = deps({}, { ok: false, motivo: "pendientes", pendientes: 2 });
  const r = await cambiarNegocioSeguro(base);

  assert.equal(r.ok, false);
  assert.equal(r.motivo, "pendientes");
  assert.equal(r.pendientes, 2);
  assert.deepEqual(llamadas, ["guardar:" + B, "purga", "guardar:" + A]);
});

test("sin pendientes: guarda preferencia, purga y recarga en orden", async () => {
  const { base, llamadas } = deps();
  const r = await cambiarNegocioSeguro(base);

  assert.equal(r.ok, true);
  assert.deepEqual(llamadas, ["guardar:" + B, "purga", "recargar"]);
});

test("si no puede guardar la preferencia, no toca IndexedDB", async () => {
  const { base, llamadas } = deps({ guardarPreferencia: () => false });
  const r = await cambiarNegocioSeguro(base);

  assert.equal(r.ok, false);
  assert.equal(r.motivo, "storage");
  assert.deepEqual(llamadas, []);
});

test("si hay otra pestaña activa, bloquea antes de tocar preferencia o IndexedDB", async () => {
  const { base, llamadas } = deps({ otrasPestanas: true });
  const r = await cambiarNegocioSeguro(base);

  assert.equal(r.ok, false);
  assert.equal(r.motivo, "otras-pestanas");
  assert.deepEqual(llamadas, []);
});

test("sin red no guarda preferencia ni purga la base local", async () => {
  const { base, llamadas } = deps({ online: false });
  const r = await cambiarNegocioSeguro(base);

  assert.equal(r.ok, false);
  assert.equal(r.motivo, "sin-red");
  assert.match(r.error ?? "", /sin conexión/i);
  assert.deepEqual(llamadas, []);
});

test("si hay otra pestaña activa y no hay lock, no purga", async () => {
  const { base, llamadas } = deps({
    otrasPestanas: true,
    conBloqueo: async (tarea) => {
      llamadas.push("lock");
      return tarea();
    },
  });
  const r = await cambiarNegocioSeguro(base);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "otras-pestanas");
  assert.deepEqual(llamadas, []);
});

test("el lock envuelve el rechequeo/purga", async () => {
  const { base, llamadas } = deps({
    conBloqueo: async (tarea) => {
      llamadas.push("lock");
      return tarea();
    },
  });
  const r = await cambiarNegocioSeguro(base);
  assert.equal(r.ok, true);
  assert.deepEqual(llamadas, ["guardar:" + B, "lock", "purga", "recargar"]);
});

test("si la purga falla por error, restaura y devuelve error", async () => {
  const { base, llamadas } = deps({}, { ok: false, motivo: "error", error: "boom" });
  const r = await cambiarNegocioSeguro(base);

  assert.equal(r.ok, false);
  assert.equal(r.motivo, "error");
  assert.equal(r.error, "boom");
  assert.deepEqual(llamadas, ["guardar:" + B, "purga", "guardar:" + A]);
});

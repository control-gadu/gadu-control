import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  limpiarNegocioTransferido,
  negocioPerdido,
} from "../src/lib/transferenciaLocal.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function deps(over = {}) {
  const llamadas: string[] = [];
  return {
    llamadas,
    base: {
      usuarioId: "11111111-1111-4111-8111-111111111111",
      negocioTransferido: A,
      negociosRestantes: [],
      prepararPurga: async () => {
        llamadas.push("purga");
        return { ok: true as const };
      },
      guardarPreferencia: (id: string) => {
        llamadas.push("guardar:" + id);
        return true;
      },
      limpiarPreferencia: () => llamadas.push("limpiar-preferencia"),
      recargar: () => llamadas.push("recargar"),
      ...over,
    },
  };
}

test("detecta pérdida solo con lista confirmada", () => {
  const restantes = [{ negocioId: B }];
  assert.equal(negocioPerdido(A, restantes, true), true);
  assert.equal(negocioPerdido(B, restantes, true), false);
  assert.equal(negocioPerdido(A, restantes, false), false);
  assert.equal(negocioPerdido(null, restantes, true), false);
});

test("bloquea la limpieza si hay otra pestaña", async () => {
  const { base, llamadas } = deps({ otrasPestanas: true });
  const r = await limpiarNegocioTransferido(base);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "otras-pestanas");
  assert.deepEqual(llamadas, []);
});

test("bloquea la limpieza si hay cola pendiente", async () => {
  const { base, llamadas } = deps({
    prepararPurga: async () => {
      llamadas.push("purga");
      return { ok: false as const, motivo: "pendientes" as const, pendientes: 3 };
    },
  });
  const r = await limpiarNegocioTransferido(base);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "pendientes");
  assert.equal(r.pendientes, 3);
  assert.deepEqual(llamadas, ["purga"]);
});

test("sin negocios restantes purga, limpia preferencia y recarga", async () => {
  const { base, llamadas } = deps();
  const r = await limpiarNegocioTransferido(base);
  assert.equal(r.ok, true);
  assert.deepEqual(llamadas, ["purga", "limpiar-preferencia", "recargar"]);
});

test("con negocios restantes usa el flujo de cambio con purga", async () => {
  const { base, llamadas } = deps({
    negociosRestantes: [{ negocioId: B }],
  });
  const r = await limpiarNegocioTransferido(base);
  assert.equal(r.ok, true);
  assert.deepEqual(llamadas, ["guardar:" + B, "purga", "recargar"]);
});

test("el lock envuelve la purga final", async () => {
  const { base, llamadas } = deps({
    conBloqueo: async (tarea: () => Promise<{ ok: true }>) => {
      llamadas.push("lock");
      return tarea();
    },
    prepararPurga: async () => {
      llamadas.push("purga");
      return { ok: true as const };
    },
  });
  const r = await limpiarNegocioTransferido(base);
  assert.equal(r.ok, true);
  assert.deepEqual(llamadas, ["lock", "purga", "limpiar-preferencia", "recargar"]);
});

test("AccesoProvider integra la detección y limpieza", () => {
  const provider = readFileSync(
    new URL("../src/components/auth/AccesoProvider.tsx", import.meta.url),
    "utf8",
  );
  assert.match(provider, /negocioPerdido/);
  assert.match(provider, /limpiarNegocioTransferido/);
  assert.match(provider, /hayOtraPestanaActiva/);
  assert.match(provider, /prepararBorradoLocal/);
  assert.match(provider, /conBloqueoCambioNegocio/);
});

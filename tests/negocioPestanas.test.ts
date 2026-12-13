import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  LATIDO_MS,
  PESTANA_VENCIDA_MS,
  hayOtraPestanaActiva,
  limpiarPestana,
  otrasPestanasActivas,
  registrarPestana,
  type AlmacenPestanas,
} from "../src/lib/negocioPestanas.ts";

const USUARIO = "11111111-1111-4111-8111-111111111111";
const OTRO = "22222222-2222-4222-8222-222222222222";

function almacen(): AlmacenPestanas & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  return {
    datos,
    get length() {
      return datos.size;
    },
    key: (indice) => [...datos.keys()][indice] ?? null,
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => void datos.set(clave, valor),
    removeItem: (clave) => void datos.delete(clave),
  };
}

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("detecta otra pestaña viva y excluye la propia", () => {
  const mem = almacen();
  const ahora = 1_000_000;

  registrarPestana(USUARIO, "tab-a", mem, ahora);
  assert.equal(hayOtraPestanaActiva(USUARIO, "tab-a", mem, ahora), false);
  assert.equal(otrasPestanasActivas(USUARIO, "tab-a", mem, ahora).length, 0);

  registrarPestana(USUARIO, "tab-b", mem, ahora);
  assert.equal(hayOtraPestanaActiva(USUARIO, "tab-a", mem, ahora), true);
  assert.deepEqual(otrasPestanasActivas(USUARIO, "tab-a", mem, ahora), ["tab-b"]);
});

test("ignora pestañas vencidas y latidos corruptos", () => {
  const mem = almacen();
  const ahora = 2_000_000;

  registrarPestana(USUARIO, "tab-vieja", mem, ahora - PESTANA_VENCIDA_MS - 1);
  mem.setItem(`pm.negocio.pestana.${USUARIO}.rota`, "{no-json");
  assert.equal(hayOtraPestanaActiva(USUARIO, "tab-actual", mem, ahora), false);
  assert.equal(mem.length, 0);
});

test("la coordinación es por usuario y limpiar no toca otras cuentas", () => {
  const mem = almacen();
  const ahora = 3_000_000;

  registrarPestana(USUARIO, "tab-a", mem, ahora);
  registrarPestana(OTRO, "tab-c", mem, ahora);
  assert.equal(hayOtraPestanaActiva(USUARIO, "tab-a", mem, ahora), false);
  assert.equal(hayOtraPestanaActiva(OTRO, "tab-b", mem, ahora), true);

  limpiarPestana(USUARIO, "tab-a", mem);
  assert.equal(hayOtraPestanaActiva(OTRO, "tab-b", mem, ahora), true);
  assert.ok(LATIDO_MS > 0);
});

test("AccesoProvider registra heartbeat y pasa lock/otras pestañas al switch", () => {
  const provider = leer("src/components/auth/AccesoProvider.tsx");
  assert.match(provider, /registrarPestana\(usuarioId, tab\)/);
  assert.match(provider, /setInterval\(actualizar, LATIDO_MS\)/);
  assert.match(provider, /hayOtraPestanaActiva\(usuarioId, tabId\.current\)/);
  assert.match(provider, /conBloqueo: conBloqueoCambioNegocio/);
  assert.match(provider, /limpiarPestana\(usuarioId, tab\)/);
});

test("limpiezaLocal rechequea la cola antes de cerrar IndexedDB", () => {
  const limpieza = leer("src/lib/limpiezaLocal.ts");
  assert.equal(
    (limpieza.match(/contarPendientesDeCola\(/g) ?? []).length,
    2,
  );
  assert.match(limpieza, /colaFinal/);
  assert.match(limpieza, /pendientesFinal/);
});

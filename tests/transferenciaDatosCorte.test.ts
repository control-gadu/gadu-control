import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parsearOpciones } from "../src/lib/transferenciaOferta.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("G4 conserva el consentimiento de clientes", () => {
  const opciones = parsearOpciones({
    catalogo: true,
    clientes: true,
    landing: true,
    consentimiento_clientes: true,
    pin: "NO",
    token: "NO",
  });
  assert.equal(opciones.consentimientoClientes, true);
  assert.equal("pin" in opciones, false);
  assert.equal("token" in opciones, false);
});

test("la red envía consentimiento_clientes a la RPC", () => {
  const red = leer("src/lib/transferenciaOfertaNube.ts");
  assert.match(red, /consentimiento_clientes: opciones\.consentimientoClientes/);
});

test("la migración G4 exige opciones completas y no muta históricos", () => {
  const sql = leer(
    "supabase/migrations/20270141740000_transferencia_datos_corte.sql",
  );
  assert.match(sql, /consentimiento_clientes/);
  assert.match(sql, /opcion_no_disponible/);
  assert.match(sql, /consentimiento_requerido/);
  assert.match(sql, /corte_detalle/);
  assert.match(sql, /trg_g4_validar_corte_transferencia/);
  assert.match(sql, /productos/);
  assert.match(sql, /clientes/);
  assert.match(sql, /cash_closures/);
  assert.doesNotMatch(sql, /update\s+public\.(gastos|cash_closures|balance)/i);
  assert.doesNotMatch(sql, /delete\s+from\s+public\.(gastos|cash_closures|balance|clientes|productos)/i);
  assert.doesNotMatch(sql, /update\s+public\.(clientes|productos|ventas)\s+set\s+creado_por/i);
});

test("la vista inicial exige consentimiento explícito", () => {
  const page = leer("src/app/perfil/transferencia/page.tsx");
  assert.match(page, /consentimientoClientes: consentimiento/);
  assert.match(page, /consentimiento explícito/);
  assert.match(page, /disabled=\{!email\.trim\(\) \|\| !consentimiento \|\| guardando\}/);
});

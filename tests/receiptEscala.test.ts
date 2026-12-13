import { test } from "node:test";
import assert from "node:assert/strict";

import { escalaParaCaptura } from "../src/lib/receiptEscala.ts";

test("el comprobante usa 2× en móvil para que el preview sea rápido", () => {
  assert.equal(escalaParaCaptura(390, 1), 2);
  assert.equal(escalaParaCaptura(390, 2), 2);
  assert.equal(escalaParaCaptura(390, 3), 2);
  assert.equal(escalaParaCaptura(639, 4), 2);
});

test("el comprobante conserva 3–4× en escritorio", () => {
  assert.equal(escalaParaCaptura(1200, 1), 3);
  assert.equal(escalaParaCaptura(1200, 2), 3);
  assert.equal(escalaParaCaptura(1200, 3), 3);
  assert.equal(escalaParaCaptura(1200, 4), 4);
});

test("valores inválidos caen a una escala segura de escritorio", () => {
  assert.equal(escalaParaCaptura(0, 0), 3);
  assert.equal(escalaParaCaptura(Number.NaN, Number.NaN), 3);
  assert.equal(escalaParaCaptura(1024, 9), 4);
});

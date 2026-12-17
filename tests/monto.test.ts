import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  esCeroMonto,
  normalizarMontoEnEdicion,
  numeroDeMonto,
} from "../src/lib/monto.ts";

test("normaliza ceros a la izquierda del entero", () => {
  assert.equal(normalizarMontoEnEdicion("05000"), "5000");
  assert.equal(normalizarMontoEnEdicion("005000"), "5000");
  assert.equal(normalizarMontoEnEdicion("000"), "0");
  assert.equal(normalizarMontoEnEdicion("0000"), "0");
});

test("preserva parte decimal y ceros decimales", () => {
  assert.equal(normalizarMontoEnEdicion("00.50"), "0.50");
  assert.equal(normalizarMontoEnEdicion("0.5"), "0.5");
  assert.equal(normalizarMontoEnEdicion("0.050"), "0.050");
  assert.equal(normalizarMontoEnEdicion("100.00"), "100.00");
  assert.equal(normalizarMontoEnEdicion("0050.005"), "50.005");
});

test("maneja coma como separador decimal", () => {
  assert.equal(normalizarMontoEnEdicion("00,50"), "0,50");
  assert.equal(normalizarMontoEnEdicion("0,5"), "0,5");
  assert.equal(normalizarMontoEnEdicion("000,5"), "0,5");
  assert.equal(normalizarMontoEnEdicion("100,00"), "100,00");
});

test("preserva separador decimal en curso", () => {
  assert.equal(normalizarMontoEnEdicion("0."), "0.");
  assert.equal(normalizarMontoEnEdicion("0,"), "0,");
  assert.equal(normalizarMontoEnEdicion("00."), "0.");
  assert.equal(normalizarMontoEnEdicion("0,"), "0,");
});

test("no toca valores no numéricos", () => {
  assert.equal(normalizarMontoEnEdicion("abc"), "abc");
  assert.equal(normalizarMontoEnEdicion(""), "");
  assert.equal(normalizarMontoEnEdicion("   "), "");
});

test("valores mixtos y edge cases", () => {
  assert.equal(normalizarMontoEnEdicion("000,5"), "0,5");
  assert.equal(normalizarMontoEnEdicion("0,050"), "0,050");
  assert.equal(normalizarMontoEnEdicion("0.050"), "0.050");
  assert.equal(normalizarMontoEnEdicion("005000,50"), "5000,50");
});

test("esCeroMonto detecta ceros", () => {
  assert.equal(esCeroMonto("0"), true);
  assert.equal(esCeroMonto("0.0"), true);
  assert.equal(esCeroMonto("0.00"), true);
  assert.equal(esCeroMonto("00.0"), true);
  assert.equal(esCeroMonto(".00"), true);
  assert.equal(esCeroMonto("0."), true);
  assert.equal(esCeroMonto("0,"), true);
  assert.equal(esCeroMonto("00"), true);
});

test("esCeroMonto rechaza no ceros", () => {
  assert.equal(esCeroMonto("5"), false);
  assert.equal(esCeroMonto("0.5"), false);
  assert.equal(esCeroMonto("0,5"), false);
  assert.equal(esCeroMonto("0.05"), false);
  assert.equal(esCeroMonto(""), false);
  assert.equal(esCeroMonto("abc"), false);
});

/* -------------------------------------------------------------------------- */
/* Consolidación: negativos, separador inicial y conversión numérica           */
/* -------------------------------------------------------------------------- */

test("normaliza ceros también en negativos y conserva el signo", () => {
  assert.equal(normalizarMontoEnEdicion("-050"), "-50");
  assert.equal(normalizarMontoEnEdicion("-005000"), "-5000");
  assert.equal(normalizarMontoEnEdicion("-000"), "-0");
  assert.equal(normalizarMontoEnEdicion("-00.50"), "-0.50");
  assert.equal(normalizarMontoEnEdicion("-000,5"), "-0,5");
  assert.equal(normalizarMontoEnEdicion("-.5"), "-0.5");
  assert.equal(normalizarMontoEnEdicion("-0"), "-0");
  // El guion solo es un estado intermedio válido mientras se escribe.
  assert.equal(normalizarMontoEnEdicion("-"), "-");
});

test("normaliza ceros con signo + también", () => {
  assert.equal(normalizarMontoEnEdicion("+050"), "+50");
  assert.equal(normalizarMontoEnEdicion("+00.5"), "+0.5");
});

test("acepta separador decimal al inicio de la escritura", () => {
  assert.equal(normalizarMontoEnEdicion(".5"), "0.5");
  assert.equal(normalizarMontoEnEdicion(",5"), "0,5");
  assert.equal(normalizarMontoEnEdicion(".00"), "0.00");
  assert.equal(normalizarMontoEnEdicion("-.5"), "-0.5");
});

test("esCeroMonto reconoce el cero con signo (para seleccionar al enfocar)", () => {
  assert.equal(esCeroMonto("-0"), true);
  assert.equal(esCeroMonto("-0.00"), true);
  assert.equal(esCeroMonto("-0,00"), true);
  assert.equal(esCeroMonto("+0"), true);
  assert.equal(esCeroMonto(" -0 "), true);
  assert.equal(esCeroMonto("-0.5"), false);
  assert.equal(esCeroMonto("-"), false);
  assert.equal(esCeroMonto("+"), false);
});

test("numeroDeMonto devuelve el valor numérico esperado", () => {
  assert.equal(numeroDeMonto("05000"), 5000);
  assert.equal(numeroDeMonto("0,5"), 0.5);
  assert.equal(numeroDeMonto("0.5"), 0.5);
  assert.equal(numeroDeMonto("0050.005"), 50.005);
  assert.equal(numeroDeMonto("-050"), -50);
  assert.equal(numeroDeMonto("-0,5"), -0.5);
  // Borrar/dejar vacío vale 0 y no revienta.
  assert.equal(numeroDeMonto(""), 0);
  assert.equal(numeroDeMonto("   "), 0);
  assert.equal(numeroDeMonto("0."), 0);
  assert.equal(numeroDeMonto("0,"), 0);
  // Basura o estados intermedios → 0.
  assert.equal(numeroDeMonto("abc"), 0);
  assert.equal(numeroDeMonto("-"), 0);
  assert.equal(numeroDeMonto(null), 0);
  assert.equal(numeroDeMonto(undefined), 0);
});

/* -------------------------------------------------------------------------- */
/* MontoInput — contrato estático                                              */
/* -------------------------------------------------------------------------- */

const montoInput = readFileSync(
  new URL("../src/components/ui/monto-input.tsx", import.meta.url),
  "utf8",
);

test("MontoInput normaliza lo escrito con el helper y permite vaciar", () => {
  assert.match(montoInput, /normalizarMontoEnEdicion/);
  assert.match(montoInput, /const normalizado = normalizarMontoEnEdicion\(raw\)/);
  assert.match(montoInput, /onValueChange\(normalizado\)/);
  // No hay fallback que fuerce "0" cuando el campo queda vacío.
  assert.doesNotMatch(montoInput, /normalizado \|\| "0"/);
  assert.doesNotMatch(montoInput, /onValueChange\(normalizado \|\|/);
});

test("MontoInput selecciona el cero al enfocar y no deja selección colgada", () => {
  assert.match(montoInput, /esCeroMonto\(value\)/);
  assert.match(montoInput, /el\.select\(\)/);
  assert.match(montoInput, /document\.activeElement === el/);
  assert.match(montoInput, /esCeroMonto\(el\.value\)/);
  assert.match(montoInput, /clearTimeout\(seleccionTimerRef\.current\)/);
  assert.match(montoInput, /limpiarSeleccionPendiente\(\);/);
  // Se limpia en blur y al desmontar.
  assert.match(montoInput, /const handleBlur = \(event: React\.FocusEvent<HTMLInputElement>\) => \{\s*limpiarSeleccionPendiente\(\);/);
  assert.match(montoInput, /React\.useEffect\(\(\) => limpiarSeleccionPendiente, \[limpiarSeleccionPendiente\]\)/);
});

test("MontoInput conserva el contrato controlado y pasa las props nativas", () => {
  assert.match(montoInput, /value=\{value\}/);
  assert.match(montoInput, /onChange=\{handleChange\}/);
  assert.match(montoInput, /onFocus=\{handleFocus\}/);
  assert.match(montoInput, /onBlur=\{handleBlur\}/);
  assert.match(montoInput, /ref=\{ref\}/);
  assert.match(montoInput, /\{\.\.\.props\}/);
  assert.match(montoInput, /onChange\(syntheticEvent\)/);
  assert.match(montoInput, /export const MontoInput = React\.forwardRef/);
});

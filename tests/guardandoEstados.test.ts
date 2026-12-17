import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const modal = leer("src/components/productos/NuevoProductoModal.tsx");

/**
 * Tramo T1 — Feedback granular al guardar producto.
 * Verifica que el estado `guardando` distinga etapas y el botón muestre
 * la etiqueta correspondiente.
 */

test("el estado guardando usa union type con etapas granulares", () => {
  // Declaración del estado con union type explícito
  assert.match(
    modal,
    /const \[guardando, setGuardando\] = useState<false \| "validando" \| "guardando">\(false\);/,
  );
});

test("setGuardando se llama con 'validando' tras validaciones y antes de guardar", () => {
  const guardarFn = modal.slice(
    modal.indexOf("const guardar = async"),
    modal.indexOf("const guardar = async", modal.indexOf("const guardar = async") + 1),
  );

  // Tras validaciones y setError(""), se setea "validando"
  assert.match(guardarFn, /setError\(""\);/);
  assert.match(guardarFn, /setGuardando\("validando"\);/);
  // Luego, antes de la escritura local, se setea "guardando"
  assert.match(guardarFn, /setGuardando\("guardando"\);/);
  // En finally vuelve a false
  assert.match(guardarFn, /finally \{[\s\S]*setGuardando\(false\);/);
});

test("el botón de guardar muestra etiqueta según etapa", () => {
  const footerStart = modal.indexOf("footer={");
  const firstClose = modal.indexOf("}>", footerStart);
  const secondClose = modal.indexOf("}>", firstClose + 1);
  const footerEnd = secondClose + 2;
  const footer = modal.slice(footerStart, footerEnd);

  // El segundo botón (submit) tiene loading={guardando !== false}
  assert.match(footer, /type="submit"/);
  assert.match(footer, /loading=\{guardando !== false\}/);

  // Etiquetas por estado
  assert.match(footer, /guardando === "validando"/);
  assert.match(footer, /"Validando…"/);
  assert.match(footer, /guardando === "guardando"/);
  assert.match(footer, /"Guardando…"/);
  // Sigue respetando subiendoFoto
  assert.match(footer, /subiendoFoto/);
  assert.match(footer, /"Subiendo foto…"/);
  // Y los estados idle
  assert.match(footer, /esEdicion/);
  assert.match(footer, /"Guardar cambios"/);
  assert.match(footer, /"Agregar al catálogo"/);
});
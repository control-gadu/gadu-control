import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const modal = readFileSync(
  new URL("../src/components/productos/NuevoProductoModal.tsx", import.meta.url),
  "utf8",
);
const camara = readFileSync(
  new URL("../src/components/productos/reemplazar-foto-producto.tsx", import.meta.url),
  "utf8",
);
const editor = readFileSync(
  new URL("../src/components/productos/editor-foto-producto.tsx", import.meta.url),
  "utf8",
);
const storage = readFileSync(
  new URL("../src/lib/storageProductos.ts", import.meta.url),
  "utf8",
);

test("el modal recorta nuevas y guardadas, y permite reordenar", () => {
  assert.match(modal, /EditorFotoProducto/);
  assert.match(modal, /ajustarFotoGuardada/);
  assert.match(modal, /cargarBlobFoto/);
  assert.match(modal, /subirImagenProductoProcesada/);
  assert.match(modal, /moverFoto/);
  assert.match(modal, /Mover foto a la izquierda/);
  assert.match(modal, /Mover foto a la derecha/);
  assert.match(modal, /Ajustar foto/);
});

test("la cámara de la tarjeta usa el mismo editor", () => {
  assert.match(camara, /EditorFotoProducto/);
  assert.match(camara, /subirImagenProductoProcesada/);
  assert.match(camara, /Foto agregada/);
  assert.match(camara, /foto_estado: "verde"/);
});

test("el editor muestra el encuadre 4:5, arrastre y zoom", () => {
  assert.match(editor, /rectanguloRecorte/);
  assert.match(editor, /desplazarRecorte/);
  assert.match(editor, /dimensionesSalidaRecorte/);
  assert.match(editor, /Guardar recorte/);
  assert.match(editor, /Arrastrá/);
  assert.match(editor, /Zoom/);
});

test("Storage sube el recorte procesado y descarga fotos guardadas", () => {
  assert.match(storage, /subirImagenProductoProcesada/);
  assert.match(storage, /descargarImagenProducto/);
  assert.match(storage, /validarArchivoImagen/);
});

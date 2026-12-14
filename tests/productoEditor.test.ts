import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const modal = readFileSync(
  new URL("../src/components/productos/NuevoProductoModal.tsx", import.meta.url),
  "utf8",
);
const camara = readFileSync(
  new URL(
    "../src/components/productos/reemplazar-foto-producto.tsx",
    import.meta.url,
  ),
  "utf8",
);
const editorPromo = readFileSync(
  new URL(
    "../src/components/productos/promo-relampago-editor.tsx",
    import.meta.url,
  ),
  "utf8",
);
const nubePromo = readFileSync(
  new URL("../src/lib/promoNube.ts", import.meta.url),
  "utf8",
);
const tarjeta = readFileSync(
  new URL("../src/components/catalogo/tarjeta-producto.tsx", import.meta.url),
  "utf8",
);

test("la cámara agrega fotos, conserva la galería y actualiza el semáforo", () => {
  assert.match(camara, /multiple/);
  assert.match(camara, /normalizarGaleria/);
  assert.match(camara, /agregarFoto/);
  assert.match(camara, /imagenes:/);
  assert.match(camara, /foto_estado: "verde"/);
  assert.match(camara, /medirFoto/);
  assert.match(camara, /AVISO_FOTO_VERTICAL/);
  assert.doesNotMatch(camara, /eliminarImagenProductoAnterior/);
});

test("el alta avisa que las fotos deben ser verticales", () => {
  assert.match(modal, /AVISO_FOTO_VERTICAL/);
  assert.match(modal, /medirFoto/);
  assert.match(modal, /esFotoVertical/);
});

test("categorías: lista completa sin datalist filtrado y SKU obligatorio", () => {
  assert.doesNotMatch(modal, /<datalist/);
  assert.match(modal, /role="listbox"/);
  assert.match(modal, /Mostrar todas las categorías/);
  assert.match(modal, /categoriasAbiertas/);
  assert.match(modal, /aria-required="true"/);
  assert.match(modal, /El código \(SKU\) es obligatorio/);
});

test("el editor usa el listado completo de SKU y avisa duplicados", () => {
  const editor = readFileSync(
    new URL(
      "../src/components/productos/NuevoProductoModal.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(editor, /useCodigosProductoSku\(\)/);
  assert.match(editor, /const skuDuplicado = Boolean/);
  assert.match(editor, /Generar SKU nuevo/);
  assert.match(editor, /codigoEnUso\(codigosSku/);
});

test("se pueden crear etiquetas libres desde el editor de producto", () => {
  assert.match(modal, /agregarEtiquetaComercial/);
  assert.match(modal, /Etiquetas personalizadas/);
  assert.match(modal, /Nueva etiqueta comercial/);
  assert.match(modal, /Se guardan y se muestran como sello/);
  assert.match(tarjeta, /etiquetasPersonalizadas/);
});

test("el editor guarda ocasiones internas sin mostrarlas como sello", () => {
  assert.match(modal, /OCASIONES_INTERNAS/);
  assert.match(modal, /etiquetaOcasionInterna/);
  assert.match(modal, /Ocasiones internas/);
  assert.match(modal, /ocasion:/);
  assert.match(modal, /Nueva ocasión interna/);
  assert.match(modal, /guardarOcasionPersonalizada/);
  assert.match(tarjeta, /ocasion:/);
});

test("la promo se puede eliminar con confirmación y sin SQL nuevo", () => {
  assert.match(editorPromo, /ConfirmDialog/);
  assert.match(editorPromo, /Eliminar promo/);
  assert.match(editorPromo, /eliminarPromo/);
  assert.match(nubePromo, /\.delete\(\)/);
  assert.match(nubePromo, /\.eq\("negocio_id", negocioId\)/);
});

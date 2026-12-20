import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const carrito = readFileSync(
  new URL("../src/components/catalogo/carrito-consulta.tsx", import.meta.url),
  "utf8",
);
const acciones = readFileSync(
  new URL("../src/components/catalogo/acciones-producto.tsx", import.meta.url),
  "utf8",
);
const campos = readFileSync(
  new URL("../src/components/catalogo/datos-comprador-campos.tsx", import.meta.url),
  "utf8",
);
const panel = readFileSync(
  new URL("../src/components/ventas/cliente-del-pedido.tsx", import.meta.url),
  "utf8",
);
const venta = readFileSync(
  new URL("../src/app/ventas/nueva/page.tsx", import.meta.url),
  "utf8",
);

test("carrito y ficha piden los datos del comprador", () => {
  assert.match(carrito, /DatosCompradorCampos/);
  assert.match(carrito, /comprador/);
  assert.match(acciones, /DatosCompradorCampos/);
  assert.match(acciones, /comprador/);
  assert.match(campos, /Tus datos para la venta/);
  assert.match(campos, /Nombre/);
  assert.match(campos, /Apellido/);
  assert.match(campos, /WhatsApp/);
});

test("venta nueva muestra el panel Cliente del pedido y permite pegar el mensaje", () => {
  assert.match(venta, /ClienteDelPedido/);
  assert.match(venta, /onClienteListo/);
  assert.match(panel, /Cliente del pedido/);
  assert.match(panel, /Pegar mensaje de WhatsApp/);
  assert.match(panel, /Extraer datos del mensaje/);
  assert.match(panel, /buscarClientesSimilares/);
  assert.match(panel, /Guardar en Clientes/);
  assert.match(panel, /crearClienteLocal/);
  assert.match(panel, /nombreCompletoComprador/);
});

test("el panel avisa extracción parcial y acota el mensaje pegado", () => {
  assert.match(panel, /MAX_TEXTO_COMPRADOR/);
  assert.match(panel, /maxLength=\{MAX_TEXTO_COMPRADOR\}/);
  assert.match(panel, /pegado\.slice\(0, MAX_TEXTO_COMPRADOR\)/);
  assert.match(panel, /setNotaExtraccion/);
  assert.match(panel, /Datos parciales del comprador/);
  assert.match(panel, /Extracción parcial\. Faltan:/);
  assert.match(panel, /role="status"/);
  assert.match(panel, /aria-live="polite"/);
});

test("el panel detecta productos del mensaje: lista editable y botón explícito para aplicarlos", () => {
  assert.match(panel, /parsearProductosWhatsApp/);
  assert.match(panel, /emparejarProductosDetectados/);
  assert.match(panel, /Productos detectados en el mensaje/);
  assert.match(panel, /Aplicar productos al pedido/);
  assert.match(panel, /cambiarCantidadDetectada/);
  assert.match(panel, /type="number"/);
  assert.match(panel, /onAplicarProductos/);
  // La página conecta el catálogo vivo y aplica lo detectado al carrito.
  assert.match(venta, /productos=\{productosParaVenta\}/);
  assert.match(venta, /onAplicarProductos=\{aplicarProductosDetectados\}/);
  assert.match(venta, /const aplicarProductosDetectados = \(/);
});

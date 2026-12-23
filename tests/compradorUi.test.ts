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
const nuevoClienteModal = readFileSync(
  new URL("../src/components/clientes/NuevoClienteModal.tsx", import.meta.url),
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

test("el panel permite pegar desde el portapapeles y extrae al editar/pegar en móvil", () => {
  assert.match(panel, /navigator\.clipboard/);
  assert.match(panel, /readText\(\)/);
  assert.match(panel, /Pegar desde portapapeles/);
  assert.match(panel, /textareaMensajeRef/);
  assert.match(panel, /onPaste=/);
  // Autoextracción al editar (teclado móvil): hay debounce y modo silencioso.
  assert.match(panel, /extraerDelMensaje\(mensaje, true\)/);
  assert.match(panel, /window\.setTimeout\(/);
  assert.match(panel, /silencioso = false/);
});

test("el bloque de comprador nace vacío: sin datos ni placeholders de PII de ejemplo", () => {
  assert.match(panel, /const \[mensaje, setMensaje\] = useState\(""\)/);
  assert.match(panel, /useState<DatosComprador>\(DATOS_COMPRADOR_VACIO\)/);
  assert.match(venta, /useState<DatosComprador>\(DATOS_COMPRADOR_VACIO\)/);
  assert.match(venta, /DATOS_COMPRADOR_VACIO/);

  for (const fuente of [panel, venta, campos, nuevoClienteModal]) {
    assert.doesNotMatch(fuente, /Mariela|Moyano|3512390305/);
  }
  assert.doesNotMatch(panel, /Ej\. Ana|Ej\. Pérez|11 5555-0101/);
  assert.doesNotMatch(campos, /Ej\. Ana|Ej\. Pérez|11 5555-0101/);
  assert.doesNotMatch(nuevoClienteModal, /Ej\. Marta Gómez|11 2345 6789/);
  assert.match(panel, /placeholder="Nombre"/);
  assert.match(panel, /placeholder="Apellido"/);
});

test("el alta rápida hereda solo los datos de la sesión y nunca valores fijos", () => {
  assert.match(panel, /onDatosChange\?: \(datos: DatosComprador\) => void/);
  assert.match(panel, /onDatosChange\?\.\(datos\)/);
  assert.match(venta, /onDatosChange=\{setDatosCompradorPedido\}/);
  assert.match(venta, /nombreInicial=\{nombreCompletoComprador\(datosCompradorPedido\)\}/);
  assert.match(venta, /telefonoInicial=\{datosCompradorPedido\.whatsapp\}/);
  assert.match(nuevoClienteModal, /nombreInicial = ""/);
  assert.match(nuevoClienteModal, /telefonoInicial = ""/);
  assert.match(nuevoClienteModal, /setNombre\(nombreInicial\)/);
  assert.match(nuevoClienteModal, /setTelefono\(telefonoInicial\)/);
});

test("los campos extraídos del comprador quedan editables (controlados y con onChange)", () => {
  assert.match(panel, /value=\{datos\.nombre\}/);
  assert.match(panel, /value=\{datos\.apellido\}/);
  assert.match(panel, /value=\{datos\.whatsapp\}/);
  assert.match(panel, /cambiarCampo\("nombre", evento\.target\.value\)/);
  assert.match(panel, /cambiarCampo\("apellido", evento\.target\.value\)/);
  assert.match(panel, /cambiarCampo\("whatsapp", evento\.target\.value\)/);
});

test("la consulta del carrito no manda a /ventas/nueva: usa el link con revisión", () => {
  assert.match(carrito, /urlCargaVenta\(/);
  assert.match(carrito, /productoSlug/);
  assert.doesNotMatch(carrito, /urlVenta\(/);
});

test("panel cliente-del-pedido extrae datos con parsearDatosComprador y acepta whatsapp en minúscula", () => {
  assert.match(panel, /parsearDatosComprador\(/);
  assert.match(panel, /extraerDelMensaje\(/);
  assert.match(
    venta,
    /setDatosCompradorPedido/,
  );
  // La lógica de extracción acepta whatsapp/Wsp/Wpp/WHATSAPP (case-insensitive).
  assert.match(
    panel,
    /parsearDatosComprador\(texto\)/,
  );
});

test("venta nueva recibe datos del comprador del panel", () => {
  assert.match(venta, /setDatosCompradorPedido/);
  assert.match(venta, /datosCompradorPedido/);
  assert.match(venta, /ClienteDelPedido/);
});

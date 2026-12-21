import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DATOS_COMPRADOR_VACIO,
  bloqueDatosComprador,
  nombreCompletoComprador,
  parsearDatosComprador,
  type DatosComprador,
} from "../src/lib/comprador.ts";
import {
  emparejarProductosDetectados,
  parsearMensajeVentaWhatsApp,
  parsearProductosWhatsApp,
} from "../src/lib/ventaWhatsApp.ts";
import { mensajeCompraProducto, urlCargaVenta } from "../src/lib/catalogo.ts";
import {
  armarRevisionPrecarga,
  dependenciasPrecargaVenta,
  parsearItemsPrecarga,
  planificarCargaRevisionPrecarga,
  type ProductoRevision,
} from "../src/lib/ventaPrecarga.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * Usuarios simulados (siempre ficticios; nunca datos reales):
 * catálogo → WhatsApp → revisión previa → cliente → venta → comprobante.
 */

const ID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ID_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ID_FANTASMA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const REF = "11111111-1111-4111-8111-111111111111";
const CLIENTE_ID = "22222222-2222-4222-8222-222222222222";
const AHORA = "2026-12-21T15:00:00.000Z";
const NEGOCIO = "negocio-simulado";

const COMPRADOR_ALFA: DatosComprador = {
  nombre: "Prueba",
  apellido: "Alfa",
  whatsapp: "11 0000 0001",
};
const COMPRADOR_BETA: DatosComprador = {
  nombre: "Ficticia",
  apellido: "Beta",
  whatsapp: "11 0000 0002",
};

const productosBase: ProductoRevision[] = [
  { id: ID_A, nombre: "Aritos de prueba", stock_actual: 8, precio_venta: 1500 },
];

const banner = leer("src/components/catalogo/banner-intencion-venta.tsx");
const ventaNueva = leer("src/app/ventas/nueva/page.tsx");
const revisionUi = leer("src/components/ventas/revision-precarga-venta.tsx");
const panel = leer("src/components/ventas/cliente-del-pedido.tsx");
const nuevoCliente = leer("src/components/clientes/NuevoClienteModal.tsx");
const recibo = leer("src/components/receipt/ReciboPreviewModal.tsx");

test("simulación 1 producto: ficha pública vender=1 → WhatsApp → revisión previa → venta", () => {
  const url = urlCargaVenta({
    negocioSlug: NEGOCIO,
    items: [{ productoId: ID_A, productoSlug: "aritos-de-prueba", cantidad: 2 }],
    referido: REF,
  });
  assert.ok(url);
  const publicada = new URL(`https://gaducontrol.vercel.app${url}`);
  assert.equal(publicada.pathname, `/catalogo/${NEGOCIO}/aritos-de-prueba`);
  assert.equal(publicada.searchParams.get("vender"), "1");
  assert.equal(publicada.searchParams.get("ref"), REF);
  assert.equal(publicada.searchParams.get("cantidad"), "2");
  assert.equal(publicada.searchParams.get("producto_id"), null);
  assert.doesNotMatch(url, /\/ventas\/nueva/);
  // Los datos del comprador nunca viajan en la URL.
  assert.doesNotMatch(url, /Alfa|Ficticia|Beta|1100000001|1100000002/i);

  // El mensaje de compra usa la ficha pública (con vender=1) y conserva datos.
  const urlPublica = publicada.toString();
  const mensaje = mensajeCompraProducto(
    "Aritos de prueba",
    "SIM-001",
    1500,
    urlPublica,
    REF,
    null,
    null,
    null,
    null,
    null,
    "ARS",
    COMPRADOR_ALFA,
  );
  assert.ok(mensaje.includes(`Para cargar la venta: ${urlPublica}`));
  assert.doesNotMatch(mensaje, /\/ventas\/nueva/);
  assert.deepEqual(parsearDatosComprador(mensaje), COMPRADOR_ALFA);

  // El banner de la ficha navega a la revisión previa (items=), nunca a producto_id.
  assert.match(banner, /items=\$\{encodeURIComponent\(/);
  assert.match(banner, /cantidadEfectiva/);
  assert.doesNotMatch(banner, /producto_id=/);

  // Simula el salto del banner con la cantidad que vino de la ficha.
  const items = parsearItemsPrecarga(`${ID_A}:2`);
  assert.deepEqual(items.items, [{ productoId: ID_A, cantidad: 2 }]);
  assert.equal(items.descartados, 0);
  assert.deepEqual(
    dependenciasPrecargaVenta({
      clienteIdUrl: null,
      productoIdUrl: null,
      cantidadItemsPrecargados: items.items.length,
    }),
    { clientes: false, productos: true, hay: true },
  );

  const revision = armarRevisionPrecarga({
    items: items.items,
    productos: productosBase,
    ahora: AHORA,
  });
  assert.equal(revision.lineas.length, 1);
  assert.deepEqual(
    revision.lineas.map((l) => [
      l.productoId,
      l.cantidadPedida,
      l.cantidadAplicable,
      l.precioUnitario,
      l.subtotal,
      l.estado,
    ]),
    [[ID_A, 2, 2, 1500, 3000, "ok"]],
  );
  assert.equal(revision.totales.subtotal, 3000);
  assert.equal(revision.totales.unidadesPedidas, 2);
  assert.equal(revision.hayParaCargar, true);

  // Sólo "Ir a la venta" puebla el carrito; la página muestra primero la revisión.
  assert.match(ventaNueva, /if \(revisionPendiente\) \{/);
  assert.match(ventaNueva, /<RevisionPrecargaVenta/);
  assert.match(ventaNueva, /onCargar=\{cargarRevisionPrecarga\}/);
  const plan = planificarCargaRevisionPrecarga({
    lineas: revision.lineas,
    reservas: [],
    ahora: AHORA,
  });
  assert.deepEqual(plan.items, [
    { productoId: ID_A, cantidad: 2, reservasIds: [] },
  ]);
});

test("simulación pack multi-ítem: todas las líneas con ok, ajustada, sin_stock y no_encontrado", () => {
  const productos: ProductoRevision[] = [
    {
      id: ID_A,
      nombre: "Producto Alfa",
      stock_actual: 5,
      precio_venta: 1000,
    },
    {
      id: ID_B,
      nombre: "Producto Beta",
      stock_actual: 1,
      precio_venta: 2000,
    },
    {
      id: ID_C,
      nombre: "Producto Gama",
      stock_actual: 0,
      precio_venta: 5000,
    },
  ];
  const consulta = `${ID_A}:2,${ID_B}:3,${ID_C}:1,${ID_FANTASMA}:1`;
  const items = parsearItemsPrecarga(consulta);
  assert.equal(items.items.length, 4);
  assert.equal(items.descartados, 0);
  assert.equal(items.truncado, false);

  const revision = armarRevisionPrecarga({
    items: items.items,
    productos,
    ahora: AHORA,
  });
  assert.equal(revision.lineas.length, 4);
  assert.deepEqual(
    revision.lineas.map((l) => [
      l.productoId,
      l.nombre,
      l.cantidadPedida,
      l.cantidadAplicable,
      l.stockVisible,
      l.subtotal,
      l.estado,
    ]),
    [
      [ID_A, "Producto Alfa", 2, 2, 5, 2000, "ok"],
      [ID_B, "Producto Beta", 3, 1, 1, 2000, "ajustada"],
      [ID_C, "Producto Gama", 1, 0, 0, 0, "sin_stock"],
      [ID_FANTASMA, "", 1, 0, 0, 0, "no_encontrado"],
    ],
  );
  assert.deepEqual(revision.totales, {
    lineas: 4,
    conAviso: 3,
    unidadesPedidas: 7,
    unidadesAplicables: 3,
    subtotal: 4000,
  });
  assert.equal(revision.hayParaCargar, true);

  // La pantalla de revisión lista TODAS las líneas con sus 4 etiquetas de estado.
  assert.match(revisionUi, /\{lineas\.map\(\(linea\) => \{/);
  for (const etiqueta of [
    "Listo",
    "Ajustada",
    "Sin stock visible",
    "No encontrado",
  ]) {
    assert.ok(revisionUi.includes(`"${etiqueta}"`), `falta etiqueta ${etiqueta}`);
  }
  assert.match(revisionUi, /Producto no encontrado/);
  assert.match(revisionUi, /formatMoney\(linea\.subtotal\)/);
  assert.match(revisionUi, /Total estimado/);

  // Al ir a la venta sólo se cargan las unidades aplicables; el resto avisa.
  const plan = planificarCargaRevisionPrecarga({
    lineas: revision.lineas,
    reservas: [],
    ahora: AHORA,
  });
  assert.deepEqual(plan.items, [
    { productoId: ID_A, cantidad: 2, reservasIds: [] },
    { productoId: ID_B, cantidad: 1, reservasIds: [] },
  ]);
});

test("simulación extracción dinámica: dos compradores ficticios, edición y fallback de portapapeles", () => {
  const mensajeAlfa = bloqueDatosComprador(COMPRADOR_ALFA);
  const mensajeBeta = [
    "Hola! Quiero:",
    "• 2 × Aritos de prueba — $ 3.000",
    "",
    bloqueDatosComprador(COMPRADOR_BETA),
  ].join("\n");

  assert.deepEqual(parsearDatosComprador(mensajeAlfa), COMPRADOR_ALFA);
  assert.deepEqual(parsearDatosComprador(mensajeBeta), COMPRADOR_BETA);
  // Extraer o editar nunca muta el estado vacío compartido ni deja defaults.
  assert.deepEqual(DATOS_COMPRADOR_VACIO, {
    nombre: "",
    apellido: "",
    whatsapp: "",
  });
  assert.equal(nombreCompletoComprador(COMPRADOR_ALFA), "Prueba Alfa");
  assert.equal(nombreCompletoComprador(COMPRADOR_BETA), "Ficticia Beta");
  assert.notEqual(
    nombreCompletoComprador(COMPRADOR_ALFA),
    nombreCompletoComprador(COMPRADOR_BETA),
  );

  // El mensaje también trae líneas de producto emparejables al catálogo.
  const lectura = parsearMensajeVentaWhatsApp(mensajeBeta);
  assert.deepEqual(lectura.comprador, COMPRADOR_BETA);
  assert.deepEqual(lectura.productos, [
    { nombre: "Aritos de prueba", cantidad: 2 },
  ]);
  assert.deepEqual(parsearProductosWhatsApp(mensajeBeta), lectura.productos);
  const emparejados = emparejarProductosDetectados(
    lectura.productos,
    productosBase,
  );
  assert.deepEqual(emparejados.coincidencias, [
    { productoId: ID_A, nombre: "Aritos de prueba", cantidad: 2 },
  ]);
  assert.deepEqual(emparejados.sinCoincidencia, []);

  // UI: textarea vacío al montar; campos controlados y editables a mano.
  assert.match(panel, /const \[mensaje, setMensaje\] = useState\(""\)/);
  assert.match(panel, /useState<DatosComprador>\(DATOS_COMPRADOR_VACIO\)/);
  assert.match(panel, /value=\{datos\.nombre\}/);
  assert.match(panel, /value=\{datos\.apellido\}/);
  assert.match(panel, /value=\{datos\.whatsapp\}/);
  assert.match(panel, /cambiarCampo\("nombre", evento\.target\.value\)/);
  assert.match(panel, /cambiarCampo\("apellido", evento\.target\.value\)/);
  assert.match(panel, /cambiarCampo\("whatsapp", evento\.target\.value\)/);

  // Fallback real cuando navigator.clipboard.readText() falla o no existe:
  // catch → foco al textarea + aviso, y finally devuelve el botón a normal.
  const inicioPegar = panel.indexOf("const pegarDesdePortapapeles = async () => {");
  const finPegar = panel.indexOf("const cambiarCampo =", inicioPegar);
  assert.ok(inicioPegar >= 0 && finPegar > inicioPegar);
  const pegar = panel.slice(inicioPegar, finPegar);
  assert.match(pegar, /!navigator\.clipboard\?\.readText/);
  assert.match(pegar, /\} catch \{[\s\S]{0,420}textareaMensajeRef\.current\?\.focus\(\)/);
  assert.match(pegar, /No pudimos leer el portapapeles/);
  assert.match(pegar, /Mantener → Pegar/);
  assert.match(pegar, /finally \{\s*\n\s*setLeyendoPortapapeles\(false\);/);

  // Alta rápida: al abrir hereda SOLO nombre/teléfono iniciales de la sesión;
  // limpia dirección, notas y errores; al cerrar borra todo el formulario para
  // que el comprador anterior no quede en el siguiente.
  assert.match(
    nuevoCliente,
    /useEffect\(\(\) => \{\s*\n\s*if \(!isOpen\) return;\s*\n\s*setNombre\(nombreInicial\);\s*\n\s*setTelefono\(telefonoInicial\);\s*\n\s*setDireccion\(""\);\s*\n\s*setNotas\(""\);\s*\n\s*setErrores\(\{\}\);\s*\n\s*\}, \[isOpen, nombreInicial, telefonoInicial\]\);/,
  );
  assert.match(nuevoCliente, /const limpiar = \(\) => \{[\s\S]{0,220}setNombre\(""\);[\s\S]{0,80}setTelefono\(""\);/);
  assert.match(nuevoCliente, /setDireccion\(""\);\s*\n\s*setNotas\(""\);/);
  assert.match(nuevoCliente, /const cerrar = \(\) => \{\s*\n\s*limpiar\(\);\s*\n\s*onClose\(\);\s*\n\s*\};/);
  assert.match(nuevoCliente, /<Sheet\s+open=\{isOpen\}\s+onClose=\{cerrar\}/);
  assert.match(
    ventaNueva,
    /nombreInicial=\{nombreCompletoComprador\(datosCompradorPedido\)\}/,
  );
  assert.match(ventaNueva, /telefonoInicial=\{datosCompradorPedido\.whatsapp\}/);
});

test("simulación venta + comprobante: cliente e ítems pasan a /ventas/nueva y el envío confirma/está/reintenta", () => {
  // Link con cliente + 3 ítems: el gate espera clientes y productos.
  assert.deepEqual(
    dependenciasPrecargaVenta({
      clienteIdUrl: CLIENTE_ID,
      productoIdUrl: null,
      cantidadItemsPrecargados: 3,
    }),
    { clientes: true, productos: true, hay: true },
  );

  const productos: ProductoRevision[] = [
    { id: ID_A, nombre: "Producto Alfa", stock_actual: 5, precio_venta: 1000 },
    { id: ID_B, nombre: "Producto Beta", stock_actual: 4, precio_venta: 2000 },
    { id: ID_C, nombre: "Producto Gama", stock_actual: 3, precio_venta: 500 },
  ];
  const revision = armarRevisionPrecarga({
    items: `${ID_A}:1,${ID_B}:2,${ID_C}:1`,
    productos,
    ahora: AHORA,
  });
  const plan = planificarCargaRevisionPrecarga({
    lineas: revision.lineas,
    reservas: [],
    ahora: AHORA,
  });
  assert.deepEqual(plan.items, [
    { productoId: ID_A, cantidad: 1, reservasIds: [] },
    { productoId: ID_B, cantidad: 2, reservasIds: [] },
    { productoId: ID_C, cantidad: 1, reservasIds: [] },
  ]);

  // La página aplica cliente (desde URL) + ítems y continúa con el paso correcto.
  assert.match(ventaNueva, /if \(clienteValido\) setClienteId\(clienteValido\.id\);/);
  assert.match(
    ventaNueva,
    /if \(itemsUrlPrecarga\.length > 0\) \{\s*\n\s*setRevisionPendiente\(true\);/,
  );
  const inicioCarga = ventaNueva.indexOf("const cargarRevisionPrecarga = () => {");
  const finCarga = ventaNueva.indexOf("const descartarRevisionPrecarga = () => {");
  assert.ok(inicioCarga >= 0 && finCarga > inicioCarga);
  const carga = ventaNueva.slice(inicioCarga, finCarga);
  assert.match(carga, /setItems\(\(previos\) => \(previos\.length > 0 \? previos : nuevos\)\)/);
  assert.match(carga, /setPaso\(clienteId \? 2 : 1\)/);

  // Comprobante: confirmación visual del destinatario, estado de carga,
  // cancelación/error con reintento y envío sólo tras “Confirmar y enviar”.
  for (const texto of [
    "Confirmá el destinatario",
    "Confirmar y enviar",
    "Compartiendo comprobante…",
    "Reintentar envío",
    "No pudimos compartir el comprobante. Reintentá o descargalo.",
  ]) {
    assert.ok(recibo.includes(texto), `falta texto del comprobante: ${texto}`);
  }
  assert.match(recibo, /const nombreDestinatario =/);
  assert.match(recibo, /clienteNombre\.trim\(\) \|\| recibo\?\.clienteNombre\?\.trim\(\) \|\| "Cliente"/);
  assert.match(recibo, /formatPhone\(telefonoDestinatario\)/);
  assert.match(recibo, /Sin teléfono: WhatsApp se abrirá sin un chat elegido/);
  assert.match(recibo, /await compartirReciboWhatsApp\(datos, blob\)/);
  assert.match(recibo, /resultado === "cancelado"/);
  assert.match(recibo, /loading=\{compartiendo\}/);
  assert.match(recibo, /disabled=\{\s*!blob \|\|\s*generando \|\|\s*esperandoDatos \|\|\s*compartiendo \|\|\s*confirmandoCompartir\s*\}/);
  assert.match(recibo, /onClick=\{pedirConfirmacionCompartir\}/);
  // El nombre que se muestra como destinatario puede ser el editado en el modal.
  assert.match(recibo, /nombreDestinatario/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const componente = leer(
  "src/components/ventas/revision-precarga-venta.tsx",
);
const ventaNueva = leer("src/app/ventas/nueva/page.tsx");
const libPrecarga = leer("src/lib/ventaPrecarga.ts");

/**
 * R2 — revisión previa de ?items=/ventas/nueva. La lógica de cantidades,
 * stock visible/reservas y totales vive en ventaPrecarga.test.ts; acá se
 * blinda el cableado de la pantalla y del estado revisionPendiente.
 */

test("existe la pantalla de revisión con los textos y acciones pedidos", () => {
  assert.equal(
    existsSync(
      new URL(
        "../src/components/ventas/revision-precarga-venta.tsx",
        import.meta.url,
      ),
    ),
    true,
  );
  assert.match(componente, /export function RevisionPrecargaVenta/);
  assert.match(componente, /Revisá los productos del pedido/);
  assert.match(componente, />\s*Ir a la venta\s*</);
  assert.match(componente, /Reservar por encargo/);
  assert.match(componente, /Descartar enlace/);
  assert.match(componente, /Stock visible:/);
  assert.match(componente, /Reservado:/);
  assert.match(componente, /cantidadPedida/);
  assert.match(componente, /cantidadCargableDeLinea/);
  assert.match(componente, /precioUnitario/);
  assert.match(componente, /subtotal/);
  assert.match(componente, /onReservar\(/);
  assert.match(componente, /onClick=\{onCargar\}/);
  assert.match(componente, /onClick=\{onDescartar\}/);
  // El botón de cargar depende de que haya algo para cargar.
  assert.match(componente, /disabled=\{!revision\.hayParaCargar\}/);
});

test("la página importa y usa el modelo puro de revisión", () => {
  assert.match(libPrecarga, /export function parsearItemsPrecarga/);
  assert.match(libPrecarga, /export function normalizarItemsPrecarga/);
  assert.match(libPrecarga, /export function armarRevisionPrecarga/);
  assert.match(libPrecarga, /export type EstadoLineaRevision/);
  assert.match(libPrecarga, /"no_encontrado"/);

  assert.match(ventaNueva, /parsearItemsPrecarga/);
  assert.match(ventaNueva, /armarRevisionPrecarga/);
  assert.match(ventaNueva, /RevisionPrecargaVenta/);
  assert.match(ventaNueva, /const revisionPrecarga = useMemo/);
  assert.match(ventaNueva, /reservas: reservasEncargo/);
  assert.match(ventaNueva, /stockVisiblePorProducto/);
});

test("el enlace ?items= entra a revisionPendiente antes de poblar el carrito", () => {
  assert.match(
    ventaNueva,
    /const \[revisionPendiente, setRevisionPendiente\] = useState\(false\)/,
  );
  // El estado de revisión nace al detectar items válidos y corta el efecto
  // viejo de precarga antes de armar `nuevos`/poblar `items`.
  const rama = ventaNueva.search(
    /if \(itemsUrlPrecarga\.length > 0\) \{\s*setRevisionPendiente\(true\);/,
  );
  const pedidosViejos = ventaNueva.indexOf("const pedidos =");
  assert.ok(rama >= 0, "falta la rama de revisión en el efecto de precarga");
  assert.ok(
    pedidosViejos > rama,
    "la rama de revisión debe cortar antes de la precarga vieja",
  );
});

test("Cargar venta recién ahí puebla items y avanza según el cliente", () => {
  const inicio = ventaNueva.indexOf("const cargarRevisionPrecarga = () => {");
  const fin = ventaNueva.indexOf("const descartarRevisionPrecarga = () => {");
  assert.ok(inicio >= 0 && fin > inicio);
  const cuerpo = ventaNueva.slice(inicio, fin);

  assert.match(cuerpo, /setItems\(/);
  assert.match(cuerpo, /setReservasEnVenta\(/);
  assert.match(cuerpo, /setRevisionPendiente\(false\)/);
  assert.match(cuerpo, /setPaso\(clienteId \? 2 : 1\)/);
  assert.match(cuerpo, /setPlanManual\(true\)/);
  // Se usan reservas vigentes si falta stock visible para cubrir el pedido.
  assert.match(cuerpo, /reservasVigentes/);
  assert.match(cuerpo, /planificarCargaRevisionPrecarga\(/);
  assert.match(cuerpo, /plan\.reservasEnVenta/);
});

test("la revisión se renderiza antes del formulario y ofrece reservar y descartar", () => {
  assert.match(ventaNueva, /if \(revisionPendiente\) \{/);
  assert.match(ventaNueva, /<RevisionPrecargaVenta/);
  assert.match(ventaNueva, /onCargar=\{cargarRevisionPrecarga\}/);
  assert.match(ventaNueva, /onDescartar=\{descartarRevisionPrecarga\}/);
  assert.match(ventaNueva, /setProductoParaReservar\(producto\)/);
  assert.match(ventaNueva, /const modalReservaEncargo = \(/);
  assert.match(ventaNueva, /\{modalReservaEncargo\}/);
});

test("R3: la revisión se recalcula en vivo con las reservas y no pierde el estado del enlace", () => {
  // La memo de revisión depende de las reservas (hook liveQuery del modal
  // incluido): al crear una reserva, stock visible y reservado se actualizan.
  assert.match(
    ventaNueva,
    /\[\s*itemsUrlPrecarga,\s*productos,\s*reservasEncargo,\s*precioOfertaDe,?\s*\]/,
  );
  assert.match(ventaNueva, /reservas: reservasEncargo/);
  assert.match(ventaNueva, /stockVisiblePorProducto/);

  // El modal de reserva también se monta en la revisión. Su cierre sólo
  // limpia `productoParaReservar`: no cambia `revisionPendiente` ni el enlace.
  const inicioModal = ventaNueva.indexOf("const modalReservaEncargo = (");
  const finModal = ventaNueva.indexOf(");", inicioModal);
  assert.ok(inicioModal >= 0 && finModal > inicioModal);
  const bloqueModal = ventaNueva.slice(inicioModal, finModal);
  assert.match(bloqueModal, /<ReservaEncargoModal/);
  assert.match(bloqueModal, /onClose=\{\(\) => setProductoParaReservar\(null\)\}/);
  assert.doesNotMatch(bloqueModal, /setRevisionPendiente/);

  const inicioRevision = ventaNueva.indexOf("if (revisionPendiente) {");
  const finRevision = ventaNueva.indexOf("\n  return (", inicioRevision);
  assert.ok(inicioRevision >= 0 && finRevision > inicioRevision);
  const bloqueRevision = ventaNueva.slice(inicioRevision, finRevision);
  assert.match(bloqueRevision, /\{modalReservaEncargo\}/);
  assert.match(bloqueRevision, /onReservar=\{/);
  assert.doesNotMatch(bloqueRevision, /setRevisionPendiente\(false\)/);
});

test("R3: Reservar → Cargar venta agrega las reservas y confirmar las convierte", () => {
  assert.match(libPrecarga, /export function cantidadCargableDeLinea/);
  assert.match(libPrecarga, /export function planificarCargaRevisionPrecarga/);
  assert.match(libPrecarga, /usadas\.add\(reserva\.id\)/);
  assert.match(libPrecarga, /estadoReserva\(reserva, ahora\) === "vigente"/);

  const inicioCarga = ventaNueva.indexOf("const cargarRevisionPrecarga = () => {");
  const finCarga = ventaNueva.indexOf("const descartarRevisionPrecarga = () => {");
  assert.ok(inicioCarga >= 0 && finCarga > inicioCarga);
  const cuerpoCarga = ventaNueva.slice(inicioCarga, finCarga);
  assert.match(cuerpoCarga, /planificarCargaRevisionPrecarga\(\{/);
  assert.match(cuerpoCarga, /reservas: reservasVigentes/);
  assert.match(cuerpoCarga, /plan\.reservasEnVenta/);
  assert.match(cuerpoCarga, /setReservasEnVenta\(/);
  assert.match(cuerpoCarga, /cantidad: item\.cantidad/);

  // Al confirmar la venta creada, los IDs de reservasEnVenta se convierten
  // con el id de la venta (mismo camino probado en ventaPrecarga.test.ts).
  const inicioConfirmar = ventaNueva.indexOf("const confirmarVenta = async () => {");
  const finConfirmar = ventaNueva.indexOf("const etiquetaCuotas =", inicioConfirmar);
  assert.ok(inicioConfirmar >= 0 && finConfirmar > inicioConfirmar);
  const cuerpoConfirmar = ventaNueva.slice(inicioConfirmar, finConfirmar);
  const crear = cuerpoConfirmar.indexOf("crearVentaACreditoLocal(");
  const convertir = cuerpoConfirmar.indexOf("convertirReserva(");
  assert.ok(crear >= 0 && convertir > crear);
  assert.match(cuerpoConfirmar, /for \(const id of reservasEnVenta\)/);
  assert.match(cuerpoConfirmar, /estadoReserva\(reserva\) === "vigente"/);
  assert.match(
    cuerpoConfirmar,
    /convertirReserva\(reserva\.id, ventaCreada\.venta\.id\)/,
  );
  assert.doesNotMatch(cuerpoConfirmar, /stock_actual\s*-/);
});

test("la revisión del pack lista todas las líneas con subtotal, total y estado de stock", () => {
  assert.match(componente, /\{lineas\.map\(\(linea\) => \{/);
  assert.match(componente, /formatMoney\(linea\.subtotal\)/);
  assert.match(componente, /ETIQUETA_ESTADO\[linea\.estado\]/);
  assert.match(componente, /Stock visible: <strong>\{linea\.stockVisible\}<\/strong>/);
  assert.match(componente, /Pedido: <strong>\{linea\.cantidadPedida\}<\/strong>/);
  assert.match(componente, /A cargar: <strong>\{cantidadCargable\}<\/strong>/);
  assert.match(componente, /Total estimado/);
  assert.match(componente, /unidadesPedidas/);

  // El tope del pack sigue siendo 20 productos distintos; el aviso se muestra.
  assert.match(componente, /El enlace traía más de \{MAX_ITEMS_PRECARGA\} productos/);
  assert.match(libPrecarga, /export const MAX_ITEMS_PRECARGA = 20;/);
});

test("página de catálogo parsea items=+vender=1 y pasa pedidoInicial a la vidriera", () => {
  const paginaCatalogo = leer("src/app/catalogo/[slug]/page.tsx");
  assert.match(paginaCatalogo, /parsearItemsPrecarga/);
  assert.match(paginaCatalogo, /consulta\.vender === "1"/);
  assert.match(paginaCatalogo, /pedidoInicial=\{pedidoInicial\}/);
  assert.match(
    paginaCatalogo,
    /pedidoInicial=\{pedidoInicial\}/,
  );
  // El enlace multi-ítem de WhatsApp llega al catálogo con vender=1 (no a /ventas/nueva).
  const ventaNueva = leer("src/app/ventas/nueva/page.tsx");
  assert.match(ventaNueva, /itemsUrl/);
  assert.match(ventaNueva, /productoIdUrl/);
});

test("vidriera cataloga acepta pedidoInicial y muestra encabezado de pedido", () => {
  const vidriera = leer("src/components/catalogo/vidriera-catalogo.tsx");
  assert.match(vidriera, /pedidoInicial\?: PedidoInicialCatalogo \| null;/);
  assert.match(vidriera, /Pedido de WhatsApp/);
  assert.match(vidriera, /Productos de tu pedido/);
  const banner = leer("src/components/catalogo/banner-intencion-venta.tsx");
  assert.match(banner, /Ir a la app de ventas/);
});

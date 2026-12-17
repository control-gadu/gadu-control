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
  assert.match(componente, />\s*Cargar venta\s*</);
  assert.match(componente, /Reservar por encargo/);
  assert.match(componente, /Descartar enlace/);
  assert.match(componente, /Stock visible:/);
  assert.match(componente, /Reservado:/);
  assert.match(componente, /cantidadPedida/);
  assert.match(componente, /cantidadAplicable/);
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
  assert.match(cuerpo, /faltan/);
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

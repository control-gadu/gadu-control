import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const catalogo = leer("src/lib/catalogo.ts");
const paginaCatalogo = leer("src/app/catalogo/[slug]/page.tsx");
const tarjeta = leer("src/components/catalogo/tarjeta-producto.tsx");
const vidriera = leer("src/components/catalogo/vidriera-catalogo.tsx");
const detalle = leer("src/components/catalogo/detalle-producto-publico.tsx");
const puente = leer(
  "src/components/catalogo/catalogo-con-reservas-locales.tsx",
);
const ventaNueva = leer("src/app/ventas/nueva/page.tsx");

/**
 * Tramo C — conexión de la reserva por encargo al catálogo y a Nueva venta.
 * La lógica de fechas/stock se prueba en `reservaEncargo.test.ts` y
 * `catalogo.test.ts`; acá se blinda el cableado de UI.
 */

test("catalogo.ts aplica reservas vigentes sin tocar stock_actual real", () => {
  assert.match(catalogo, /from "\.\/reservaEncargo\.ts"/);
  assert.match(catalogo, /stockVisible/);
  assert.match(catalogo, /estadoReserva/);
  assert.match(catalogo, /export function aplicarReservasCatalogo/);
  assert.match(catalogo, /reservado\?: number/);
  assert.match(catalogo, /export function productosVisibles\(/);
  assert.match(catalogo, /reservas: readonly ReservaEncargo\[\] = \[\]/);
});

test("el catálogo público usa el puente cliente de reservas locales", () => {
  assert.match(paginaCatalogo, /CatalogoConReservasLocales/);
  assert.match(puente, /useReservasEncargo/);
  assert.match(puente, /reservas=\{reservas\}/);
  assert.match(vidriera, /reservas\?: readonly ReservaEncargo\[\]/);
  assert.match(vidriera, /productosVisibles\(productos, reservas\)/);
});

test("las tarjetas muestran el indicador de reservado cuando corresponde", () => {
  assert.match(tarjeta, /producto\.reservado/);
  assert.match(tarjeta, /reservado > 0/);
  assert.match(tarjeta, /label: reservado > 1 \? `\$\{reservado\} reservados` : "Reservado"/);
});

test("la ficha pública también aplica las reservas locales", () => {
  assert.match(detalle, /useReservasEncargo/);
  assert.match(detalle, /aplicarReservasCatalogo/);
  assert.match(detalle, /producto\.reservado/);
});

test("Nueva venta verifica stock visible y ofrece reservar por encargo", () => {
  assert.match(ventaNueva, /useReservasEncargo/);
  assert.match(ventaNueva, /ReservaEncargoModal/);
  assert.match(ventaNueva, /stockVisiblePorProducto/);
  assert.match(ventaNueva, /aplicarReservasCatalogo/);
  assert.match(ventaNueva, /stockVisible\(producto, reservasEncargo\)/);
  assert.match(ventaNueva, /Reservas por encargo vigentes/);
  assert.match(ventaNueva, /setProductoParaReservar/);
  assert.match(ventaNueva, /Reservar por encargo \$\{producto\.nombre\}/);
});

test("Nueva venta convierte a venta las reservas usadas al confirmar", () => {
  assert.match(ventaNueva, /usarReservaEnVenta/);
  assert.match(ventaNueva, /convertirReserva\(reserva\.id, ventaCreada\.venta\.id\)/);
  assert.match(ventaNueva, /const ventaCreada = await crearVentaACreditoLocal/);
  assert.match(ventaNueva, /setReservasEnVenta\(\[\]\)/);
  assert.match(ventaNueva, /liberarReserva/);
  assert.match(ventaNueva, /estadoReserva\(reserva\) === "vigente"/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const ventaNueva = leer("src/app/ventas/nueva/page.tsx");

/**
 * Micro-tramo "Paso 2 móvil sin corte horizontal".
 *
 * No hay runner DOM: se blinda el contrato de clases de las filas que se
 * cortaban a 320/360 px. QA visual pendiente a 320/360/390 px con 3 ítems en
 * `?items=` y en desktop (sm+) sin cambios.
 *
 * Contexto: con link multi-ítem `ventaEnfocada` es false y el catálogo completo
 * se muestra en Paso 2; la fila tiene monograma + texto + badge "en carrito" +
 * botones Agregar/Reservar, y el grupo de acciones era `shrink-0` (no cedía).
 */

test("la fila de catálogo de Paso 2 puede envolver: flex-wrap en el contenedor", () => {
  assert.match(
    ventaNueva,
    /<div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-3 px-3 py-2\.5">/,
  );
});

test("el grupo de acciones de catálogo y reservas es fluido en móvil y conserva sm+", () => {
  // Mismo patrón aplicado en la fila de catálogo y en la de reservas vigentes.
  const grupos = ventaNueva.match(
    /className="flex w-full min-w-0 flex-wrap items-center justify-end gap-1\.5 sm:w-auto sm:shrink-0"/g,
  );
  assert.equal(grupos?.length, 2, "debe aplicarse en catálogo y en reservas");

  // Ya no quedan los grupos viejos que no cedían ancho.
  assert.doesNotMatch(
    ventaNueva,
    /className="flex shrink-0 flex-wrap items-center justify-end gap-1\.5"/,
  );
  assert.doesNotMatch(
    ventaNueva,
    /className="flex shrink-0 items-center gap-1\.5"/,
  );
});

test("el subtotal de un ítem en 'En esta venta' trunca en vez de desbordar", () => {
  assert.match(
    ventaNueva,
    /className="min-w-0 flex-1 truncate text-right font-semibold text-ink tabular sm:w-24 sm:flex-none"/,
  );
  assert.doesNotMatch(
    ventaNueva,
    /min-w-0 flex-1 whitespace-nowrap text-right font-semibold/,
  );
  // La grilla de la fila (nombre + papelera; controles debajo en móvil) no cambió.
  assert.match(
    ventaNueva,
    /className="grid min-w-0 grid-cols-\[minmax\(0,1fr\)_auto\] gap-x-2 gap-y-2 px-3 py-3 sm:grid-cols-\[minmax\(0,1fr\)_auto_auto\] sm:items-center sm:gap-x-3"/,
  );
});

test("Paso 2 conserva textos, acciones y el layout de escritorio (sm+)", () => {
  for (const texto of [
    "¿Qué se lleva?",
    "Agregar",
    "Reservar",
    "En esta venta",
    "Usar en la venta",
    "Liberar",
  ]) {
    assert.ok(ventaNueva.includes(texto), `falta el texto «${texto}»`);
  }
  // El badge "en carrito" sigue apareciendo cuando el producto está en la venta.
  assert.match(ventaNueva, /\{enCarrito > 0 \? \(/);
  // En sm+ los grupos vuelven a su lugar previo, sin ocupar una línea propia.
  assert.match(ventaNueva, /sm:w-auto sm:shrink-0/);
  assert.match(ventaNueva, /sm:w-24 sm:flex-none/);
});

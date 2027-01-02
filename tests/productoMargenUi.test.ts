import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Calculadora de margen % (sólo dueña). El comportamiento de la aritmética
 * vive en tests/margenProducto.test.ts; acá se cuida el cableado del modal y
 * que el costo/ganancia sigan restringidos a esAdmin.
 */

const modal = readFileSync(
  new URL("../src/components/productos/NuevoProductoModal.tsx", import.meta.url),
  "utf8",
);

function entre(inicio: string, fin: string): string {
  const desde = modal.indexOf(inicio);
  const hasta = modal.indexOf(fin, desde + inicio.length);
  assert.ok(desde >= 0, `no se encontró: ${inicio}`);
  assert.ok(hasta > desde, `no se encontró el cierre: ${fin}`);
  return modal.slice(desde, hasta);
}

function bloqueCosto(): string {
  const inicio = modal.indexOf("Bloque exclusivo de la dueña");
  const fin = modal.indexOf("Etiquetas comerciales", inicio);
  assert.ok(inicio >= 0, "no se encontró el bloque de la dueña");
  assert.ok(fin > inicio, "no se encontró el cierre del bloque de la dueña");
  return modal.slice(inicio, fin);
}

test("conserva IDs y suma los % dentro del bloque esAdmin", () => {
  for (const id of [
    "producto-costo",
    "producto-venta",
    "producto-cuotas-n",
    "producto-cuotas-monto",
    "producto-ganancia-contado",
    "producto-ganancia-cuotas",
  ]) {
    const usos = modal.match(new RegExp(`id="${id}"`, "g")) ?? [];
    assert.equal(usos.length, 1, `el id ${id} debe aparecer una sola vez`);
  }

  const bloque = bloqueCosto();
  assert.match(bloque, /id="producto-costo"/);
  assert.match(bloque, /id="producto-ganancia-contado"/);
  assert.match(bloque, /id="producto-ganancia-cuotas"/);
  assert.match(bloque, /Ganancia contado \(% sobre costo\)/);
  assert.match(bloque, /Ganancia cuotas \(% sobre costo\)/);

  // Los campos de costo/ganancia no pueden quedar fuera del bloque de la dueña.
  const antesDelBloque = modal.slice(0, modal.indexOf("Bloque exclusivo de la dueña"));
  assert.doesNotMatch(antesDelBloque, /id="producto-costo"/);
  assert.doesNotMatch(antesDelBloque, /id="producto-ganancia-contado"/);
  assert.doesNotMatch(antesDelBloque, /id="producto-ganancia-cuotas"/);

  // Fase 175: el bloque se muestra si se puede leer el costo (dueña o
  // gestor_catalogo habilitado), pero sólo la dueña puede editarlo.
  assert.match(bloque, /\{verPrecioCosto \? \(/);
  assert.match(bloque, /readOnly=\{!esAdmin\}/);
});

test("el modal usa los helpers puros y conserva el margen sobre venta", () => {
  assert.match(modal, /from "@\/lib\/margenProducto"/);
  assert.match(modal, /precioDesdeGanancia\(/);
  assert.match(modal, /cuotaDesdeGanancia\(/);
  assert.match(modal, /gananciaDesdePrecio\(/);
  assert.match(modal, /gananciaCuotasDesdePlan\(/);
  assert.match(modal, /Margen sobre venta:/);
  assert.doesNotMatch(modal, /Margen del/);
});

test("los % parten de los valores cargados sin reescribir precio ni cuota", () => {
  const initContado = entre(
    "const [pctContado, setPctContado] = useState(() => {",
    "const [pctCuotas, setPctCuotas] = useState(() => {",
  );
  assert.match(initContado, /gananciaDesdePrecio\(/);
  assert.doesNotMatch(initContado, /setPrecioVenta\(/);

  const initCuotas = entre(
    "const [pctCuotas, setPctCuotas] = useState(() => {",
    "const [guiaTalles",
  );
  assert.match(initCuotas, /gananciaCuotasDesdePlan\(/);
  assert.doesNotMatch(initCuotas, /setMontoCuota\(/);
});

test("editar precio, cuota, cantidad o costo recalcula los % mostrados", () => {
  const cambiarCosto = entre(
    "const cambiarCosto =",
    "const cambiarPrecioVenta =",
  );
  assert.match(cambiarCosto, /setCosto\(valor\)/);
  assert.match(cambiarCosto, /porcentajeContado\(/);
  assert.match(cambiarCosto, /porcentajeCuotas\(/);
  // Decisión confirmada: cambiar el costo no reescribe precio ni cuota.
  assert.doesNotMatch(cambiarCosto, /setPrecioVenta\(/);
  assert.doesNotMatch(cambiarCosto, /setMontoCuota\(/);

  const cambiarPrecio = entre(
    "const cambiarPrecioVenta =",
    "const cambiarCantidadCuotas =",
  );
  assert.match(cambiarPrecio, /setPrecioVenta\(valor\)/);
  assert.match(cambiarPrecio, /porcentajeContado\(costoNumero/);

  const cambiarCantidad = entre(
    "const cambiarCantidadCuotas =",
    "const cambiarMontoCuota =",
  );
  assert.match(cambiarCantidad, /setCantidadCuotas\(valor\)/);
  assert.match(cambiarCantidad, /porcentajeCuotas\(costoNumero/);
  assert.doesNotMatch(cambiarCantidad, /setMontoCuota\(/);

  const cambiarMonto = entre(
    "const cambiarMontoCuota =",
    "const cambiarGananciaContado =",
  );
  assert.match(cambiarMonto, /setMontoCuota\(valor\)/);
  assert.match(cambiarMonto, /porcentajeCuotas\(costoNumero/);
});

test("editar un % escribe el precio o la cuota correspondiente", () => {
  const gananciaContado = entre(
    "const cambiarGananciaContado =",
    "const cambiarGananciaCuotas =",
  );
  assert.match(gananciaContado, /precioDesdeGanancia\(costoNumero/);
  assert.match(gananciaContado, /setPrecioVenta\(String\(precio\)\)/);

  const gananciaCuotas = entre(
    "const cambiarGananciaCuotas =",
    "const skuDuplicado =",
  );
  assert.match(gananciaCuotas, /cuotaDesdeGanancia\(/);
  assert.match(gananciaCuotas, /setMontoCuota\(String\(cuota\)\)/);
});

test("el modo solo contado limpia el % en cuotas y el plan", () => {
  const soloContado = entre(
    'setModoCuotas("solo-contado")',
    'setModoCuotas("con-cuotas")',
  );
  assert.match(soloContado, /setCantidadCuotas\(""\)/);
  assert.match(soloContado, /setMontoCuota\(""\)/);
  assert.match(soloContado, /setPctCuotas\(""\)/);

  const conCuotas = entre(
    'setModoCuotas("con-cuotas");',
    "className={",
  );
  assert.match(conCuotas, /porcentajeCuotas\(/);
});

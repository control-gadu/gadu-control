import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ventaSinEfecto } from "../src/lib/domain.ts";

/**
 * Tramo D1: una venta devuelta o cancelada no se cobra ni se reprograma.
 *
 * Hay una guarda local (useData) y la UI esconde las acciones en la ficha +
 * el modal de cobro. Estos tests son estáticos porque useData importa Dexie
 * (IndexedDB) y no se puede cargar directo con node --test.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const useData = leer("src/hooks/useData.ts");
const clienteDetalle = leer("src/app/clientes/[id]/page.tsx");
const registrarPagoModal = leer("src/components/cobros/RegistrarPagoModal.tsx");

/** Recorta el cuerpo de una función exportada hasta el próximo `export`. */
function cuerpoDeFuncion(fuente: string, nombre: string): string {
  const inicio = fuente.indexOf(`export async function ${nombre}(`);
  assert.ok(inicio >= 0, `No encontré la función ${nombre}`);
  const resto = fuente.slice(inicio);
  const fin = resto.search(/\nexport /);
  return fin === -1 ? resto : resto.slice(0, fin);
}

test("ventaSinEfecto cubre devuelta y cancelada pero no a las ventas vigentes", () => {
  assert.equal(ventaSinEfecto({ estado: "devuelta" }), true);
  assert.equal(ventaSinEfecto({ estado: "cancelada" }), true);
  assert.equal(ventaSinEfecto({ estado: "activa" }), false);
  assert.equal(ventaSinEfecto({ estado: "completada" }), false);
  assert.equal(ventaSinEfecto(null), false);
  assert.equal(ventaSinEfecto(undefined), false);
});

test("useData importa ventaSinEfecto desde el dominio puro", () => {
  assert.match(
    useData,
    /import\s*\{[\s\S]*?\bventaSinEfecto\b[\s\S]*?\}\s*from\s*"@\/lib\/domain";/,
  );
});

test("registrarPagoCuotaLocal rechaza ventas devueltas o canceladas antes de tocar datos", () => {
  const cuerpo = cuerpoDeFuncion(useData, "registrarPagoCuotaLocal");

  assert.match(cuerpo, /if \(ventaSinEfecto\(venta\)\) \{/);
  assert.match(
    cuerpo,
    /venta\.estado === "devuelta"[\s\S]*?"Esta venta fue devuelta: no se pueden registrar cobros\."/,
  );
  assert.match(
    cuerpo,
    /"Esta venta está cancelada: no se pueden registrar cobros\."/,
  );

  // La guarda está antes de planificar el pago y de escribir en Dexie.
  const guarda = cuerpo.indexOf("ventaSinEfecto(venta)");
  const planifica = cuerpo.indexOf("planificarPago(");
  const escribePago = cuerpo.indexOf("await db.pagos.put(");
  assert.ok(guarda >= 0, "falta la guarda");
  assert.ok(planifica > guarda, "la guarda debe ir antes de planificarPago");
  assert.ok(escribePago > guarda, "la guarda debe ir antes de db.pagos.put");
});

test("reprogramarCuotaLocal rechaza ventas devueltas o canceladas antes de guardar o encolar", () => {
  const cuerpo = cuerpoDeFuncion(useData, "reprogramarCuotaLocal");

  assert.match(cuerpo, /if \(ventaSinEfecto\(venta\)\) \{/);
  assert.match(
    cuerpo,
    /venta\.estado === "devuelta"[\s\S]*?"Esta venta fue devuelta: no se puede reprogramar la cuota\."/,
  );
  assert.match(
    cuerpo,
    /"Esta venta está cancelada: no se puede reprogramar la cuota\."/,
  );

  const guarda = cuerpo.indexOf("ventaSinEfecto(venta)");
  const escribeCuota = cuerpo.indexOf("await db.cuotas.put(actualizada)");
  const encola = cuerpo.indexOf('encolarOperacion("cuotas"');
  assert.ok(guarda >= 0, "falta la guarda");
  assert.ok(escribeCuota > guarda, "la guarda debe ir antes de db.cuotas.put");
  assert.ok(encola > guarda, "la guarda debe ir antes de encolar la cuota");
});

test("la ficha del cliente muestra el estado de la venta y oculta Cobrar/Reprogramar", () => {
  assert.match(clienteDetalle, /const ventaAnulada = ventaSinEfecto\(venta\);/);
  assert.match(clienteDetalle, /"Venta devuelta"/);
  assert.match(clienteDetalle, /"Venta cancelada"/);
  assert.match(
    clienteDetalle,
    /"Cuota sin efecto: no se cobra ni se reprograma\."/,
  );

  // Las acciones de cobro viven recién en la rama !ventaAnulada && !pagada.
  assert.match(
    clienteDetalle,
    /\{ventaAnulada \? \([\s\S]*?No se cobra[\s\S]*?\) : !pagada \? \(/,
  );
  assert.match(
    clienteDetalle,
    /\) : !pagada \? \([\s\S]*?aria-label=\{`Cobrar la cuota/,
  );
  assert.match(clienteDetalle, /\) : !pagada \? \([\s\S]*?Reprogramar/);

  // El estado de la venta viaja al modal de cobro al abrirse.
  assert.match(clienteDetalle, /estadoVenta,/);
});

test("RegistrarPagoModal bloquea el cobro cuando la venta está devuelta o cancelada", () => {
  assert.match(
    registrarPagoModal,
    /estadoVenta\?: "activa" \| "completada" \| "cancelada" \| "devuelta";/,
  );
  assert.match(
    registrarPagoModal,
    /const ventaAnulada =\s*cuota\.estadoVenta === "devuelta" \|\| cuota\.estadoVenta === "cancelada";/,
  );
  assert.match(
    registrarPagoModal,
    /if \(isSubmitting \|\| errorMonto \|\| ventaAnulada\) return;/,
  );
  assert.match(
    registrarPagoModal,
    /const footer = recibo \|\| ventaAnulada \? undefined : \(/,
  );
  assert.match(
    registrarPagoModal,
    /\) : ventaAnulada \? \([\s\S]*?role="alert"[\s\S]*?no se puede registrar un cobro sobre/,
  );
  assert.match(registrarPagoModal, /"Venta devuelta"/);
  assert.match(registrarPagoModal, /"Venta cancelada"/);
});

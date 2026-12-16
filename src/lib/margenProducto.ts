/**
 * Calculadora de ganancia sobre costo para el editor de productos.
 *
 * Aritmética pura, sin dependencias de UI ni de red. Los porcentajes son
 * "markup sobre costo" (no margen sobre precio de venta):
 *
 *   precio = costo * (1 + pct / 100)
 *
 * El margen sobre venta que se muestra en el editor y en el listado es otra
 * métrica y se calcula aparte.
 */

const CENTAVOS = 100;

/** Redondea a 2 decimales (centavos). */
export function redondear2(valor: number): number {
  return Math.round((valor + Number.EPSILON) * CENTAVOS) / CENTAVOS;
}

function costoValido(costo: number): boolean {
  return Number.isFinite(costo) && costo > 0;
}

/** Normaliza la cantidad de cuotas a entero positivo; null si no sirve. */
function cuotasValidas(cantidad: number): number | null {
  if (!Number.isFinite(cantidad)) return null;
  const entero = Math.trunc(cantidad);
  return entero > 0 ? entero : null;
}

/**
 * Precio de contado que deja `pct` de ganancia sobre el costo.
 * Devuelve null si el costo no es positivo o algún valor no es finito.
 */
export function precioDesdeGanancia(
  costo: number,
  pct: number,
): number | null {
  if (!costoValido(costo) || !Number.isFinite(pct)) return null;
  return redondear2(costo * (1 + pct / 100));
}

/**
 * Monto de cada cuota: total con ganancia repartido en `cantidad` cuotas.
 * La cantidad se trunca a entero. Devuelve null si costo/cantidad no son
 * positivos o algún valor no es finito.
 */
export function cuotaDesdeGanancia(
  costo: number,
  pct: number,
  cantidad: number,
): number | null {
  const cuotas = cuotasValidas(cantidad);
  if (!costoValido(costo) || !Number.isFinite(pct) || cuotas === null) {
    return null;
  }
  return redondear2((costo * (1 + pct / 100)) / cuotas);
}

/**
 * Porcentaje de ganancia sobre el costo a partir del precio de contado.
 * Devuelve null si el costo no es positivo o el precio no es finito.
 */
export function gananciaDesdePrecio(
  costo: number,
  precio: number,
): number | null {
  if (!costoValido(costo) || !Number.isFinite(precio)) return null;
  return redondear2(((precio - costo) / costo) * 100);
}

/**
 * Porcentaje de ganancia sobre el costo a partir del plan N x monto.
 * Usa el total que se va a cobrar (cantidad * monto), no el costo por cuota.
 * Devuelve null si costo/cantidad/monto no son válidos o no son finitos.
 */
export function gananciaCuotasDesdePlan(
  costo: number,
  cantidad: number,
  montoCuota: number,
): number | null {
  const cuotas = cuotasValidas(cantidad);
  if (
    !costoValido(costo) ||
    !Number.isFinite(montoCuota) ||
    cuotas === null
  ) {
    return null;
  }
  return redondear2(((cuotas * montoCuota - costo) / costo) * 100);
}

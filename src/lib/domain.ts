import type {
  Cliente,
  Cuota,
  CuotaConRelaciones,
  Pago,
  Venta,
  VentaItem,
} from "../types/models";

/**
 * Dominio puro de CrediControl: saldos, estados de cuota, resumen de una venta
 * y el "Radar del día". Sin Dexie, sin React y sin `Date.now()` escondido: la
 * fecha de hoy se inyecta para poder testear cualquier escenario.
 *
 * Autocontenido a propósito (solo `import type`): los tests lo ejecutan con
 * Node directo, sin alias ni bundler.
 */

/** Diferencia mínima para considerar una cuota saldada (pesos con centavos). */
export const TOLERANCIA_MONTO = 0.01;

/**
 * ¿La venta ya no cuenta para cartera/radar? Cancelada o devuelta por completo.
 * Las devoluciones parciales siguen contando por el saldo pendiente.
 */
export function ventaSinEfecto(
  venta: Pick<Venta, "estado"> | null | undefined,
): boolean {
  return venta?.estado === "cancelada" || venta?.estado === "devuelta";
}

export type EstadoEfectivoCuota =
  | "pagada"
  | "parcial"
  | "vencida"
  | "hoy"
  | "pendiente"
  | "futura";

export type EstadoResumenVenta = "pagada" | "parcial" | "pendiente";

export interface ResultadoAplicarPago {
  ok: boolean;
  nuevoMontoPagado: number;
  estado: "pagada" | "pendiente";
  saldoRestante: number;
  error?: string;
}

export interface ResumenVenta {
  total: number;
  pagado: number;
  saldo: number;
  pagadas: number;
  totalCuotas: number;
  /** Progreso de cobro, 0..1. */
  pct: number;
  estado: EstadoResumenVenta;
}

/**
 * Cuota del Radar con sus relaciones ya resueltas: la pantalla Hoy no necesita
 * volver a consultar la base para dibujar el renglón.
 */
export interface CuotaRadar
  extends Omit<CuotaConRelaciones, "clienteTelefono"> {
  clienteId: string;
  clienteNombre: string;
  /** La ficha usa `null` cuando el cliente no cargó teléfono. */
  clienteTelefono: string | null;
  productoNombre: string;
  totalCuotas: number;
  /**
   * D2: saldo neto de la cuota tras devoluciones parciales. Si la venta no
   * tiene devolución coincide con `saldoCuota(cuota)`.
   */
  saldoNeto: number;
}

export interface RadarDelDia {
  /** Saldo que vence hoy (sin contar lo ya cobrado). */
  aCobrarHoy: number;
  /** Cobros registrados hoy. */
  cobradoHoy: number;
  /** Cobros de la semana en curso (desde el lunes). */
  cobradoSemana: number;
  /** Saldo total pendiente de cobro (cartera). */
  carteraTotal: number;
  /** Saldo vencido al día de hoy. */
  vencidoTotal: number;
  /** Cantidad de cuotas vencidas (las filas de la pestaña Vencidas). */
  vencidasCount: number;
  /** Clientes distintos con al menos una cuota vencida. */
  clientesConAtraso: number;
  /** Progreso del día, 0..1. */
  progresoHoy: number;
  hoy: CuotaRadar[];
  vencidas: CuotaRadar[];
  proximas: CuotaRadar[];
}

export interface EntradaRadar {
  cuotas: Cuota[];
  ventas: Venta[];
  clientes: Cliente[];
  pagos: Pago[];
  /** Opcional: sirve para mostrar el producto del renglón. */
  items?: VentaItem[];
  /** Fecha de hoy en formato `YYYY-MM-DD` (hora local). */
  hoy: string;
}

/** Redondeo monetario a dos decimales, evitando errores de punto flotante. */
export function redondear2(valor: number): number {
  if (!Number.isFinite(valor)) return 0;
  return Math.round(valor * 100) / 100;
}

/** Lo que falta cobrar de una cuota (nunca negativo). */
export function saldoCuota(
  cuota: Pick<Cuota, "monto" | "monto_pagado">,
): number {
  const saldo = redondear2((cuota.monto ?? 0) - (cuota.monto_pagado ?? 0));
  return saldo > 0 ? saldo : 0;
}

/** Venta mínima para calcular el saldo neto por devoluciones. */
export type VentaConDevolucion = Pick<Venta, "estado" | "devuelto_total">;

/** Cuota mínima para repartir una devolución entre sus cuotas. */
export type CuotaConSaldoNeto = Pick<
  Cuota,
  "id" | "numero_cuota" | "monto" | "monto_pagado"
>;

function devueltoDeVenta(
  venta: VentaConDevolucion | null | undefined,
): number {
  const devuelto = Number(venta?.devuelto_total ?? 0);
  return Number.isFinite(devuelto) && devuelto > 0 ? devuelto : 0;
}

/**
 * D2: saldo neto de una venta después de una devolución parcial.
 *
 * `devuelto_total` no modifica las cuotas: si la devolución es parcial la
 * venta sigue activa con sus cuotas originales. Por eso el saldo cobrable es
 * el saldo de las cuotas menos lo ya devuelto, nunca por debajo de cero.
 * Una venta cancelada o devuelta por completo no tiene saldo pendiente.
 */
export function saldoNetoVenta(
  venta: VentaConDevolucion | null | undefined,
  cuotas: ReadonlyArray<Pick<Cuota, "monto" | "monto_pagado">>,
): number {
  if (ventaSinEfecto(venta)) return 0;
  let saldoBruto = 0;
  for (const cuota of cuotas) saldoBruto += saldoCuota(cuota);
  return redondear2(
    Math.max(0, redondear2(saldoBruto) - devueltoDeVenta(venta)),
  );
}

/**
 * D2: saldo neto de cada cuota después de una devolución parcial.
 *
 * La devolución se descuenta de las cuotas impagas de la más antigua a la más
 * nueva (`numero_cuota` ascendente), sin tocar los montos originales. Las
 * cuotas ya cubiertas por la devolución quedan en 0. No muta el arreglo.
 */
export function saldosNetosPorCuota(
  venta: VentaConDevolucion | null | undefined,
  cuotas: ReadonlyArray<CuotaConSaldoNeto>,
): Map<string, number> {
  const saldos = new Map<string, number>();
  if (ventaSinEfecto(venta)) {
    for (const cuota of cuotas) saldos.set(cuota.id, 0);
    return saldos;
  }

  const ordenadas = [...cuotas].sort((a, b) => a.numero_cuota - b.numero_cuota);
  let pendiente = devueltoDeVenta(venta);
  for (const cuota of ordenadas) {
    const saldo = saldoCuota(cuota);
    const aplicado = Math.min(pendiente, saldo);
    saldos.set(cuota.id, redondear2(saldo - aplicado));
    pendiente = redondear2(pendiente - aplicado);
  }
  return saldos;
}

/**
 * D2: índice `cuotaId → saldo neto` para un lote de ventas y sus cuotas.
 * Las cuotas sin venta asociada conservan su saldo original.
 */
export function saldosNetosDeCuotas(
  ventas: ReadonlyArray<Pick<Venta, "id" | "estado" | "devuelto_total">>,
  cuotas: ReadonlyArray<
    Pick<
      Cuota,
      "id" | "venta_id" | "numero_cuota" | "monto" | "monto_pagado"
    >
  >,
): Map<string, number> {
  const ventaPorId = new Map(ventas.map((venta) => [venta.id, venta]));
  const cuotasPorVenta = new Map<string, CuotaConSaldoNeto[]>();
  for (const cuota of cuotas) {
    const lista = cuotasPorVenta.get(cuota.venta_id) ?? [];
    lista.push(cuota);
    cuotasPorVenta.set(cuota.venta_id, lista);
  }

  const saldos = new Map<string, number>();
  for (const [ventaId, lista] of cuotasPorVenta) {
    const venta = ventaPorId.get(ventaId);
    if (!venta) {
      for (const cuota of lista) saldos.set(cuota.id, saldoCuota(cuota));
      continue;
    }
    for (const [id, saldo] of saldosNetosPorCuota(venta, lista)) {
      saldos.set(id, saldo);
    }
  }
  return saldos;
}

/**
 * Estado "real" de una cuota, combinando lo guardado con la fecha de hoy.
 *
 * La alarma de vencimiento manda: una cuota a medio pagar y vencida se muestra
 * "vencida" (no "parcial"), para que la mora no quede escondida. "parcial"
 * queda para pagos adelantados de cuotas que todavía no vencieron. "pendiente"
 * es solo el fallback de una fecha de vencimiento inválida.
 */
export function estadoEfectivoCuota(
  cuota: Cuota,
  hoyISO: string,
): EstadoEfectivoCuota {
  const saldo = saldoCuota(cuota);
  if (cuota.estado === "pagada" || saldo <= TOLERANCIA_MONTO) return "pagada";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(cuota.fecha_vencimiento)) return "pendiente";

  if (cuota.fecha_vencimiento < hoyISO) return "vencida";
  if (cuota.fecha_vencimiento === hoyISO) return "hoy";
  if ((cuota.monto_pagado ?? 0) > TOLERANCIA_MONTO) return "parcial";
  return "futura";
}

/**
 * Aplica un pago sobre una cuota sin permitir sobrepago.
 *
 * Devuelve el nuevo acumulado y si la cuota queda saldada. No escribe nada:
 * la persistencia (y la fila de `pagos`) es responsabilidad de los hooks.
 */
export function aplicarPago(
  cuota: Pick<Cuota, "monto" | "monto_pagado" | "estado">,
  monto: number,
): ResultadoAplicarPago {
  const pagadoActual = redondear2(cuota.monto_pagado ?? 0);
  const saldo = saldoCuota(cuota);

  if (cuota.estado === "pagada" || saldo <= TOLERANCIA_MONTO) {
    return {
      ok: false,
      nuevoMontoPagado: pagadoActual,
      estado: "pagada",
      saldoRestante: 0,
      error: "Esta cuota ya está paga.",
    };
  }

  if (!Number.isFinite(monto) || monto <= 0) {
    return {
      ok: false,
      nuevoMontoPagado: pagadoActual,
      estado: "pendiente",
      saldoRestante: saldo,
      error: "El monto tiene que ser mayor a cero.",
    };
  }

  if (monto > saldo + TOLERANCIA_MONTO) {
    return {
      ok: false,
      nuevoMontoPagado: pagadoActual,
      estado: "pendiente",
      saldoRestante: saldo,
      error: `El monto supera el saldo pendiente (${saldo}).`,
    };
  }

  // Si el monto viene con centavos de más por redondeo, se recorta al saldo.
  const aplicado = Math.min(redondear2(monto), saldo);
  const nuevoMontoPagado = redondear2(
    Math.min(cuota.monto, pagadoActual + aplicado),
  );
  const saldoRestante = redondear2(Math.max(0, cuota.monto - nuevoMontoPagado));
  const estado: "pagada" | "pendiente" =
    saldoRestante <= TOLERANCIA_MONTO ? "pagada" : "pendiente";

  return { ok: true, nuevoMontoPagado, estado, saldoRestante };
}

/** Cuota mínima que necesita la planificación de un pago. */
export interface CuotaParaPago {
  id: string;
  numero_cuota: number;
  monto: number;
  monto_pagado: number;
  estado: Cuota["estado"];
}

export interface AplicacionPago {
  cuotaId: string;
  numeroCuota: number;
  /** Monto imputado a esa cuota (nunca más que su saldo). */
  aplicado: number;
  nuevoMontoPagado: number;
  estado: "pagada" | "pendiente";
  saldoRestante: number;
}

export interface PlanPago {
  ok: boolean;
  aplicaciones: AplicacionPago[];
  /** Suma de lo imputado a cuotas. */
  aplicadoTotal: number;
  /** Sobrante que no tenía dónde imputarse. */
  restante: number;
  error?: string;
}

/**
 * Reparte un pago entre las cuotas impagas de una venta, en orden.
 *
 * Regla de oro: a cada cuota se le imputa como máximo su saldo, así que la suma
 * de los registros de `pagos` nunca supera lo que la clienta debe. El sobrante
 * vuelve en `restante` para que la UI avise (no se inventa saldo a favor).
 */
export function planificarPago(
  cuotas: ReadonlyArray<CuotaParaPago>,
  monto: number,
  devuelto_total?: number,
): PlanPago {
  if (!Number.isFinite(monto) || monto <= 0) {
    return {
      ok: false,
      aplicaciones: [],
      aplicadoTotal: 0,
      restante: 0,
      error: "El monto tiene que ser mayor a cero.",
    };
  }

  // Compute how much of devuelto_total is allocated to each cuota (oldest to newest)
  const cuotasOrdenadas = [...cuotas].sort((a, b) => a.numero_cuota - b.numero_cuota);
  let pendiente = devuelto_total ?? 0;
  // allocatedCumulative[i] = total devuelto allocated to cuotas[0..i]
  const allocatedCumulative: number[] = [];
  for (let i = 0; i < cuotasOrdenadas.length; i++) {
    const c = cuotasOrdenadas[i];
    const saldoC = saldoCuota(c);
    const aplicado = Math.min(pendiente, saldoC);
    const cumulativeSoFar = redondear2((allocatedCumulative[i - 1] ?? 0) + aplicado);
    allocatedCumulative.push(cumulativeSoFar);
    pendiente = redondear2(pendiente - aplicado);
  }

  const conSaldo = [...cuotas]
    .filter((cuota) => {
      // Find this cuota's position in the ordered array
      const idx = cuotasOrdenadas.findIndex((c) => c.id === cuota.id);
      if (idx === -1) return saldoCuota(cuota) > TOLERANCIA_MONTO;

// Calculate how much of devuelto_total was allocated to older cuotas
      const allocatedBefore = idx > 0 ? allocatedCumulative[idx - 1] : 0;
      // Net available saldo = raw saldo - allocated from devolved amount
      const netSaldo = redondear2(saldoCuota(cuota) - allocatedBefore);
      return netSaldo > TOLERANCIA_MONTO;
    })
    .sort((a, b) => a.numero_cuota - b.numero_cuota);

  if (conSaldo.length === 0) {
    return {
      ok: false,
      aplicaciones: [],
      aplicadoTotal: 0,
      restante: 0,
      error: "La venta no tiene saldo pendiente.",
    };
  }

  const aplicaciones: AplicacionPago[] = [];
  let restante = redondear2(monto);

  for (const cuota of conSaldo) {
    if (restante <= TOLERANCIA_MONTO) break;

    const saldo = saldoCuota(cuota);
    const aAplicar = redondear2(Math.min(restante, saldo));
    if (aAplicar <= TOLERANCIA_MONTO) continue;

    const resultado = aplicarPago(cuota, aAplicar);
    if (!resultado.ok) continue;

    const pagadoPrevio = redondear2(cuota.monto_pagado ?? 0);
    const aplicado = redondear2(resultado.nuevoMontoPagado - pagadoPrevio);

    aplicaciones.push({
      cuotaId: cuota.id,
      numeroCuota: cuota.numero_cuota,
      aplicado,
      nuevoMontoPagado: resultado.nuevoMontoPagado,
      estado: resultado.estado,
      saldoRestante: resultado.saldoRestante,
    });

    restante = redondear2(restante - aplicado);
  }

  const aplicadoTotal = redondear2(
    aplicaciones.reduce((suma, aplicacion) => suma + aplicacion.aplicado, 0),
  );

  return {
    ok: aplicaciones.length > 0,
    aplicaciones,
    aplicadoTotal,
    restante: restante > TOLERANCIA_MONTO ? restante : 0,
    ...(aplicaciones.length > 0
      ? {}
      : { error: "No se pudo imputar el pago a ninguna cuota." }),
  };
}

/**
 * ¿El pago cuenta para saldos y caja?
 *
 * Los pagos anulados se conservan en la base (borrado lógico) pero no suman en
 * ningún cálculo. Esta es la única fuente de verdad de esa regla.
 */
export function esPagoVigente(pago: { anulado_en?: string | null }): boolean {
  return !pago.anulado_en;
}

/** Suma solo los pagos vigentes (ignora anulados). */
export function sumaPagosVigentes(
  pagos: ReadonlyArray<{ monto: number; anulado_en?: string | null }>,
): number {
  return redondear2(
    pagos.reduce(
      (suma, pago) => (esPagoVigente(pago) ? suma + Number(pago.monto || 0) : suma),
      0,
    ),
  );
}

/** Resumen de cobro de una venta a partir de sus cuotas. */
export function resumenVenta(
  cuotas: Pick<Cuota, "monto" | "monto_pagado" | "estado">[],
): ResumenVenta {
  let total = 0;
  let pagado = 0;
  let pagadas = 0;

  for (const cuota of cuotas) {
    const saldo = saldoCuota(cuota);
    total += cuota.monto ?? 0;
    pagado += Math.min(cuota.monto ?? 0, cuota.monto_pagado ?? 0);
    if (cuota.estado === "pagada" || saldo <= TOLERANCIA_MONTO) pagadas += 1;
  }

  total = redondear2(total);
  pagado = redondear2(Math.min(total, pagado));
  const saldo = redondear2(Math.max(0, total - pagado));
  const pct = total > 0 ? Math.min(1, pagado / total) : 0;

  let estado: EstadoResumenVenta = "pendiente";
  if (total > 0 && saldo <= TOLERANCIA_MONTO) estado = "pagada";
  else if (pagado > TOLERANCIA_MONTO) estado = "parcial";

  return { total, pagado, saldo, pagadas, totalCuotas: cuotas.length, pct, estado };
}

/** Fecha local `YYYY-MM-DD` a partir de un timestamp (o de una fecha suelta). */
function fechaLocalDeRegistro(valor: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "";
  return toISODateLocal(fecha);
}

function toISODateLocal(fecha: Date): string {
  const anio = fecha.getFullYear();
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

function parseISODateLocal(iso: string): Date {
  const [anio, mes, dia] = iso.split("-").map(Number);
  return new Date(anio, mes - 1, dia);
}

/** Lunes de la semana de `hoyISO`, en formato `YYYY-MM-DD`. */
function lunesDeLaSemana(hoyISO: string): string {
  const fecha = parseISODateLocal(hoyISO);
  const desplazamiento = (fecha.getDay() + 6) % 7;
  fecha.setDate(fecha.getDate() - desplazamiento);
  return toISODateLocal(fecha);
}

interface DatosRadar {
  cuota: Cuota;
  saldo: number;
  venta?: Venta;
  cliente?: Cliente;
  productoNombre: string;
}

function primerProducto(
  ventaId: string,
  venta: Venta | undefined,
  itemsPorVenta: Map<string, VentaItem[]>,
): string {
  const item = itemsPorVenta.get(ventaId)?.[0];
  if (item?.nombre_producto) return item.nombre_producto;
  if (venta?.notas) return venta.notas;
  return "Venta a crédito";
}

function aCuotaRadar(
  cuota: Cuota,
  venta: Venta | undefined,
  cliente: Cliente | undefined,
  productoNombre: string,
  saldoNeto: number,
): CuotaRadar {
  return {
    ...cuota,
    clienteId: venta?.cliente_id ?? "",
    clienteNombre: cliente?.nombre ?? "Cliente no especificado",
    clienteTelefono: cliente?.telefono ?? null,
    productoNombre,
    totalCuotas: venta?.cantidad_cuotas ?? 0,
    numero_cuota: cuota.numero_cuota,
    fecha_vencimiento: cuota.fecha_vencimiento,
    saldoNeto,
  };
}

/**
 * Arma el Radar del Día: qué cobrar hoy, qué está vencido, qué viene y cómo va
 * la caja de la semana. Las listas solo incluyen cuotas con saldo pendiente.
 */
export function calcularRadar(entrada: EntradaRadar): RadarDelDia {
  const { cuotas, ventas, clientes, pagos, items = [], hoy } = entrada;

  const ventaPorId = new Map(ventas.map((venta) => [venta.id, venta]));
  const clientePorId = new Map(clientes.map((cliente) => [cliente.id, cliente]));
  // D2: la devolución parcial reduce el saldo cobrable sin tocar las cuotas.
  const saldosNetos = saldosNetosDeCuotas(ventas, cuotas);
  const itemsPorVenta = new Map<string, VentaItem[]>();
  for (const item of items) {
    const lista = itemsPorVenta.get(item.venta_id) ?? [];
    lista.push(item);
    itemsPorVenta.set(item.venta_id, lista);
  }

  const hoyLista: DatosRadar[] = [];
  const vencidasLista: DatosRadar[] = [];
  const proximasLista: DatosRadar[] = [];

  let carteraTotal = 0;
  let vencidoTotal = 0;
  let aCobrarHoy = 0;

  for (const cuota of cuotas) {
    const venta = ventaPorId.get(cuota.venta_id);
    if (ventaSinEfecto(venta)) continue;

    const saldo = saldosNetos.get(cuota.id) ?? saldoCuota(cuota);
    if (saldo <= TOLERANCIA_MONTO) continue;

    carteraTotal += saldo;

    const cliente = venta ? clientePorId.get(venta.cliente_id) : undefined;
    const datos: DatosRadar = {
      cuota,
      saldo,
      venta,
      cliente,
      productoNombre: primerProducto(cuota.venta_id, venta, itemsPorVenta),
    };

    if (cuota.fecha_vencimiento < hoy) {
      vencidasLista.push(datos);
      vencidoTotal += saldo;
    } else if (cuota.fecha_vencimiento === hoy) {
      hoyLista.push(datos);
      aCobrarHoy += saldo;
    } else {
      proximasLista.push(datos);
    }
  }

  const ordenar = (a: DatosRadar, b: DatosRadar): number => {
    if (a.cuota.fecha_vencimiento !== b.cuota.fecha_vencimiento) {
      return a.cuota.fecha_vencimiento < b.cuota.fecha_vencimiento ? -1 : 1;
    }
    return (a.cliente?.nombre ?? "").localeCompare(
      b.cliente?.nombre ?? "",
      "es",
    );
  };

  hoyLista.sort(ordenar);
  vencidasLista.sort(ordenar);
  proximasLista.sort(ordenar);

  const aRadar = (datos: DatosRadar): CuotaRadar =>
    aCuotaRadar(
      datos.cuota,
      datos.venta,
      datos.cliente,
      datos.productoNombre,
      datos.saldo,
    );

  let cobradoHoy = 0;
  let cobradoSemana = 0;
  const lunes = lunesDeLaSemana(hoy);

  for (const pago of pagos) {
    // Un pago anulado no cuenta como cobrado.
    if (!esPagoVigente(pago)) continue;
    const fecha = fechaLocalDeRegistro(pago.fecha_pago);
    if (!fecha) continue;
    if (fecha === hoy) cobradoHoy += pago.monto;
    if (fecha >= lunes && fecha <= hoy) cobradoSemana += pago.monto;
  }

  // Clientes distintos con deuda vencida.
  const clientesAtrasados = new Set<string>();
  for (const datos of vencidasLista) {
    const clienteId = datos.venta?.cliente_id;
    if (clienteId) clientesAtrasados.add(clienteId);
  }

  const baseProgreso = aCobrarHoy + cobradoHoy;
  const progresoHoy =
    baseProgreso > 0 ? Math.min(1, cobradoHoy / baseProgreso) : 0;

  return {
    aCobrarHoy: redondear2(aCobrarHoy),
    cobradoHoy: redondear2(cobradoHoy),
    cobradoSemana: redondear2(cobradoSemana),
    carteraTotal: redondear2(carteraTotal),
    vencidoTotal: redondear2(vencidoTotal),
    vencidasCount: vencidasLista.length,
    clientesConAtraso: clientesAtrasados.size,
    progresoHoy,
    hoy: hoyLista.map(aRadar),
    vencidas: vencidasLista.map(aRadar),
    proximas: proximasLista.map(aRadar),
  };
}

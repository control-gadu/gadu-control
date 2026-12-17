// Imports relativos con extensión `.ts`: este módulo se testea con node --test
// (no resuelve el alias `@/`).
import type { Gasto, GastoInput, MedioGasto } from "../types/models.ts";

/**
 * Helpers puros de egresos / pagos a proveedores (Fase 47).
 *
 * Validan el formulario y calculan totales por día, medio y categoría. La UI,
 * la caja y el balance consumen estas mismas funciones para no duplicar reglas.
 */

/** Medios disponibles (mismos que los cobros + “otro”). */
export const MEDIOS_GASTO: ReadonlyArray<{ valor: MedioGasto; label: string }> = [
  { valor: "efectivo", label: "Efectivo" },
  { valor: "transferencia", label: "Transferencia" },
  { valor: "otro", label: "Otro" },
];

/** Categorías sugeridas (el formulario permite escribir otra). */
export const CATEGORIAS_GASTO: readonly string[] = [
  "insumos",
  "compras",
  "servicios",
  "alquiler",
  "sueldos",
  "envíos",
  "impuestos",
  "otros",
  "reintegros",
];

/** Tope de `numeric(12,2)` en Supabase. */
const MAX_MONTO = 9_999_999_999.99;

/** Fecha ISO simple (YYYY-MM-DD), sin hora. */
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** ¿La fecha existe de verdad? (rechaza 2026-02-31). */
export function esFechaISOReal(valor: string | null | undefined): boolean {
  const fecha = String(valor ?? "").trim();
  if (!FECHA_ISO.test(fecha)) return false;
  const [anio, mes, dia] = fecha.split("-").map(Number);
  const comprobacion = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    comprobacion.getUTCFullYear() === anio &&
    comprobacion.getUTCMonth() === mes - 1 &&
    comprobacion.getUTCDate() === dia
  );
}

function redondear2(valor: number): number {
  return Math.round(valor * 100) / 100;
}

/** ¿Es un medio válido? */
export function esMedioGasto(valor: unknown): valor is MedioGasto {
  return MEDIOS_GASTO.some((medio) => medio.valor === valor);
}

export type ValidacionGasto =
  | { ok: true; gasto: GastoInput }
  | { ok: false; error: string };

/**
 * Valida y normaliza el formulario de un gasto.
 *
 * - `proveedor`: 1..80 caracteres (sin espacios sobrantes).
 * - `categoria`: 1..40 (por defecto “insumos”).
 * - `monto`: número finito, > 0 y ≤ tope de la columna.
 * - `fecha`: `YYYY-MM-DD` y no puede ser futura (se compara como texto ISO).
 * - `notas`: hasta 500 caracteres.
 */
export function validarGasto(
  entrada: GastoInput,
  opciones: { hoy: string },
): ValidacionGasto {
  const proveedor = (entrada.proveedor ?? "").trim();
  if (proveedor.length === 0) {
    return { ok: false, error: "Poné el nombre del proveedor." };
  }
  if (proveedor.length > 80) {
    return { ok: false, error: "El proveedor no puede superar los 80 caracteres." };
  }

  const categoria = (entrada.categoria ?? "").trim() || "insumos";
  if (categoria.length > 40) {
    return { ok: false, error: "La categoría no puede superar los 40 caracteres." };
  }

  const monto = Number(entrada.monto);
  if (!Number.isFinite(monto) || monto <= 0) {
    return { ok: false, error: "El monto tiene que ser mayor a cero." };
  }
  if (monto > MAX_MONTO) {
    return { ok: false, error: "El monto es demasiado alto." };
  }

  if (!esMedioGasto(entrada.medio)) {
    return { ok: false, error: "Elegí un medio de pago válido." };
  }

  const fecha = String(entrada.fecha ?? "").trim();
  if (!esFechaISOReal(fecha)) {
    return { ok: false, error: "La fecha del gasto no es válida." };
  }
  if (fecha > opciones.hoy) {
    return { ok: false, error: "La fecha no puede ser futura." };
  }

  const notas = (entrada.notas ?? "").trim();
  if (notas.length > 500) {
    return { ok: false, error: "Las notas no pueden superar los 500 caracteres." };
  }

  return {
    ok: true,
    gasto: {
      proveedor,
      categoria,
      monto: redondear2(monto),
      medio: entrada.medio,
      fecha,
      notas: notas || null,
    },
  };
}

/** Totales de una lista de gastos (los inactivos no cuentan). */
export interface TotalesGastos {
  total: number;
  efectivo: number;
  transferencia: number;
  otro: number;
  cantidad: number;
}

/** Suma por medio, ignorando los desactivados. */
export function totalesGastos(gastos: readonly Gasto[]): TotalesGastos {
  const totales: TotalesGastos = {
    total: 0,
    efectivo: 0,
    transferencia: 0,
    otro: 0,
    cantidad: 0,
  };

  for (const gasto of gastos) {
    if (gasto.activo === false) continue;
    const monto = Number(gasto.monto);
    if (!Number.isFinite(monto) || monto <= 0) continue;
    totales.total += monto;
    totales.cantidad += 1;
    if (gasto.medio === "efectivo") totales.efectivo += monto;
    else if (gasto.medio === "transferencia") totales.transferencia += monto;
    else totales.otro += monto;
  }

  return {
    total: redondear2(totales.total),
    efectivo: redondear2(totales.efectivo),
    transferencia: redondear2(totales.transferencia),
    otro: redondear2(totales.otro),
    cantidad: totales.cantidad,
  };
}

/** Egresos de un día puntual (para el cierre de caja). */
export function gastosDelDia(
  gastos: readonly Gasto[],
  fecha: string,
): TotalesGastos {
  return totalesGastos(
    gastos.filter((gasto) => gasto.fecha === fecha && gasto.activo !== false),
  );
}

/** Egresos de un mes (`YYYY-MM`). */
export function gastosDelMes(
  gastos: readonly Gasto[],
  mes: string,
): Gasto[] {
  return gastos.filter(
    (gasto) =>
      gasto.activo !== false && String(gasto.fecha ?? "").slice(0, 7) === mes,
  );
}

/** Desglose por categoría, de mayor a menor. */
export function totalesPorCategoria(
  gastos: readonly Gasto[],
): Array<{ categoria: string; total: number; cantidad: number }> {
  const mapa = new Map<string, { total: number; cantidad: number }>();

  for (const gasto of gastos) {
    if (gasto.activo === false) continue;
    const monto = Number(gasto.monto);
    if (!Number.isFinite(monto) || monto <= 0) continue;
    const categoria = (gasto.categoria ?? "").trim() || "otros";
    const actual = mapa.get(categoria) ?? { total: 0, cantidad: 0 };
    actual.total += monto;
    actual.cantidad += 1;
    mapa.set(categoria, actual);
  }

  return [...mapa.entries()]
    .map(([categoria, datos]) => ({
      categoria,
      total: redondear2(datos.total),
      cantidad: datos.cantidad,
    }))
    .sort((a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria));
}

/**
 * Utilidad del mes: cobros menos egresos.
 *
 * Puede ser negativa (mes con más pagos que cobros); se redondea a centavos.
 */
export function utilidadDelMes(cobrado: number, egresos: number): number {
  const cobros = Number.isFinite(cobrado) ? cobrado : 0;
  const gastos = Number.isFinite(egresos) ? egresos : 0;
  return redondear2(cobros - gastos);
}

/* -------------------------------------------------------------------------- */
/* Proveedores: orden contable (Fase 48)                                      */
/* -------------------------------------------------------------------------- */

/** Texto normalizado para comparar: sin acentos, minúsculas y espacios colapsados. */
function claveTexto(valor: string | null | undefined): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Normaliza el nombre visible del proveedor: recorta y colapsa espacios,
 * **conservando mayúsculas y acentos** (no reescribimos lo que escribió la dueña).
 */
export function normalizarProveedor(valor: string | null | undefined): string {
  return String(valor ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Clave de agrupación del proveedor: “Textiles Sur”, “textiles  sur” y
 * “Textiles Sür” caen en la misma clave. Se usa para agrupar y comparar, nunca
 * para guardar.
 */
export function claveProveedor(valor: string | null | undefined): string {
  return claveTexto(valor);
}

interface FichaProveedor {
  /** Variante visible: la usada más recientemente. */
  nombre: string;
  fecha: string;
  cantidad: number;
  total: number;
}

/**
 * Agrupa por proveedor (clave normalizada) acumulando cantidad, total y la
 * última fecha. El nombre visible es el de la variante más reciente.
 */
function agruparProveedores(gastos: readonly Gasto[]): Map<string, FichaProveedor> {
  const mapa = new Map<string, FichaProveedor>();

  for (const gasto of gastos) {
    if (gasto.activo === false) continue;
    const nombre = normalizarProveedor(gasto.proveedor);
    if (!nombre) continue;

    const clave = claveProveedor(nombre);
    const fecha = String(gasto.fecha ?? "");
    const actual = mapa.get(clave);

    if (!actual) {
      mapa.set(clave, {
        nombre,
        fecha,
        cantidad: 1,
        total: montoValido(gasto.monto),
      });
      continue;
    }

    actual.cantidad += 1;
    actual.total += montoValido(gasto.monto);
    // La variante más reciente es la que se muestra.
    if (fecha >= actual.fecha) {
      actual.nombre = nombre;
      actual.fecha = fecha;
    }
  }

  return mapa;
}

/** Monto válido (positivo y finito), o 0. */
function montoValido(valor: unknown): number {
  const monto = Number(valor);
  return Number.isFinite(monto) && monto > 0 ? monto : 0;
}

/**
 * Proveedores ya usados, sin duplicados por mayúsculas/espacios/acentos.
 *
 * Orden: los más usados primero; a igual cantidad, el usado más recientemente.
 * Pensado para el autocompletado del formulario.
 */
export function proveedoresSugeridos(
  gastos: readonly Gasto[],
  limite = 20,
): string[] {
  const tope = Number.isFinite(limite) && limite > 0 ? Math.trunc(limite) : 20;

  return [...agruparProveedores(gastos).values()]
    .sort(
      (a, b) =>
        b.cantidad - a.cantidad ||
        (b.fecha > a.fecha ? 1 : b.fecha < a.fecha ? -1 : 0) ||
        a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }),
    )
    .slice(0, tope)
    .map((ficha) => ficha.nombre);
}

/**
 * Si lo tipeado es una variante de un proveedor ya usado, devuelve el nombre
 * canónico para ofrecerlo. `null` si es nuevo o si coincide exactamente.
 *
 * No corrige nada por sí sola: la UI decide si aplicar el nombre sugerido.
 */
export function sugerenciaProveedor(
  entrada: string,
  gastos: readonly Gasto[],
): string | null {
  const escrito = normalizarProveedor(entrada);
  if (!escrito) return null;

  const ficha = agruparProveedores(gastos).get(claveProveedor(escrito));
  if (!ficha) return null;
  if (ficha.nombre === escrito) return null;
  return ficha.nombre;
}

export interface TotalProveedor {
  proveedor: string;
  total: number;
  cantidad: number;
  /** Porcentaje del total del período (redondeado). */
  porcentaje: number;
}

/**
 * Totales por proveedor, de mayor a menor.
 *
 * El porcentaje se calcula sobre el total de los gastos recibidos y se
 * redondea; la suma puede dar 99/101 por redondeo (se muestra como referencia).
 */
export function totalesPorProveedor(gastos: readonly Gasto[]): TotalProveedor[] {
  const mapa = agruparProveedores(gastos);
  const general = [...mapa.values()].reduce((total, ficha) => total + ficha.total, 0);

  return [...mapa.values()]
    .map((ficha) => ({
      proveedor: ficha.nombre,
      total: redondear2(ficha.total),
      cantidad: ficha.cantidad,
      porcentaje:
        general > 0 ? Math.round((ficha.total / general) * 100) : 0,
    }))
    .sort(
      (a, b) =>
        b.total - a.total ||
        a.proveedor.localeCompare(b.proveedor, "es", { sensitivity: "base" }),
    );
}

export interface FiltrosGastos {
  /** Texto libre: se compara contra el proveedor (sin acentos ni mayúsculas). */
  texto?: string;
  medio?: MedioGasto | "todos";
  categoria?: string | "todas";
}

/** Filtra la lista (no el resumen). Los desactivados nunca se muestran. */
export function filtrarGastos(
  gastos: readonly Gasto[],
  filtros: FiltrosGastos = {},
): Gasto[] {
  const buscar = claveTexto(filtros.texto);
  const medio = filtros.medio ?? "todos";
  const categoria = filtros.categoria ?? "todas";
  const categoriaClave = claveTexto(categoria);
  const filtraCategoria = categoriaClave !== "todas" && categoriaClave !== "";

  return gastos.filter((gasto) => {
    if (gasto.activo === false) return false;
    if (buscar && !claveProveedor(gasto.proveedor).includes(buscar)) return false;
    if (medio !== "todos" && gasto.medio !== medio) return false;
    if (filtraCategoria && claveTexto(gasto.categoria) !== categoriaClave) {
      return false;
    }
    return true;
  });
}

export type CriterioOrdenGastos = "fecha" | "monto" | "proveedor";

/** Ordena una copia de la lista; no muta la entrada. */
export function ordenarGastos(
  gastos: readonly Gasto[],
  criterio: CriterioOrdenGastos = "fecha",
): Gasto[] {
  const copia = [...gastos];

  if (criterio === "monto") {
    return copia.sort(
      (a, b) => montoValido(b.monto) - montoValido(a.monto),
    );
  }

  if (criterio === "proveedor") {
    return copia.sort(
      (a, b) =>
        normalizarProveedor(a.proveedor).localeCompare(
          normalizarProveedor(b.proveedor),
          "es",
          { sensitivity: "base" },
        ) || String(b.fecha).localeCompare(String(a.fecha)),
    );
  }

  // Fecha (más reciente primero); mismo día, lo último cargado arriba.
  return copia.sort(
    (a, b) =>
      String(b.fecha).localeCompare(String(a.fecha)) ||
      String(b.created_at).localeCompare(String(a.created_at)),
  );
}

/* -------------------------------------------------------------------------- */
/* D3: reintegro de una devolución (egreso compensatorio)                     */
/* -------------------------------------------------------------------------- */

/** Categoría fija de los egresos que devuelven dinero de una venta. */
export const CATEGORIA_REINTEGRO_DEVOLUCION = "reintegros";

/** Prefijo legible del "proveedor" (beneficiario) de un reintegro. */
export const PROVEEDOR_REINTEGRO_DEVOLUCION = "Reintegro de devolución";

export interface DatosReintegroDevolucion {
  /** Venta sobre la que se registró la devolución. */
  ventaId: string;
  /** Clave de idempotencia de esa devolución (devolucion_items.clave). */
  claveDevolucion?: string | null;
  /** Nombre de la clienta que recibe el reintegro. */
  clienteNombre?: string | null;
  motivo?: string | null;
  monto: number;
  /** Sólo efectivo o transferencia: son los que descuentan en la caja. */
  medio: MedioGasto;
  /** YYYY-MM-DD; si falta se usa `opciones.hoy`. */
  fecha?: string | null;
}

/** Notas que vinculan el gasto con la venta y la devolución. */
function notasReintegroDevolucion(
  ventaId: string,
  clave: string | null,
  motivo: string | null,
): string {
  const partes = [
    "Reintegro de devolución",
    `venta_id: ${ventaId}`,
    clave ? `clave_devolucion: ${clave}` : null,
    motivo ? `motivo: ${motivo}` : null,
  ].filter((parte): parte is string => Boolean(parte));
  return partes.join(" · ").slice(0, 500);
}

/**
 * D3: arma y valida el egreso compensatorio de una devolución.
 *
 * Reutiliza la tabla `gastos` (sin migraciones): categoría fija `reintegros`,
 * "proveedor" con el nombre de la clienta, y `notas` con `venta_id` + la clave
 * de la devolución para que quede trazable. Al ser un gasto activo del día,
 * `gastosDelDia` (caja) y `useAdminMetrics` (utilidad del mes) lo descuentan
 * solos. No toca `cash_closures` ni ningún cierre histórico.
 */
export function construirGastoReintegroDevolucion(
  datos: DatosReintegroDevolucion,
  opciones: { hoy: string },
): ValidacionGasto {
  const ventaId = String(datos.ventaId ?? "").trim();
  if (!ventaId) {
    return {
      ok: false,
      error:
        "Falta la venta de la devolución: el reintegro no se puede vincular.",
    };
  }
  if (datos.medio !== "efectivo" && datos.medio !== "transferencia") {
    return {
      ok: false,
      error: "El reintegro se registra en efectivo o por transferencia.",
    };
  }

  const cliente = normalizarProveedor(datos.clienteNombre ?? "");
  const proveedor = (
    cliente
      ? `${PROVEEDOR_REINTEGRO_DEVOLUCION} · ${cliente}`
      : PROVEEDOR_REINTEGRO_DEVOLUCION
  ).slice(0, 80);
  const clave = String(datos.claveDevolucion ?? "").trim();
  const motivo = normalizarProveedor(datos.motivo ?? "");

  return validarGasto(
    {
      proveedor,
      categoria: CATEGORIA_REINTEGRO_DEVOLUCION,
      monto: datos.monto,
      medio: datos.medio,
      fecha: datos.fecha ?? opciones.hoy,
      notas: notasReintegroDevolucion(ventaId, clave || null, motivo || null),
    },
    opciones,
  );
}

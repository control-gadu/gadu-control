import { db } from "@/db/dexie";
import {
  getAccesoActual,
  puedeVerPrecioCosto,
} from "@/lib/accesoActual";
import {
  TOLERANCIA_MONTO,
  estadoEfectivoCuota,
  saldoCuota,
  saldoNetoVenta,
  saldosNetosPorCuota,
  ventaSinEfecto,
} from "@/lib/domain";
import { entradasDevolucion } from "@/lib/devoluciones";
import { todayISO, toISODate } from "@/lib/format";
import type { Cuota } from "@/types/models";

/**
 * Reportes descargables de CrediControl.
 *
 * Formato: CSV con BOM UTF-8 (Excel abre acentos correctamente) y comillas
 * escapadas. Las columnas de dinero salen como enteros —los importes de la app
 * no tienen centavos— para que Excel las trate como números y se puedan sumar.
 */

const BOM = "\uFEFF";

/** Escapa una celda de texto y la entrecomilla siempre (comas y saltos seguros). */
function texto(valor: string | null | undefined): string {
  if (!valor) return '""';
  return `"${String(valor).replace(/"/g, '""')}"`;
}

/** Celda numérica de dinero/stock: entero sin separadores, listo para sumar. */
function numero(valor: number | null | undefined): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return "0";
  return String(Math.round(valor));
}

/** Normaliza un timestamp ISO a fecha de calendario local (YYYY-MM-DD). */
function fechaLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  return toISODate(fecha);
}

/** Descarga un archivo de texto en el navegador (offline, sin servidor). */
function descargarArchivo(contenido: string, nombreArchivo: string, tipo: string) {
  const blob = new Blob([contenido], { type: tipo });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombreArchivo;
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
  URL.revokeObjectURL(url);
}

function unirCSV(cabeceras: string[], filas: string[][]): string {
  const lineas = [cabeceras.map(texto).join(",")];
  for (const fila of filas) {
    lineas.push(fila.join(","));
  }
  return BOM + lineas.join("\r\n") + "\r\n";
}

/** Descarga un CSV con nombre que incluye la fecha local del día. */
export function descargarReporteCSV(
  prefijo: string,
  cabeceras: string[],
  filas: string[][],
): string {
  const nombre = `${prefijo}_${todayISO()}.csv`;
  descargarArchivo(unirCSV(cabeceras, filas), nombre, "text/csv;charset=utf-8;");
  return nombre;
}

/* --------------------------------------------------------------------------
 * 1. Clientes y sus saldos
 * ------------------------------------------------------------------------ */

export async function exportarClientesExcel(): Promise<string> {
  const [clientes, ventas, todasCuotas] = await Promise.all([
    db.clientes.filter((c) => c.activo !== false).toArray(),
    db.ventas.toArray(),
    db.cuotas.toArray(),
  ]);

  const hoy = todayISO();
  const ventasPorCliente = new Map<string, string[]>();
  for (const venta of ventas) {
    const ids = ventasPorCliente.get(venta.cliente_id) ?? [];
    ids.push(venta.id);
    ventasPorCliente.set(venta.cliente_id, ids);
  }
  const ventaPorId = new Map(ventas.map((venta) => [venta.id, venta]));

  const cuotasPorVenta = new Map<string, Cuota[]>();
  for (const cuota of todasCuotas) {
    const lista = cuotasPorVenta.get(cuota.venta_id) ?? [];
    lista.push(cuota);
    cuotasPorVenta.set(cuota.venta_id, lista);
  }

  const filas: string[][] = clientes
    .map((cliente) => {
      const idsVenta = ventasPorCliente.get(cliente.id) ?? [];
      let saldo = 0;
      let ventasActivas = 0;
      let cuotasVencidas = 0;
      let proximaCuota = "";

      for (const ventaId of idsVenta) {
        const cuotas = cuotasPorVenta.get(ventaId) ?? [];
        const venta = ventaPorId.get(ventaId);
        // D2: las ventas canceladas/devueltas no deben deuda y las parciales
        // se muestran por su saldo neto (saldo de cuotas − devuelto_total).
        if (ventaSinEfecto(venta)) continue;
        const saldoNeto = saldoNetoVenta(venta, cuotas);
        if (saldoNeto > TOLERANCIA_MONTO) ventasActivas++;
        saldo += saldoNeto;

        const saldosNetos = saldosNetosPorCuota(venta, cuotas);
        for (const cuota of cuotas) {
          const estado = estadoEfectivoCuota(cuota, hoy);
          const saldoNetoCuota = saldosNetos.get(cuota.id) ?? saldoCuota(cuota);
          if (estado === "vencida" && saldoNetoCuota > TOLERANCIA_MONTO) {
            cuotasVencidas++;
          }
          if (estado !== "pagada" && saldoNetoCuota > TOLERANCIA_MONTO) {
            if (!proximaCuota || cuota.fecha_vencimiento < proximaCuota) {
              proximaCuota = cuota.fecha_vencimiento;
            }
          }
        }
      }

      const situacion =
        saldo <= 0 ? "Sin deuda" : cuotasVencidas > 0 ? "En mora" : "Al día";

      return [
        texto(cliente.nombre),
        texto(cliente.telefono ?? ""),
        texto(cliente.direccion ?? ""),
        texto(cliente.notas ?? ""),
        numero(ventasActivas),
        numero(saldo),
        numero(cuotasVencidas),
        texto(proximaCuota),
        texto(situacion),
      ];
    })
    .sort((a, b) => Number(b[5]) - Number(a[5]));

  return descargarReporteCSV(
    "reporte_clientes",
    [
      "Cliente",
      "Telefono",
      "Direccion",
      "Notas",
      "Ventas_Activas",
      "Saldo_Deudor",
      "Cuotas_Vencidas",
      "Proxima_Cuota",
      "Situacion",
    ],
    filas,
  );
}

/* --------------------------------------------------------------------------
 * 2. Cobros realizados
 * ------------------------------------------------------------------------ */

export async function exportarCobrosExcel(): Promise<string> {
  const [pagos, cuotas, ventas, clientes] = await Promise.all([
    db.pagos.toArray(),
    db.cuotas.toArray(),
    db.ventas.toArray(),
    db.clientes.toArray(),
  ]);

  const cuotaPorId = new Map(cuotas.map((c) => [c.id, c]));
  const ventaPorId = new Map(ventas.map((v) => [v.id, v]));
  const clientePorId = new Map(clientes.map((c) => [c.id, c]));

  const filas = pagos
    .sort((a, b) => (a.fecha_pago < b.fecha_pago ? 1 : -1))
    .map((pago) => {
      const cuota = cuotaPorId.get(pago.cuota_id);
      const venta = ventaPorId.get(pago.venta_id);
      const cliente = venta ? clientePorId.get(venta.cliente_id) : undefined;
      const totalCuotas = venta?.cantidad_cuotas ?? 0;
      const detalleCuota = cuota
        ? `Cuota ${cuota.numero_cuota} de ${totalCuotas || "?"}`
        : "Cobro general";

      return [
        texto(fechaLocal(pago.fecha_pago)),
        texto(cliente?.nombre ?? "Cliente no especificado"),
        texto(venta?.notas ?? ""),
        texto(detalleCuota),
        numero(pago.monto),
        texto(pago.metodo_pago),
        texto(pago.comprobante_numero ?? pago.id.slice(0, 8)),
        // Los anulados se conservan en el archivo, marcados, para poder auditar.
        texto(pago.anulado_en ? "ANULADO" : "Vigente"),
      ];
    });

  return descargarReporteCSV(
    "reporte_cobros",
    [
      "Fecha",
      "Cliente",
      "Producto",
      "Cuota",
      "Monto_Cobrado",
      "Metodo_Pago",
      "Comprobante",
      "Estado",
    ],
    filas,
  );
}

/* --------------------------------------------------------------------------
 * 3. Inventario y margen
 * ------------------------------------------------------------------------ */

export async function exportarInventarioExcel(): Promise<string> {
  const acceso = getAccesoActual();
  // Defensa extra: el costo del CSV sólo se exporta si el permiso de lectura
  // está vigente. El botón de exportación ya es de la dueña; así una llamada
  // accidental desde otra sesión tampoco puede volcar un costo cacheado viejo.
  const verPrecioCosto = puedeVerPrecioCosto(
    acceso?.rol,
    acceso?.verPrecioCosto,
  );
  const [productos, items, ventas] = await Promise.all([
    db.productos.filter((p) => p.activo !== false).toArray(),
    db.venta_items.toArray(),
    db.ventas.toArray(),
  ]);

  // D2: las unidades ya devueltas no se cuentan como vendidas.
  const devueltasPorItem = new Map<string, number>();
  for (const venta of ventas) {
    for (const entrada of entradasDevolucion(venta)) {
      devueltasPorItem.set(
        entrada.venta_item_id,
        (devueltasPorItem.get(entrada.venta_item_id) ?? 0) + entrada.cantidad,
      );
    }
  }

  const vendidasPorProducto = new Map<string, number>();
  for (const item of items) {
    if (!item.producto_id) continue;
    const devueltas = devueltasPorItem.get(item.id) ?? 0;
    const netas = Math.max(0, item.cantidad - devueltas);
    const acumulado = vendidasPorProducto.get(item.producto_id) ?? 0;
    vendidasPorProducto.set(item.producto_id, acumulado + netas);
  }

  const filas = productos
    .map((producto) => {
      const costo = verPrecioCosto ? producto.precio_costo : 0;
      const gananciaUnitaria = producto.precio_venta - costo;
      const margenPct =
        producto.precio_venta > 0
          ? Math.round((gananciaUnitaria / producto.precio_venta) * 100)
          : 0;
      const estadoStock =
        producto.stock_actual <= 0
          ? "Agotado"
          : producto.stock_actual <= 2
            ? "Stock bajo"
            : "En stock";

      return [
        texto(producto.nombre),
        texto(producto.categoria),
        numero(costo),
        numero(producto.precio_venta),
        numero(gananciaUnitaria),
        `${margenPct}`,
        numero(producto.stock_actual),
        numero(vendidasPorProducto.get(producto.id) ?? 0),
        numero(costo * producto.stock_actual),
        numero(producto.precio_venta * producto.stock_actual),
        texto(estadoStock),
      ];
    })
    .sort((a, b) => Number(b[6]) - Number(a[6]));

  return descargarReporteCSV(
    "reporte_inventario",
    [
      "Producto",
      "Categoria",
      "Precio_Costo",
      "Precio_Venta",
      "Ganancia_Unitaria",
      "Margen_Pct",
      "Stock_Actual",
      "Unidades_Vendidas",
      "Valor_Costo_Stock",
      "Valor_Venta_Stock",
      "Estado_Stock",
    ],
    filas,
  );
}

/* --------------------------------------------------------------------------
 * 4. Respaldo completo JSON (descargar / restaurar)
 * ------------------------------------------------------------------------ */

export const FORMATO_RESPALDO = "credicontrol-respaldo";
export const VERSION_RESPALDO = 1;

export interface RespaldoLocal {
  formato: typeof FORMATO_RESPALDO;
  version: number;
  generadoEn: string;
  tablas: Record<string, unknown[]>;
}

/** Tablas que no son datos de la usuario y no se respaldan. */
const TABLAS_EXCLUIDAS = new Set(["sync_queue"]);

/** Arma el respaldo leyendo todas las tablas locales de IndexedDB. */
export async function crearRespaldoLocal(): Promise<RespaldoLocal> {
  const tablas: Record<string, unknown[]> = {};

  for (const tabla of db.tables) {
    if (TABLAS_EXCLUIDAS.has(tabla.name)) continue;
    tablas[tabla.name] = await tabla.toArray();
  }

  return {
    formato: FORMATO_RESPALDO,
    version: VERSION_RESPALDO,
    generadoEn: new Date().toISOString(),
    tablas,
  };
}

/** Descarga el respaldo completo como archivo JSON. Devuelve el nombre usado. */
export async function exportarRespaldoJSON(): Promise<string> {
  const respaldo = await crearRespaldoLocal();
  const nombre = `respaldo_gadu_control_${todayISO()}.json`;
  descargarArchivo(
    JSON.stringify(respaldo, null, 2),
    nombre,
    "application/json;charset=utf-8;",
  );
  return nombre;
}

/** Lee y valida un archivo de respaldo elegido por la usuario. */
export async function leerRespaldoJSON(archivo: File): Promise<RespaldoLocal> {
  let contenido: unknown;
  try {
    contenido = JSON.parse(await archivo.text());
  } catch {
    throw new Error("El archivo no es un JSON válido.");
  }

  const respaldo = contenido as Partial<RespaldoLocal> | null;
  if (!respaldo || respaldo.formato !== FORMATO_RESPALDO) {
    throw new Error("El archivo no es un respaldo de GADU Control.");
  }
  if (typeof respaldo.version !== "number" || respaldo.version > VERSION_RESPALDO) {
    throw new Error("El respaldo es de una versión más nueva de la app.");
  }
  if (!respaldo.tablas || typeof respaldo.tablas !== "object") {
    throw new Error("El respaldo no tiene datos para restaurar.");
  }

  return respaldo as RespaldoLocal;
}

export interface ResultadoRestauracion {
  tablas: number;
  registros: number;
}

/**
 * Restaura un respaldo en el dispositivo.
 *
 * `reemplazar: true` vacía cada tabla incluida antes de escribir (restauración
 * exacta); `false` combina por id, dejando intacto lo que no venga en el archivo.
 */
export async function restaurarRespaldoJSON(
  respaldo: RespaldoLocal,
  { reemplazar = true }: { reemplazar?: boolean } = {},
): Promise<ResultadoRestauracion> {
  const tablasLocales = new Map(db.tables.map((tabla) => [tabla.name, tabla]));
  const entradas = Object.entries(respaldo.tablas).filter(
    ([nombre, filas]) =>
      !TABLAS_EXCLUIDAS.has(nombre) &&
      Array.isArray(filas) &&
      tablasLocales.has(nombre),
  );

  if (entradas.length === 0) {
    throw new Error("El respaldo no tiene tablas reconocibles.");
  }

  let tablas = 0;
  let registros = 0;

  await db.transaction(
    "rw",
    entradas.map(([nombre]) => db.table(nombre)),
    async () => {
      for (const [nombre, filas] of entradas) {
        const tabla = db.table(nombre);
        if (reemplazar) await tabla.clear();
        if (filas.length > 0) {
          await tabla.bulkPut(filas as unknown[]);
          registros += filas.length;
        }
        tablas++;
      }
    },
  );

  return { tablas, registros };
}

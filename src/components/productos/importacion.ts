// Imports relativos con extensión `.ts`: este módulo se testea con node --test
// (no resuelve el alias `@/`).
import { normalizarCodigo } from "../../lib/producto.ts";

/**
 * Planificador de la importación de catálogo (Fase 43).
 *
 * Separa **decidir** de **escribir**: acá se valida cada fila del archivo y se
 * calcula qué productos se crean, cuáles se actualizan y cuáles se desactivan.
 * La UI muestra ese plan antes de tocar Supabase, así el usuario nunca descubre
 * a mitad de camino que faltaba un dato o que iba a duplicar el catálogo.
 *
 * Sin React, sin Supabase y sin Dexie: todo se testea con `node --test`.
 */

/** Modos de importación visibles en el modal. */
export type ModoImportacion = "agregar" | "actualizar" | "reemplazar";

/** Fila del archivo ya validada, lista para transformarse en payload. */
export interface FilaImportada {
  /** Número de fila del archivo (1-based, contando el encabezado). */
  fila: number;
  nombre: string;
  codigo: string | null;
  categoria: string;
  descripcion: string | null;
  imagen_url: string | null;
  precio_venta: number;
  precio_cuotas: number | null;
  cantidad_cuotas: number | null;
  /** Sólo relevante para la dueña; `null` = no tocar el costo. */
  precio_costo: number | null;
  stock_actual: number;
}

/** Producto que ya existe en el negocio (Dexie/Supabase). */
export interface ProductoExistente {
  id: string;
  nombre: string;
  codigo?: string | null;
  activo?: boolean;
  categoria?: string | null;
  descripcion?: string | null;
  imagen_url?: string | null;
  precio_venta?: number;
  precio_cuotas?: number | null;
  cantidad_cuotas?: number | null;
  precio_costo?: number;
  stock_actual?: number;
}

/** Error de una fila o conflicto de clave, con el número de fila del archivo. */
export interface ErrorFila {
  fila: number;
  motivo: string;
}

export interface ResultadoValidacionFilas {
  validas: FilaImportada[];
  errores: ErrorFila[];
}

export interface OpcionesValidacion {
  esAdmin: boolean;
}

export interface OpcionesPlan {
  filas: readonly FilaImportada[];
  existentes: readonly ProductoExistente[];
  modo: ModoImportacion;
  /** En "actualizar", conserva el stock actual salvo que se pida pisarlo. */
  conservarStock: boolean;
  esAdmin: boolean;
}

export interface NuevoProducto {
  fila: number;
  payload: Record<string, unknown>;
}

export interface ActualizacionProducto {
  id: string;
  fila: number;
  nombre: string;
  /** Nombres legibles de los campos que cambian (para el preview). */
  cambios: string[];
  payload: Record<string, unknown>;
}

export interface DesactivacionProducto {
  id: string;
  nombre: string;
}

export interface PlanImportacion {
  modo: ModoImportacion;
  nuevos: NuevoProducto[];
  actualizaciones: ActualizacionProducto[];
  /** Productos que quedan fuera del catálogo (sólo en modo reemplazar). */
  desactivar: DesactivacionProducto[];
  conflictos: ErrorFila[];
  /** Actualizaciones sin ninguna diferencia: no se escriben. */
  sinCambios: number;
  resumen: {
    nuevos: number;
    actualizados: number;
    desactivados: number;
    sinCambios: number;
    conflictos: number;
  };
}

/** Tolerancia de comparación de montos (centavos). */
const TOLERANCIA_MONTO = 0.01;

/** Máximo de cuotas por plan (coherente con el editor y con ventas). */
export const MAX_CUOTAS_PLAN = 48;

/** Tope de `numeric(12,2)` para el total financiado. */
const MAX_TOTAL_CUOTAS = 9_999_999_999;

/**
 * Valor por cuota para el CSV exportado, con precisión suficiente para que
 * `Cantidad_Cuotas × Valor_Cuota` vuelva a dar el total con centavos.
 *
 * No se redondea a peso entero: 6 decimales dejan un error agregado máximo
 * de 48 × 0,0000005 = 0,000024, muy por debajo de la tolerancia de $0,01.
 */
export function valorCuotaExportable(
  precioCuotas: number | null | undefined,
  cantidadCuotas: number | null | undefined,
): number | "" {
  if (
    precioCuotas == null ||
    cantidadCuotas == null ||
    !Number.isFinite(precioCuotas) ||
    !Number.isFinite(cantidadCuotas) ||
    cantidadCuotas <= 0
  ) {
    return "";
  }
  const valor = precioCuotas / cantidadCuotas;
  return Number.isFinite(valor)
    ? Math.round(valor * 1_000_000) / 1_000_000
    : "";
}

/** Monto corto para el mensaje de error (sin separadores de miles). */
function montoLegible(valor: number): string {
  return String(Math.round(valor * 100) / 100);
}

/**
 * Compara `Precio_Cuotas` con `Cantidad_Cuotas × Valor_Cuota` en centavos
 * enteros (evita los falsos negativos por coma flotante en el borde de $0,01).
 *
 * Acepta además el formato de los archivos exportados antes del arreglo:
 * `Valor_Cuota` era un entero igual a `Math.round(total / cantidad)`.
 */
function coincideTotalCuotas(
  total: number,
  cantidad: number,
  valorCuota: number,
  totalCalculado: number,
): boolean {
  const totalCentavos = Math.round(total * 100);
  const calculadoCentavos = Math.round(totalCalculado * 100);
  if (Math.abs(totalCentavos - calculadoCentavos) <= 1) return true;

  return (
    Number.isInteger(valorCuota) &&
    valorCuota === Math.round(total / cantidad)
  );
}

/** Clave de nombre: sin acentos, minúsculas y espacios colapsados. */
export function normalizarNombreClave(valor: string | null | undefined): string {
  return (valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Clave de match: SKU normalizado si existe; si no, nombre normalizado. */
export function claveFila(
  fila: Pick<FilaImportada, "codigo" | "nombre">,
): string {
  const codigo = normalizarCodigo(fila.codigo);
  if (codigo) return `sku:${codigo}`;
  return `nombre:${normalizarNombreClave(fila.nombre)}`;
}

/** Igual que `claveFila`, pero desde un producto existente. */
export function claveExistente(
  producto: Pick<ProductoExistente, "codigo" | "nombre">,
): string {
  return claveFila({
    codigo: normalizarCodigo(producto.codigo),
    nombre: producto.nombre,
  });
}

/** Número saneado: acepta coma o punto; `NaN` si no es numérico. */
function numero(valor: unknown): number {
  const limpio = String(valor ?? "").trim().replace(",", ".");
  if (!limpio) return NaN;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : NaN;
}

/** Texto recortado o `null` si queda vacío. */
function textoONull(valor: unknown): string | null {
  const texto = String(valor ?? "").trim();
  return texto ? texto : null;
}

/**
 * Valida y normaliza una fila cruda del archivo (Excel/CSV).
 *
 * Devuelve `{ ok: true, fila }` o `{ ok: false, motivo }`. El `motivo` usa el
 * número de fila visible para el usuario (encabezado = fila 1).
 */
export function validarFilaCsv(
  cruda: Record<string, unknown>,
  fila: number,
  opciones: OpcionesValidacion,
): { ok: true; fila: FilaImportada } | { ok: false; motivo: string } {
  const nombre = String(cruda.Nombre ?? "").trim();
  if (!nombre) return { ok: false, motivo: `Fila ${fila}: falta el Nombre.` };

  const precioVenta = numero(cruda.Precio_Venta);
  if (!Number.isFinite(precioVenta) || precioVenta < 0) {
    return {
      ok: false,
      motivo: `Fila ${fila}: el Precio_Venta tiene que ser un número mayor o igual a 0.`,
    };
  }

  // El costo sólo lo puede fijar la dueña. Vacío o 0 = no tocar el costo.
  const costoCruo = numero(cruda.Precio_Costo);
  let precioCosto: number | null = null;
  if (opciones.esAdmin && Number.isFinite(costoCruo) && costoCruo >= 0) {
    precioCosto = costoCruo > 0 ? costoCruo : null;
  }

  const stockCrudo = numero(cruda.Stock_Actual);
  if (
    !Number.isFinite(stockCrudo) ||
    !Number.isInteger(stockCrudo) ||
    stockCrudo < 0
  ) {
    return {
      ok: false,
      motivo: `Fila ${fila}: el Stock_Actual tiene que ser un entero mayor o igual a 0.`,
    };
  }

  // Plan en cuotas N x $M. Las tres columnas son opcionales.
  const totalCrudo = String(cruda.Precio_Cuotas ?? "").trim();
  const cantidadCrudo = String(cruda.Cantidad_Cuotas ?? "").trim();
  const valorCrudo = String(cruda.Valor_Cuota ?? "").trim();
  const hayCantidad = cantidadCrudo !== "";
  const hayValor = valorCrudo !== "";

  let cantidadCuotas: number | null = null;
  let precioCuotas: number | null = null;
  let valorCuota: number | null = null;

  if (hayCantidad !== hayValor) {
    return {
      ok: false,
      motivo: `Fila ${fila}: completá Cantidad_Cuotas y Valor_Cuota, o dejá las dos vacías.`,
    };
  }

  if (hayCantidad && hayValor) {
    const n = numero(cantidadCrudo);
    const m = numero(valorCrudo);
    if (!Number.isInteger(n) || n < 1 || n > MAX_CUOTAS_PLAN) {
      return {
        ok: false,
        motivo: `Fila ${fila}: la cantidad de cuotas tiene que ser un entero entre 1 y ${MAX_CUOTAS_PLAN}.`,
      };
    }
    if (!(m > 0)) {
      return {
        ok: false,
        motivo: `Fila ${fila}: el Valor_Cuota tiene que ser mayor a 0.`,
      };
    }
    cantidadCuotas = n;
    valorCuota = m;
    precioCuotas = Math.round(n * m * 100) / 100;
    if (precioCuotas > MAX_TOTAL_CUOTAS) {
      return {
        ok: false,
        motivo: `Fila ${fila}: el total en cuotas es demasiado alto.`,
      };
    }
  }

  if (totalCrudo !== "") {
    const total = numero(totalCrudo);
    if (!Number.isFinite(total) || total < 0) {
      return {
        ok: false,
        motivo: `Fila ${fila}: Precio_Cuotas tiene que ser un número mayor o igual a 0.`,
      };
    }
    if (total > 0) {
      const cuotasTxt = cantidadCuotas ?? 0;
      const valorTxt = valorCuota ?? 0;
      if (
        precioCuotas != null &&
        (cantidadCuotas == null ||
          valorCuota == null ||
          !coincideTotalCuotas(total, cuotasTxt, valorTxt, precioCuotas))
      ) {
        return {
          ok: false,
          motivo: `Fila ${fila}: Precio_Cuotas (${montoLegible(total)}) no coincide con Cantidad_Cuotas × Valor_Cuota (${cuotasTxt} × ${valorTxt} = ${montoLegible(precioCuotas)}). Revisá esos valores o regenerá el archivo.`,
        };
      }
      // El total explícito manda (incluso al aceptar el redondeo legado).
      precioCuotas = total;
    }
  }

  if (precioCuotas != null && precioCuotas < precioVenta) {
    return {
      ok: false,
      motivo: `Fila ${fila}: el total en cuotas no puede ser menor al precio de contado.`,
    };
  }

  return {
    ok: true,
    fila: {
      fila,
      nombre,
      codigo: normalizarCodigo(String(cruda.SKU ?? "")),
      categoria: String(cruda.Categoria ?? "").trim() || "General",
      descripcion: textoONull(cruda.Descripcion),
      imagen_url: textoONull(cruda.Imagen_URL),
      precio_venta: precioVenta,
      precio_cuotas: precioCuotas,
      cantidad_cuotas: cantidadCuotas,
      precio_costo: precioCosto,
      stock_actual: Math.trunc(stockCrudo),
    },
  };
}

/**
 * Valida el archivo completo.
 *
 * Además de las reglas por fila, rechaza **SKU repetidos dentro del archivo**
 * (la base tiene un índice único por negocio: si no se detecta acá, el INSERT
 * entero fallaría con un 23505).
 */
export function validarFilas(
  filasCrudas: readonly Record<string, unknown>[],
  opciones: OpcionesValidacion,
): ResultadoValidacionFilas {
  const validas: FilaImportada[] = [];
  const errores: ErrorFila[] = [];
  const skus = new Map<string, number>();

  filasCrudas.forEach((cruda, indice) => {
    const numeroFila = indice + 2;
    const resultado = validarFilaCsv(cruda, numeroFila, opciones);
    if (!resultado.ok) {
      errores.push({ fila: numeroFila, motivo: resultado.motivo });
      return;
    }

    const sku = resultado.fila.codigo;
    if (sku) {
      const anterior = skus.get(sku);
      if (anterior != null) {
        errores.push({
          fila: numeroFila,
          motivo: `Fila ${numeroFila}: el SKU ${sku} está repetido en el archivo (fila ${anterior}).`,
        });
        return;
      }
      skus.set(sku, numeroFila);
    }

    validas.push(resultado.fila);
  });

  return { validas, errores };
}

/** Compara dos valores con tolerancia de centavos y texto normalizado. */
function iguales(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") {
    return Math.abs(a - b) <= TOLERANCIA_MONTO;
  }
  const textoA = a == null ? null : String(a).trim();
  const textoB = b == null ? null : String(b).trim();
  return (textoA || null) === (textoB || null);
}

/** Payload de un producto nuevo (insert). */
function payloadNuevo(
  fila: FilaImportada,
  esAdmin: boolean,
): Record<string, unknown> {
  return {
    nombre: fila.nombre,
    codigo: fila.codigo,
    categoria: fila.categoria,
    descripcion: fila.descripcion,
    imagen_url: fila.imagen_url,
    precio_venta: fila.precio_venta,
    precio_cuotas: fila.precio_cuotas,
    cantidad_cuotas: fila.cantidad_cuotas,
    precio_costo: esAdmin ? (fila.precio_costo ?? 0) : 0,
    stock_actual: fila.stock_actual,
    activo: true,
  };
}

/**
 * Campos que se pisan en un UPDATE y su etiqueta legible.
 *
 * `descripcion` e `imagen_url` **no están acá**: un archivo con esas celdas
 * vacías no debe borrar lo que ya estaba cargado. Se agregan al payload sólo
 * cuando traen un valor.
 */
function diferenciasDe(
  fila: FilaImportada,
  existente: ProductoExistente,
  opciones: { incluirCosto: boolean; incluirStock: boolean; reactivar: boolean },
): string[] {
  const cambios: string[] = [];
  const comparar = (distinto: boolean, etiqueta: string) => {
    if (distinto) cambios.push(etiqueta);
  };

  comparar(!iguales(fila.nombre, existente.nombre), "Nombre");
  comparar(
    !iguales(normalizarCodigo(fila.codigo), normalizarCodigo(existente.codigo)),
    "SKU",
  );
  comparar(!iguales(fila.categoria, existente.categoria), "Categoría");
  comparar(!iguales(fila.precio_venta, existente.precio_venta), "Precio de contado");
  comparar(
    !iguales(fila.precio_cuotas, existente.precio_cuotas ?? null),
    "Total en cuotas",
  );
  comparar(
    !iguales(fila.cantidad_cuotas, existente.cantidad_cuotas ?? null),
    "Cantidad de cuotas",
  );
  if (fila.descripcion) {
    comparar(!iguales(fila.descripcion, existente.descripcion), "Descripción");
  }
  if (fila.imagen_url) {
    comparar(!iguales(fila.imagen_url, existente.imagen_url), "Imagen");
  }
  if (opciones.incluirStock) {
    comparar(!iguales(fila.stock_actual, existente.stock_actual), "Stock");
  }
  if (opciones.incluirCosto) {
    comparar(!iguales(fila.precio_costo, existente.precio_costo), "Costo");
  }
  if (opciones.reactivar) cambios.push("Activo");

  return cambios;
}

/** Payload de un UPDATE: sólo campos del archivo + opciones elegidas. */
function payloadActualizacion(
  fila: FilaImportada,
  opciones: { incluirCosto: boolean; incluirStock: boolean; reactivar: boolean },
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    nombre: fila.nombre,
    codigo: fila.codigo,
    categoria: fila.categoria,
    precio_venta: fila.precio_venta,
    precio_cuotas: fila.precio_cuotas,
    cantidad_cuotas: fila.cantidad_cuotas,
  };

  // Vacío = conservar lo que ya estaba (evita borrar fotos/descripciones).
  if (fila.descripcion) payload.descripcion = fila.descripcion;
  if (fila.imagen_url) payload.imagen_url = fila.imagen_url;

  if (opciones.incluirCosto) payload.precio_costo = fila.precio_costo;
  if (opciones.incluirStock) payload.stock_actual = fila.stock_actual;
  if (opciones.reactivar) payload.activo = true;

  return payload;
}

/**
 * Arma el plan de importación sin escribir nada.
 *
 * - `agregar`: si una fila coincide con un producto existente, es **conflicto**
 *   (el archivo se rechaza entero para no duplicar el catálogo).
 * - `actualizar`: matches → UPDATE de los campos del archivo (stock y costo
 *   según las opciones); el resto → INSERT.
 * - `reemplazar`: igual que actualizar, pero los productos que **no** están en
 *   el archivo se **desactivan** (nunca se borran) y los que sí están se
 *   reactivan.
 *
 * En todos los modos, dos filas con la misma clave (SKU o nombre) son conflicto.
 */
export function planificarImportacion(opciones: OpcionesPlan): PlanImportacion {
  const { filas, existentes, modo, conservarStock, esAdmin } = opciones;

  const porClave = new Map<string, ProductoExistente>();
  for (const producto of existentes) {
    const clave = claveExistente(producto);
    if (!clave) continue;
    // Ante duplicados preexistentes gana el primero (el más viejo del listado).
    if (!porClave.has(clave)) porClave.set(clave, producto);
  }

  const nuevos: NuevoProducto[] = [];
  const actualizaciones: ActualizacionProducto[] = [];
  const conflictos: ErrorFila[] = [];
  const usados = new Set<string>();
  const clavesVistas = new Map<string, number>();
  let sinCambios = 0;

  for (const fila of filas) {
    const clave = claveFila(fila);
    const previa = clavesVistas.get(clave);
    if (previa != null) {
      conflictos.push({
        fila: fila.fila,
        motivo: `Fila ${fila.fila}: el producto está repetido en el archivo (misma clave que la fila ${previa}).`,
      });
      continue;
    }
    clavesVistas.set(clave, fila.fila);

    const existente = porClave.get(clave);

    if (!existente) {
      nuevos.push({ fila: fila.fila, payload: payloadNuevo(fila, esAdmin) });
      continue;
    }

    if (modo === "agregar") {
      conflictos.push({
        fila: fila.fila,
        motivo: `Fila ${fila.fila}: ya existe un producto con ${
          fila.codigo ? `el SKU ${fila.codigo}` : `el nombre "${fila.nombre}"`
        } ("${existente.nombre}").`,
      });
      continue;
    }

    usados.add(existente.id);
    const opcionesUpdate = {
      incluirCosto: esAdmin && fila.precio_costo != null && fila.precio_costo > 0,
      incluirStock: !conservarStock,
      reactivar: modo === "reemplazar" && existente.activo === false,
    };

    const cambios = diferenciasDe(fila, existente, opcionesUpdate);
    if (cambios.length === 0) {
      sinCambios += 1;
      continue;
    }

    actualizaciones.push({
      id: existente.id,
      fila: fila.fila,
      nombre: fila.nombre,
      cambios,
      payload: payloadActualizacion(fila, opcionesUpdate),
    });
  }

  const desactivar: DesactivacionProducto[] =
    modo === "reemplazar"
      ? existentes
          .filter(
            (producto) => producto.activo !== false && !usados.has(producto.id),
          )
          .map((producto) => ({ id: producto.id, nombre: producto.nombre }))
      : [];

  return {
    modo,
    nuevos,
    actualizaciones,
    desactivar,
    conflictos,
    sinCambios,
    resumen: {
      nuevos: nuevos.length,
      actualizados: actualizaciones.length,
      desactivados: desactivar.length,
      sinCambios,
      conflictos: conflictos.length,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Errores de Supabase                                                        */
/* -------------------------------------------------------------------------- */

/** Error tal como lo devuelve `supabase-js` (PostgREST/Postgres). */
export interface ErrorSupabase {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

/** Tope del detalle técnico que se muestra/copia. */
const MAX_DETALLE = 400;

/** Columnas que agregaron las últimas fases y el SQL que las crea. */
const SQL_POR_COLUMNA: Record<string, string> = {
  precio_cuotas: "supabase/sql/fase41-precio-cuotas.sql",
  cantidad_cuotas: "supabase/sql/fase42-cantidad-cuotas.sql",
  precio_oferta: "supabase/sql/fase34-catalogo-autovendible.sql",
  etiquetas: "supabase/sql/fase34-catalogo-autovendible.sql",
  guia_talles: "supabase/sql/fase34-catalogo-autovendible.sql",
};

/**
 * Redacta lo que no debe salir del dispositivo: tokens JWT y emails.
 *
 * Se dejan intactos códigos, nombres de columnas, constraints, UUIDs y SKUs:
 * son justamente los datos que permiten diagnosticar.
 */
export function sanitizarDetalle(valor: string | null | undefined): string {
  return String(valor ?? "")
    .replace(/eyJ[A-Za-z0-9_-]{10,}/g, "[token]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detalle técnico sanitizado y acotado para mostrar/copiar en el modal.
 * Nunca incluye tokens ni emails. Cadena vacía si no hay error.
 */
export function detalleErrorImportacion(
  error?: ErrorSupabase | null,
): string {
  if (!error) return "";
  const partes = [
    error.code ? `code: ${error.code}` : null,
    error.message ? `message: ${sanitizarDetalle(error.message)}` : null,
    error.details ? `details: ${sanitizarDetalle(error.details)}` : null,
    error.hint ? `hint: ${sanitizarDetalle(error.hint)}` : null,
  ].filter((parte): parte is string => Boolean(parte));

  const detalle = partes.join(" · ");
  if (detalle.length <= MAX_DETALLE) return detalle;
  return `${detalle.slice(0, MAX_DETALLE - 1)}…`;
}

/**
 * Nombre de la columna que PostgREST/Postgres dice que no existe, si aplica.
 *
 * Ejemplos que reconoce:
 *   - `Could not find the 'cantidad_cuotas' column of 'productos' in the schema cache` (PGRST204)
 *   - `column "cantidad_cuotas" does not exist` (42703)
 *   - `column productos.cantidad_cuotas does not exist`
 */
export function columnaFaltante(error?: ErrorSupabase | null): string | null {
  if (!error) return null;
  const mensaje = `${error.message ?? ""} ${error.details ?? ""}`;

  const patrones = [
    /'([a-z_]+)'\s+column/i,
    /column\s+"([a-z_]+)"\s+does not exist/i,
    /column\s+[\w."]+\.([a-z_]+)\s+does not exist/i,
    /column\s+([a-z_]+)\s+does not exist/i,
  ];

  for (const patron of patrones) {
    const coincidencia = patron.exec(mensaje);
    if (coincidencia?.[1]) return coincidencia[1].toLowerCase();
  }
  return null;
}

/** Texto legible para un error de Supabase al importar (nunca SQL crudo). */
export function mensajeErrorImportacion(
  error?: ErrorSupabase | null,
): string {
  if (!error) return "No pudimos importar el catálogo. Revisá la conexión y probá de nuevo.";

  const codigo = String(error.code ?? "").toUpperCase();
  const mensaje = String(error.message ?? "").toLowerCase();

  // Columna inexistente: es el fallo más común (SQL de una fase sin aplicar).
  const columna = columnaFaltante(error);
  if (columna || codigo === "PGRST204" || codigo === "42703") {
    const sql = columna ? SQL_POR_COLUMNA[columna] : null;
    const nombre = columna ? `«${columna}»` : "una columna del catálogo";
    return sql
      ? `Falta la columna ${nombre} en productos. Aplicá ${sql} en el SQL Editor de Supabase y volvé a intentar.`
      : `Falta la columna ${nombre} en productos. Aplicá las migraciones pendientes de Supabase y volvé a intentar.`;
  }

  // Tope de productos activos del plan (trigger f98). Llega como P0001 y, sin
  // este mapeo, el mensaje genérico hacía pensar que era un problema de red.
  if (
    mensaje.includes("plan_limite_productos") ||
    mensaje.includes("plan_gratis_limite_productos")
  ) {
    const detalle = sanitizarDetalle(error.details);
    return `El plan actual no permite más productos activos.${detalle ? ` ${detalle}` : ""} Pasá a Pro o Premium, desactivá productos o importá en tandas.`;
  }

  if (codigo === "23505" || mensaje.includes("duplicate key")) {
    return "Ya existe un producto con ese SKU en tu negocio. Revisá la columna SKU o importá en modo «Actualizar existentes».";
  }
  if (
    codigo === "42501" ||
    mensaje.includes("row-level security") ||
    mensaje.includes("permission denied")
  ) {
    return "Tu cuenta no tiene permisos para modificar estos productos.";
  }
  if (
    codigo === "42P01" ||
    codigo === "PGRST205" ||
    (mensaje.includes("does not exist") && mensaje.includes("relation"))
  ) {
    return "Falta la tabla de productos en Supabase (aplicá la Fase 1).";
  }
  if (codigo === "PGRST301" || codigo === "401" || mensaje.includes("jwt expired")) {
    return "Tu sesión venció. Cerrá sesión, volvé a entrar y reintentá la importación.";
  }
  if (codigo === "23502" || mensaje.includes("not-null")) {
    const columnaNula = columnaFaltante(error) ?? /null value in column "([a-z_]+)"/i.exec(mensaje)?.[1];
    return columnaNula
      ? `Falta un dato obligatorio (${columnaNula}). Revisá esa columna del archivo.`
      : "Falta un dato obligatorio en una fila del archivo.";
  }
  if (codigo === "23503" || mensaje.includes("foreign key")) {
    return "Una fila referencia un dato que ya no existe (producto o negocio). Recargá la página y volvé a intentar.";
  }
  if (codigo === "22P02" || mensaje.includes("invalid input syntax")) {
    return "Algún campo tiene un formato inválido (número, fecha o identificador).";
  }
  if (codigo === "57014" || mensaje.includes("statement timeout")) {
    return "La operación tardó demasiado. Probá con menos filas por archivo.";
  }
  if (codigo === "23514" || mensaje.includes("check constraint")) {
    return "Algún dato del archivo no cumple las reglas (precios, stock o cuotas).";
  }
  if (
    mensaje.includes("failed to fetch") ||
    mensaje.includes("network") ||
    mensaje.includes("timeout") ||
    /^5\d\d$/.test(codigo)
  ) {
    return "No pudimos conectar con Supabase. Revisá la conexión y probá de nuevo.";
  }

  // Genérico, pero con el código para que nunca quede sin pistas.
  return `No pudimos importar el catálogo${codigo ? ` (código ${codigo})` : ""}. Revisá la conexión y probá de nuevo.`;
}

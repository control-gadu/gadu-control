/**
 * Reserva por encargo: lógica pura (sin React, DOM ni Supabase).
 *
 * La reserva aparta unidades del "stock visible" mientras está vigente, sin
 * tocar el `stock_actual` real del producto. Cuando el plazo vence, la reserva
 * deja de descontar y el producto vuelve a quedar disponible para el catálogo
 * público (si su stock real es mayor a cero).
 *
 * Convenciones:
 * - Las fechas viajan como ISO 8601 UTC (`Date.toISOString()`).
 * - `estadoReserva()` calcula el estado *efectivo*: una reserva persistida como
 *   "vigente" cuyo `vence_en` ya pasó se considera "vencida" aunque todavía no
 *   la haya marcado `vencerReservas()`. Los estados terminales ("convertida" y
 *   "liberada") nunca se pisan solos.
 * - `stockVisible()` sólo resta reservas "vigentes" del mismo producto y
 *   devuelve el resultado acotado a cero. No muta el producto ni las reservas.
 *
 * Integración mínima para el próximo tramo (documentada en
 * `docs/reserva-encargo-tramo-b.md`):
 * - `src/lib/catalogo.ts` → `productosVisibles()` debe recibir las reservas y
 *   filtrar con `stockVisible(producto, reservas, ahora) > 0`.
 * - `src/app/ventas/nueva/page.tsx` → usar el hook, abrir el modal y llamar
 *   `convertirReserva(reserva.id, venta.id)` al confirmar la venta.
 */

export type EstadoReservaEncargo =
  | "vigente"
  | "vencida"
  | "convertida"
  | "liberada";

export interface ReservaEncargo {
  id: string;
  /** Producto reservado. */
  producto_id: string;
  /** Negocio al que pertenece la reserva (multi-tenant; opcional en local). */
  negocio_id?: string | null;
  /** Unidades apartadas del stock visible (entero >= 1). */
  cantidad: number;
  /** Plazo elegido en horas (5, 10 o personalizado). */
  plazo_horas: number;
  /** Momento en que se creó la reserva (ISO). */
  creada_en: string;
  /** Momento en que vence la reserva (ISO). */
  vence_en: string;
  /** Estado persistido. El estado efectivo se calcula con `estadoReserva()`. */
  estado: EstadoReservaEncargo;
  cliente_nombre?: string | null;
  cliente_whatsapp?: string | null;
  nota?: string | null;
  /** Venta a la que se convirtió la reserva, si corresponde. */
  venta_id?: string | null;
  convertida_en?: string | null;
  liberada_en?: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Momento que aceptan los helpers: Date, ISO o epoch en milisegundos. */
export type MomentoReserva = Date | string | number;

/** Plazos rápidos que ofrece el modal (horas). */
export const PLAZOS_RESERVA_ENCARGO_RAPIDOS = [5, 10] as const;

export const PLAZO_RESERVA_MIN_HORAS = 1;
export const PLAZO_RESERVA_MAX_HORAS = 168;
export const MS_POR_HORA = 3_600_000;

/** Convierte Date | ISO | epoch ms a milisegundos (`NaN` si es inválido). */
export function momentoEnMs(momento: MomentoReserva | null | undefined): number {
  if (momento == null) return Date.now();
  if (momento instanceof Date) return momento.getTime();
  if (typeof momento === "number") return Number.isFinite(momento) ? momento : Number.NaN;
  const ms = Date.parse(momento);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

/**
 * Valida un plazo en horas: entero entre `PLAZO_RESERVA_MIN_HORAS` y
 * `PLAZO_RESERVA_MAX_HORAS` (1 a 168). Acepta number o string numérico.
 * Devuelve `null` si no sirve.
 */
export function normalizarPlazoHoras(valor: unknown): number | null {
  let numero: number;
  if (typeof valor === "number") {
    numero = valor;
  } else if (typeof valor === "string" && valor.trim() !== "") {
    numero = Number(valor.trim().replace(",", "."));
  } else {
    return null;
  }

  if (!Number.isFinite(numero) || !Number.isInteger(numero)) return null;
  if (numero < PLAZO_RESERVA_MIN_HORAS || numero > PLAZO_RESERVA_MAX_HORAS) {
    return null;
  }
  return numero;
}

/** ISO de vencimiento a partir de la creación y el plazo en horas. */
export function calcularVencimiento(
  creada_en: MomentoReserva,
  plazo_horas: number,
): string | null {
  const inicio = momentoEnMs(creada_en);
  const plazo = normalizarPlazoHoras(plazo_horas);
  if (!Number.isFinite(inicio) || plazo === null) return null;
  return new Date(inicio + plazo * MS_POR_HORA).toISOString();
}

/**
 * Estado efectivo de una reserva en un momento dado.
 *
 * - "convertida" y "liberada" son terminales.
 * - Una reserva "vencida" sigue vencida.
 * - Una reserva "vigente" pasa a "vencida" cuando `ahora >= vence_en`.
 * - Una fecha de vencimiento ilegible se trata como vencida (se libera).
 */
export function estadoReserva(
  reserva: Pick<ReservaEncargo, "estado" | "vence_en"> | null | undefined,
  ahora: MomentoReserva = Date.now(),
): EstadoReservaEncargo {
  if (!reserva) return "vencida";

  if (reserva.estado === "convertida" || reserva.estado === "liberada") {
    return reserva.estado;
  }
  if (reserva.estado === "vencida") return "vencida";

  const vence = Date.parse(String(reserva.vence_en ?? ""));
  const ms = momentoEnMs(ahora);
  if (!Number.isFinite(vence) || !Number.isFinite(ms)) return "vencida";
  return ms >= vence ? "vencida" : "vigente";
}

/**
 * Reservas que descuentan stock visible en `ahora`: estado efectivo "vigente".
 * Devuelve una lista nueva, en el mismo orden, y no muta la original.
 */
export function filtrarReservasVigentes<
  T extends Pick<ReservaEncargo, "estado" | "vence_en">,
>(
  reservas: readonly T[] | null | undefined,
  ahora: MomentoReserva = Date.now(),
): T[] {
  if (!Array.isArray(reservas)) return [];
  return reservas.filter((reserva) => estadoReserva(reserva, ahora) === "vigente");
}

/**
 * Stock que ve el catálogo: `stock_actual` menos las reservas vigentes del
 * mismo producto. Nunca es negativo y nunca modifica el stock real.
 */
export function stockVisible(
  producto: { id: string; stock_actual: number } | null | undefined,
  reservas: readonly ReservaEncargo[] | null | undefined,
  ahora: MomentoReserva = Date.now(),
): number {
  if (!producto) return 0;

  const real = Number(producto.stock_actual);
  if (!Number.isFinite(real)) return 0;
  const base = Math.max(0, Math.trunc(real));

  let reservado = 0;
  if (Array.isArray(reservas)) {
    for (const reserva of reservas) {
      if (!reserva || reserva.producto_id !== producto.id) continue;
      if (estadoReserva(reserva, ahora) !== "vigente") continue;
      const cantidad = Number(reserva.cantidad);
      if (Number.isFinite(cantidad) && cantidad > 0) {
        reservado += Math.trunc(cantidad);
      }
    }
  }

  return Math.max(0, base - reservado);
}

/** ¿El producto quedaría fuera del catálogo por no tener stock visible? */
export function productoDeslistado(
  producto: { id: string; stock_actual: number } | null | undefined,
  reservas: readonly ReservaEncargo[] | null | undefined,
  ahora: MomentoReserva = Date.now(),
): boolean {
  return stockVisible(producto, reservas, ahora) <= 0;
}

/** Texto opcional saneado (recorta y devuelve null si queda vacío). */
function textoOpcional(valor: unknown, maximo: number): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim().slice(0, maximo);
  return limpio || null;
}

/** ISO válido (se normaliza a UTC) o null. */
function fechaIsoValida(valor: unknown): string | null {
  if (typeof valor !== "string" || !valor.trim()) return null;
  const ms = Date.parse(valor);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * Sanea un arreglo leído del almacenamiento local (JSON sin confiar).
 * Descarta filas inválidas, duplica ids y completa campos opcionales.
 */
export function normalizarReservasEncargo(valor: unknown): ReservaEncargo[] {
  if (!Array.isArray(valor)) return [];

  const salida: ReservaEncargo[] = [];
  const vistos = new Set<string>();

  for (const crudo of valor) {
    if (!crudo || typeof crudo !== "object") continue;
    const fila = crudo as Record<string, unknown>;

    const id = typeof fila.id === "string" ? fila.id.trim() : "";
    const producto_id =
      typeof fila.producto_id === "string" ? fila.producto_id.trim() : "";
    if (!id || !producto_id || vistos.has(id)) continue;

    const cantidadNum = Number(fila.cantidad);
    if (!Number.isFinite(cantidadNum) || cantidadNum < 1) continue;
    const cantidad = Math.trunc(cantidadNum);

    const creada = fechaIsoValida(fila.creada_en);
    const vence = fechaIsoValida(fila.vence_en);
    if (!creada || !vence) continue;

    const estadoCrudo = fila.estado;
    const estado: EstadoReservaEncargo =
      estadoCrudo === "convertida" ||
      estadoCrudo === "liberada" ||
      estadoCrudo === "vencida" ||
      estadoCrudo === "vigente"
        ? estadoCrudo
        : "vigente";

    const plazo =
      normalizarPlazoHoras(fila.plazo_horas) ??
      Math.min(
        PLAZO_RESERVA_MAX_HORAS,
        Math.max(
          PLAZO_RESERVA_MIN_HORAS,
          Math.round((Date.parse(vence) - Date.parse(creada)) / MS_POR_HORA),
        ),
      );

    vistos.add(id);
    salida.push({
      id,
      producto_id,
      negocio_id:
        typeof fila.negocio_id === "string" ? fila.negocio_id : null,
      cantidad,
      plazo_horas: plazo,
      creada_en: creada,
      vence_en: vence,
      estado,
      cliente_nombre: textoOpcional(fila.cliente_nombre, 80),
      cliente_whatsapp: textoOpcional(fila.cliente_whatsapp, 40),
      nota: textoOpcional(fila.nota, 300),
      venta_id: typeof fila.venta_id === "string" ? fila.venta_id : null,
      convertida_en: fechaIsoValida(fila.convertida_en),
      liberada_en: fechaIsoValida(fila.liberada_en),
      created_at: fechaIsoValida(fila.created_at) ?? creada,
      updated_at: fechaIsoValida(fila.updated_at) ?? creada,
    });
  }

  return salida;
}

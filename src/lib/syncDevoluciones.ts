/**
 * D6 — Protección de devoluciones y anulaciones durante el push.
 *
 * Un payload de `sync_queue` puede haberse encolado antes de que la RPC de
 * devolución (o la anulación de un pago) escribiera en la nube. Si se sube tal
 * cual, el upsert pisa `devuelto_total`/`devolucion_*`/`estado` o
 * `anulado_en`/`anulado_por` con los valores viejos.
 *
 * Estos helpers puros reciben el payload local y la fila actual de la nube y
 * devuelven el registro que debe subirse. No acceden a red ni a IndexedDB.
 */

type Registro = Record<string, unknown>;

function numero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

function mayorIso(a: unknown, b: unknown): string | undefined {
  const izq = texto(a);
  const der = texto(b);
  if (!izq) return der || undefined;
  if (!der) return izq;
  return izq >= der ? izq : der;
}

/**
 * D6: evita que un payload viejo de `ventas` borre una devolución ya
 * registrada en la nube.
 *
 * - Si en la nube hay más devolución que en el payload (`devuelto_total`
 *   mayor, `devolucion_total` o `estado = 'devuelta'`), se copian los campos
 *   de devolución de la nube (`devuelto_total`, `devolucion_total`,
 *   `devolucion_items`, `devuelta_en`, `devuelta_por` y `estado`).
 * - `updated_at` resultante es el mayor de ambos: nunca retrocede la versión.
 * - Si el payload ya refleja la misma devolución o más, se devuelve tal cual.
 * - Sin fila remota (alta nueva) no cambia nada.
 */
export function protegerDevolucionVenta(
  payload: Registro,
  remoto: Registro | null | undefined,
): Registro {
  if (!remoto) return payload;

  const devueltoPayload = numero(payload.devuelto_total);
  const devueltoRemoto = numero(remoto.devuelto_total);
  const remotoDevuelta =
    remoto.estado === "devuelta" || remoto.devolucion_total === true;
  const payloadDevuelta =
    payload.estado === "devuelta" || payload.devolucion_total === true;

  const remotoManda =
    devueltoRemoto > devueltoPayload ||
    (remotoDevuelta && !payloadDevuelta) ||
    (remoto.devolucion_total === true && payload.devolucion_total !== true);

  if (!remotoManda) return payload;

  const actualizado: Registro = {
    ...payload,
    devuelto_total: remoto.devuelto_total ?? devueltoRemoto,
    devolucion_total:
      typeof remoto.devolucion_total === "boolean"
        ? remoto.devolucion_total
        : payload.devolucion_total ?? false,
    devolucion_items: Array.isArray(remoto.devolucion_items)
      ? remoto.devolucion_items
      : payload.devolucion_items ?? [],
    devuelta_en: remoto.devuelta_en ?? payload.devuelta_en ?? null,
    devuelta_por: remoto.devuelta_por ?? payload.devuelta_por ?? null,
    estado: remotoDevuelta ? "devuelta" : payload.estado,
  };
  const version = mayorIso(payload.updated_at, remoto.updated_at);
  if (version !== undefined) actualizado.updated_at = version;
  return actualizado;
}

/**
 * D6: evita que un payload viejo de `pagos` des-anule un pago que la nube ya
 * tiene anulado. La anulación es terminal: si `remoto.anulado_en` existe, se
 * conservan `anulado_en` y `anulado_por` de la nube (aunque el payload traiga
 * `null`/ausente). Si el payload ya trae esa misma anulación, no se toca.
 */
export function protegerAnulacionPago(
  payload: Registro,
  remoto: Registro | null | undefined,
): Registro {
  if (!remoto) return payload;

  const anuladoRemoto = texto(remoto.anulado_en);
  if (!anuladoRemoto) return payload;

  const mismoAnulado = texto(payload.anulado_en) === anuladoRemoto;
  const mismoAutor =
    (payload.anulado_por ?? null) === (remoto.anulado_por ?? null);
  if (mismoAnulado && mismoAutor) return payload;

  return {
    ...payload,
    anulado_en: remoto.anulado_en,
    anulado_por: remoto.anulado_por ?? null,
  };
}

/**
 * Normalización de montos en campos de edición.
 *
 * Regla: quita ceros a la izquierda del **entero**; preserva la parte decimal
 * tal cual, los ceros decimales, el separador decimal en curso ("0." o "0,5")
 * y el signo ("-050" → "-50"). Un valor sin dígitos se deja tal cual para no
 * romper estados intermedios de escritura (por ejemplo "-" o "abc").
 *
 * Ejemplos:
 * - "05000" → "5000"
 * - "000" → "0"
 * - "00.50" → "0.50"
 * - "0.5" → "0.5"
 * - "000,5" → "0,5"
 * - "" → ""
 * - "0.050" → "0.050" (preserva ceros decimales)
 * - "0," → "0," (separador decimal en curso)
 * - "-050" → "-50"
 * - "-00.50" → "-0.50"
 * - "-.5" → "-0.5"
 * - "abc" → "abc" (no numérico: no reinterpretar)
 */
export function normalizarMontoEnEdicion(valor: string): string {
  if (typeof valor !== "string") return "";
  const v = valor.trim();
  if (!v) return "";

  // Si no tiene dígitos, no es un monto; se deja tal cual.
  if (!/[0-9]/.test(v)) return v;

  // El signo se aparta para limpiar ceros también en negativos ("-050").
  // Si se quitara el "-0" completo, no se podría seguir escribiendo "-0.5".
  const signo = /^[+-]/.test(v) ? v[0] : "";
  const cuerpo = signo ? v.slice(1) : v;

  // Normaliza separador decimal a punto para trabajar.
  const normalizado = cuerpo.replace(",", ".");

  // Separa parte entera y decimal.
  const partes = normalizado.split(".");
  const entera = partes[0] ?? "";
  const decimal = partes.length > 1 ? "." + partes[1] : "";

  // Quita ceros a la izquierda de la parte entera.
  const enteraLimpia = entera.replace(/^0+/, "") || "0";

  // Si no había parte decimal y la original terminaba en "." o ",",
  // conservamos el separador pendiente.
  const decimalFinal =
    decimal ||
    (cuerpo.endsWith(".") || cuerpo.endsWith(",") ? "." : "");

  // Vuelve al separador original si el input usaba coma.
  const separador = cuerpo.includes(",") && !cuerpo.includes(".") ? "," : ".";
  return signo + enteraLimpia + decimalFinal.replace(".", separador);
}

/**
 * Detecta si un string representa cero numérico (solo ceros y opcionalmente
 * separador decimal con ceros). Sirve para decidir cuándo seleccionar todo
 * al enfocar. El signo no cambia que el monto sea cero: "-0", "-0.00" también.
 */
export function esCeroMonto(valor: string): boolean {
  if (typeof valor !== "string") return false;
  const v = valor.trim().replace(",", ".");
  if (!v) return false;
  const sinSigno = v.replace(/^[+-]/, "");
  if (!sinSigno) return false;
  // "0", "0.0", "0.00", "00.0", ".00", "0.", etc.
  return /^0*\.?0*$/.test(sinSigno);
}

/**
 * Convierte el texto de un campo de monto a número.
 *
 * - Acepta coma o punto como separador decimal ("0,5" y "0.5" → 0.5).
 * - Vacío o no numérico → 0: borrar el campo deja el monto en cero.
 * - Conserva el signo ("-050" → -50).
 */
export function numeroDeMonto(valor: string | null | undefined): number {
  if (typeof valor !== "string") return 0;
  const normalizado = normalizarMontoEnEdicion(valor);
  if (!normalizado) return 0;
  const numero = Number(normalizado.replace(",", "."));
  return Number.isFinite(numero) ? numero : 0;
}

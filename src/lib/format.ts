/**
 * Helpers de moneda y fecha de CrediControl.
 *
 * Un solo formato de pesos y un solo criterio de fechas para toda la app.
 *
 * Regla de oro con las fechas de calendario (`YYYY-MM-DD`): SIEMPRE se
 * interpretan en hora local. `new Date("2026-11-11")` las lee como UTC y en
 * Argentina (UTC-3) termina mostrando el día anterior; `toISOString()` después
 * de las 21:00 devuelve el día siguiente. Por eso existen `parseISODate` y
 * `toISODate`, y el resto de los helpers pasan por ellos.
 *
 * Este módulo es autocontenido a propósito (solo Intl/Date nativos): los tests
 * lo ejecutan con Node y no queremos depender de aliases ni del bundler.
 */

const LOCALE = "es-AR";

const FORMATO_ENTERO = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });

export const MESES_CORTOS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
] as const;

export const MESES_LARGOS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

export const DIAS_SEMANA = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
] as const;

/** Abreviaturas de tres letras, en minúscula (dom, lun, …). */
export const DIAS_SEMANA_CORTOS = [
  "dom",
  "lun",
  "mar",
  "mié",
  "jue",
  "vie",
  "sáb",
] as const;

export interface MoneyOptions {
  /** `$15k` en lugar de `$ 15.000`. Útil en ejes, chips y tablas densas. */
  compact?: boolean;
}

export interface MoneyParts {
  /** Parte entera sin el símbolo `$`, con separador de miles y signo: "15.000". */
  integer: string;
  /** Centavos en dos dígitos, sin coma; cadena vacía cuando el monto es entero. */
  decimals: string;
}

export interface DueInfo {
  label: string;
  tone: "overdue" | "today" | "soon" | "later";
}

/**
 * Formatea un monto en pesos.
 *
 * - `formatMoney(15000)` → `"$ 15.000"`
 * - `formatMoney(15000, { compact: true })` → `"$15k"`
 * - `formatMoney(1250000, { compact: true })` → `"$1,3M"`
 *
 * Los pesos se muestran sin centavos (la app trabaja con importes enteros);
 * el redondeo es al peso más cercano.
 */
export function formatMoney(
  monto: number,
  opciones?: MoneyOptions | boolean,
): string {
  const valor = Number.isFinite(monto) ? monto : 0;
  const compacto =
    typeof opciones === "boolean" ? opciones : opciones?.compact === true;

  if (compacto) return formatearCompacto(valor);

  const redondeado = Math.round(valor);
  const signo = redondeado < 0 ? "-" : "";
  return `${signo}$ ${FORMATO_ENTERO.format(Math.abs(redondeado))}`;
}

/** Variante compacta: miles con `k` y millones con `M`, sin centavos inútiles. */
function formatearCompacto(valor: number): string {
  const absoluto = Math.abs(valor);
  const signo = valor < 0 ? "-" : "";

  if (absoluto >= 1_000_000) {
    return `${signo}$${formatearReducido(absoluto / 1_000_000)}M`;
  }
  if (absoluto >= 1_000) {
    return `${signo}$${formatearReducido(absoluto / 1_000)}k`;
  }
  return `${signo}$${FORMATO_ENTERO.format(Math.round(absoluto))}`;
}

/** Entero si el número es ≥ 10; si no, un decimal con coma (1,5). */
function formatearReducido(valor: number): string {
  if (valor >= 10) return String(Math.round(valor));
  const conUnDecimal = Math.round(valor * 10) / 10;
  return String(conUnDecimal).replace(".", ",");
}

/**
 * Parte entera y centavos por separado, para las cifras héroe de tipografía
 * serif: `{ integer: "15.000", decimals: "" }` / `{ integer: "15.000", decimals: "50" }`.
 *
 * El símbolo `$` se dibuja aparte (así el diseño puede darle otra escala) y
 * `decimals` no incluye la coma: si hay centavos, la UI agrega `,`.
 */
export function formatMoneyParts(monto: number): MoneyParts {
  const valor = Number.isFinite(monto) ? monto : 0;
  const signo = valor < 0 ? "-" : "";
  const centavosTotales = Math.round(Math.abs(valor) * 100);
  const enteros = Math.floor(centavosTotales / 100);
  const centavos = centavosTotales % 100;

  return {
    integer: `${signo}${FORMATO_ENTERO.format(enteros)}`,
    decimals: centavos === 0 ? "" : String(centavos).padStart(2, "0"),
  };
}

/**
 * Porcentaje en formato es-AR: `formatPercent(12.4)` → `"12%"`,
 * `formatPercent(12.45, 1)` → `"12,5%"`. Recibe el valor ya en escala 0–100.
 */
export function formatPercent(valor: number, decimales = 0): string {
  const numero = Number.isFinite(valor) ? valor : 0;
  const maximo = Math.min(Math.max(Math.trunc(decimales), 0), 2);
  return `${numero.toLocaleString(LOCALE, {
    minimumFractionDigits: maximo,
    maximumFractionDigits: maximo,
  })}%`;
}

/** ¿Es una fecha de calendario válida de la forma `YYYY-MM-DD`? */
export function isISODate(valor: string): boolean {
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor.trim());
  if (!coincidencia) return false;
  const fecha = new Date(
    Number(coincidencia[1]),
    Number(coincidencia[2]) - 1,
    Number(coincidencia[3]),
  );
  return (
    fecha.getFullYear() === Number(coincidencia[1]) &&
    fecha.getMonth() === Number(coincidencia[2]) - 1 &&
    fecha.getDate() === Number(coincidencia[3])
  );
}

/** Convierte una fecha local a `YYYY-MM-DD` sin pasar por UTC. */
export function toISODate(fecha: Date): string {
  if (Number.isNaN(fecha.getTime())) return "";
  const anio = fecha.getFullYear();
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

/** Fecha de hoy (`YYYY-MM-DD`) en hora local. */
export function todayISO(): string {
  return toISODate(new Date());
}

/**
 * Convierte `YYYY-MM-DD` en una fecha local a las 00:00.
 * Para strings con hora (timestamps ISO) conserva el instante real.
 */
export function parseISODate(iso: string): Date {
  if (isISODate(iso)) {
    const [anio, mes, dia] = iso.trim().split("-").map(Number);
    return new Date(anio, mes - 1, dia);
  }
  return new Date(iso);
}

/**
 * Rango [inicio, fin) de un día en hora local.
 *
 * `inicio` es la medianoche local de `fecha`; `fin` es la medianoche local
 * del día siguiente. Se usa `< fin` para no depender de UTC ni de un
 * `23:59:59.999` que se corre con la zona horaria.
 */
export function rangoDiaLocal(fecha: string): { inicio: Date; fin: Date } {
  const inicio = parseISODate(fecha);
  const fin = new Date(inicio);
  fin.setDate(fin.getDate() + 1);
  return { inicio, fin };
}

/** Normaliza un string de fecha (calendario o timestamp) a un Date local. */
function aFechaLocal(valor: string): Date {
  if (isISODate(valor)) return parseISODate(valor);
  return new Date(valor);
}

/** `"11 nov"` */
export function formatDateShort(iso: string): string {
  const fecha = aFechaLocal(iso);
  if (Number.isNaN(fecha.getTime())) return "—";
  return `${fecha.getDate()} ${MESES_CORTOS[fecha.getMonth()]}`;
}

/** `"miércoles 11 de noviembre"` */
export function formatDateLong(iso: string): string {
  const fecha = aFechaLocal(iso);
  if (Number.isNaN(fecha.getTime())) return "—";
  return `${DIAS_SEMANA[fecha.getDay()]} ${fecha.getDate()} de ${
    MESES_LARGOS[fecha.getMonth()]
  }`;
}

/** `"11 nov, 20:05"` (hora local). */
export function formatDateTime(iso: string): string {
  const fecha = aFechaLocal(iso);
  if (Number.isNaN(fecha.getTime())) return "—";
  const hora = String(fecha.getHours()).padStart(2, "0");
  const minutos = String(fecha.getMinutes()).padStart(2, "0");
  return `${formatDateShort(iso)}, ${hora}:${minutos}`;
}

/**
 * Diferencia en días de calendario contra hoy (negativo = ya venció).
 *
 * Se comparan fechas UTC construidas con los componentes locales para que el
 * cambio de horario no meta fracciones de día.
 */
export function daysFromToday(iso: string): number {
  const objetivo = aFechaLocal(iso);
  if (Number.isNaN(objetivo.getTime())) return Number.NaN;

  const hoy = new Date();
  const objetivoUTC = Date.UTC(
    objetivo.getFullYear(),
    objetivo.getMonth(),
    objetivo.getDate(),
  );
  const hoyUTC = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());

  return Math.round((objetivoUTC - hoyUTC) / 86_400_000);
}

/**
 * Etiqueta y tono para un vencimiento, con el copy de la libreta.
 *
 * `"Vence hoy"` / `"Vence mañana"` / `"Vence en 4 días"` / `"Vence el 11 nov"` /
 * `"Vencida hace 3 días"` / `"Venció ayer"`.
 */
export function dueLabel(iso: string): DueInfo {
  const dias = daysFromToday(iso);

  if (!Number.isFinite(dias)) {
    return { label: "Sin fecha", tone: "later" };
  }
  if (dias < 0) {
    const atraso = Math.abs(dias);
    return {
      label: atraso === 1 ? "Venció ayer" : `Vencida hace ${atraso} días`,
      tone: "overdue",
    };
  }
  if (dias === 0) return { label: "Vence hoy", tone: "today" };
  if (dias === 1) return { label: "Vence mañana", tone: "soon" };
  if (dias <= 7) return { label: `Vence en ${dias} días`, tone: "soon" };
  return { label: `Vence el ${formatDateShort(iso)}`, tone: "later" };
}

/**
 * Iniciales para el monograma de un cliente: `"Marta Gómez"` → `"MG"`.
 * Ignora partículas ("de", "los", …) y usa como máximo dos palabras.
 */
export function initials(nombre: string): string {
  const particulas = new Set(["de", "del", "la", "las", "los", "y", "e"]);
  const palabras = nombre
    .trim()
    .split(/\s+/)
    .filter((palabra) => palabra.length > 0);

  if (palabras.length === 0) return "";

  const significativas = palabras.filter(
    (palabra) => !particulas.has(palabra.toLocaleLowerCase(LOCALE)),
  );
  const base = significativas.length > 0 ? significativas : palabras;

  return base
    .slice(0, 2)
    .map((palabra) => sinAcentos(palabra[0]))
    .join("")
    .toLocaleUpperCase(LOCALE);
}

/** Letra base sin tilde: "Ángeles" → "A" (monograma limpio en el avatar). */
function sinAcentos(letra: string): string {
  return letra.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}


/**
 * Normaliza un teléfono argentino para `wa.me`: solo dígitos, con 54 9 y sin
 * el 0 inicial. Ej.: "11 5555-0101" -> "5491155550101";
 * "+54 9 11 5555-0101" queda igual.
 */
export function whatsappPhone(telefono: string | null | undefined): string {
  let digitos = (telefono ?? "").replace(/\D/g, "");
  if (!digitos) return "";

  if (digitos.startsWith("54")) return digitos;

  digitos = digitos.replace(/^0+/, "");
  if (digitos.startsWith("9") && digitos.length === 11) {
    return `54${digitos}`;
  }

  // "11 15 5555 0101" -> "11 5555 0101" antes de anteponer 549.
  if (
    digitos.startsWith("11") &&
    digitos.length === 11 &&
    digitos.slice(2, 4) === "15"
  ) {
    digitos = `11${digitos.slice(4)}`;
  }

  if (digitos.length === 10) return `549${digitos}`;
  return `549${digitos}`;
}

/**
 * Teléfono legible para mostrar en pantalla.
 * \"+5491122334455\" -> \"+54 9 11 2233-4455\"; \"11 2345 6789\" -> \"11 2345-6789\".
 * Los links de WhatsApp usan `whatsappPhone`.
 */
export function formatPhone(telefono: string | null | undefined): string {
  const original = (telefono ?? "").trim();
  const digitos = original.replace(/\D/g, "");
  if (!digitos) return "";

  if (digitos.startsWith("549") && digitos.length >= 12) {
    return `+54 9 ${digitos.slice(3, 5)} ${digitos.slice(5, 9)}-${digitos.slice(9)}`;
  }
  if (digitos.startsWith("54") && digitos.length >= 11) {
    return `+54 ${digitos.slice(2, 4)} ${digitos.slice(4, 8)}-${digitos.slice(8)}`;
  }
  if (digitos.length === 10) {
    return `${digitos.slice(0, 2)} ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  }
  if (digitos.length === 8) {
    return `${digitos.slice(0, 4)}-${digitos.slice(4)}`;
  }
  if (digitos.length > 10) {
    return `+${digitos.slice(0, digitos.length - 10)} ${digitos.slice(-10, -6)}-${digitos.slice(-4)}`;
  }
  return original || digitos;
}

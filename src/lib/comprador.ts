/**
 * Datos del comprador del catálogo público.
 *
 * Módulo puro: lo comparten el carrito, la ficha de producto, `/ventas/nueva`
 * y los tests con `node --test`. No importa React ni Supabase.
 *
 * El mensaje de WhatsApp lleva un bloque estable:
 *
 *   Datos del comprador:
 *   Nombre: Ana
 *   Apellido: Pérez
 *   WhatsApp: 11 5555-0101
 *
 * `bloqueDatosComprador` lo arma y `parsearDatosComprador` lo vuelve a leer
 * desde el mensaje completo que el vendedor pega en `/ventas/nueva`.
 */

import { whatsappPhone } from "./format.ts";

/* -------------------------------------------------------------------------- */
/* Tipos                                                                      */
/* -------------------------------------------------------------------------- */

export interface DatosComprador {
  nombre: string;
  apellido: string;
  whatsapp: string;
}

export const DATOS_COMPRADOR_VACIO: DatosComprador = {
  nombre: "",
  apellido: "",
  whatsapp: "",
};

export interface ClienteBuscable {
  id: string;
  nombre: string;
  telefono?: string | null;
}

export type MotivoCoincidencia = "telefono" | "nombre";

export interface CoincidenciaCliente<
  T extends ClienteBuscable = ClienteBuscable,
> {
  cliente: T;
  motivos: MotivoCoincidencia[];
}

const MAX_NOMBRE = 60;
const MAX_WHATSAPP = 30;

/* -------------------------------------------------------------------------- */
/* Limpieza de texto                                                          */
/* -------------------------------------------------------------------------- */

const RE_ENTIDAD_HTML = /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi;
const RE_ETIQUETAS_HTML = /<[^>]*>/g;
const RE_BLOQUES_OCULTOS =
  /<\s*(script|style|iframe|object|embed|noscript|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;

/** Decodifica las entidades más comunes (`&amp;`, `&nbsp;`, `&#233;`, …). */
function decodificarEntidadesHtml(texto: string): string {
  return texto.replace(RE_ENTIDAD_HTML, (original, entidad: string) => {
    const clave = entidad.toLowerCase();

    if (clave.startsWith("#")) {
      const hexadecimal = clave.startsWith("#x");
      const codigo = Number.parseInt(
        clave.slice(hexadecimal ? 2 : 1),
        hexadecimal ? 16 : 10,
      );
      const valido =
        Number.isInteger(codigo) &&
        codigo > 0 &&
        codigo <= 0x10ffff &&
        (codigo < 0xd800 || codigo > 0xdfff);
      return valido ? String.fromCodePoint(codigo) : original;
    }

    switch (clave) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      case "nbsp":
        return " ";
      default:
        return original;
    }
  });
}

/**
 * Quita etiquetas HTML y su contenido peligroso. Se repite unas pocas veces
 * para atrapar etiquetas que venían codificadas (`&lt;b&gt;…`).
 */
function quitarHtml(texto: string): string {
  let actual = texto;

  for (let vuelta = 0; vuelta < 3; vuelta += 1) {
    const siguiente = decodificarEntidadesHtml(
      actual
        .replace(RE_BLOQUES_OCULTOS, " ")
        .replace(RE_ETIQUETAS_HTML, " "),
    );
    if (siguiente === actual) break;
    actual = siguiente;
  }

  return actual.replace(RE_ETIQUETAS_HTML, " ");
}

/** Reemplaza controles C0/C1 por espacio y elimina marcas invisibles. */
function quitarControles(texto: string): string {
  return texto
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(
      /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g,
      "",
    );
}

/** Recorta por caracteres (no parte un emoji al medio) y limpia el final. */
function recortar(texto: string, maximo: number): string {
  if (texto.length <= maximo) return texto;
  return Array.from(texto)
    .slice(0, maximo)
    .join("")
    .replace(/\s+$/, "");
}

/** Texto plano de una sola línea: sin HTML, controles ni espacios repetidos. */
function limpiarTexto(
  valor: unknown,
  maximo: number = Number.POSITIVE_INFINITY,
): string {
  if (typeof valor !== "string") return "";

  const sinHtml = quitarHtml(valor.normalize("NFC"));
  const limpio = quitarControles(sinHtml).replace(/\s+/g, " ").trim();
  if (!limpio) return "";

  return recortar(limpio, maximo).normalize("NFC");
}

/* -------------------------------------------------------------------------- */
/* API de datos                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Deja los tres campos listos para mostrar, guardar o sumar al mensaje.
 * Acepta parciales o `null` y siempre devuelve un objeto completo.
 */
export function normalizarDatosComprador(
  valor: Partial<DatosComprador> | null | undefined,
): DatosComprador {
  if (!valor || typeof valor !== "object") {
    return { ...DATOS_COMPRADOR_VACIO };
  }

  return {
    nombre: limpiarTexto(valor.nombre, MAX_NOMBRE),
    apellido: limpiarTexto(valor.apellido, MAX_NOMBRE),
    whatsapp: limpiarTexto(valor.whatsapp, MAX_WHATSAPP),
  };
}

/** ¿Hay al menos un dato útil después de limpiar? */
export function tieneDatosComprador(
  datos: Partial<DatosComprador> | null | undefined,
): boolean {
  const limpio = normalizarDatosComprador(datos);
  return Boolean(limpio.nombre || limpio.apellido || limpio.whatsapp);
}

/** `"Nombre Apellido"` limpio; si falta una parte devuelve sólo la presente. */
export function nombreCompletoComprador(
  datos: Partial<DatosComprador> | null | undefined,
): string {
  const limpio = normalizarDatosComprador(datos);
  return `${limpio.nombre} ${limpio.apellido}`.replace(/\s+/g, " ").trim();
}

/**
 * Bloque para pegar en el mensaje de WhatsApp. Omite etiquetas vacías y
 * devuelve `""` si no hay ningún dato.
 */
export function bloqueDatosComprador(
  datos: Partial<DatosComprador> | null | undefined,
): string {
  const limpio = normalizarDatosComprador(datos);
  const lineas = ["Datos del comprador:"];

  if (limpio.nombre) lineas.push(`Nombre: ${limpio.nombre}`);
  if (limpio.apellido) lineas.push(`Apellido: ${limpio.apellido}`);
  if (limpio.whatsapp) lineas.push(`WhatsApp: ${limpio.whatsapp}`);

  return lineas.length > 1 ? lineas.join("\n") : "";
}

/* -------------------------------------------------------------------------- */
/* Parser del mensaje pegado                                                  */
/* -------------------------------------------------------------------------- */

// Viñetas habituales (incluye las de listas de WhatsApp y citas). El `*` no
// se come acá porque también puede ser negrita: la etiqueta lo tolera aparte.
const RE_VINETA = /^[\s•·▪▫◦‣∙●○■□▶►▸▹✓✔☑➤➢›»>\-–—]+\s*/u;
const RE_NUMERACION = /^\d{1,2}[.)]\s*/;

// Acepta `Nombre:`, `*Nombre:*`, `*Nombre*:`, `Whats App:` y `Teléfono:`.
const RE_ETIQUETA_COMPRADOR =
  /^(?:\*{1,3}|_{1,3}|~{1,2})?\s*(nombre|apellido|whats\s*app|tel[eé]fono)\s*(?:\*{1,3}|_{1,3}|~{1,2})?\s*:\s*(?:\*{1,3}|_{1,3}|~{1,2})?\s*(.*)$/i;

type CampoComprador = "nombre" | "apellido" | "whatsapp" | "telefono";

function quitarVineta(linea: string): string {
  let resto = linea.trim();
  resto = resto.replace(RE_VINETA, "");
  resto = resto.replace(RE_NUMERACION, "");
  resto = resto.replace(RE_VINETA, "");
  return resto.trim();
}

function campoDeEtiqueta(etiqueta: string): CampoComprador {
  const base = etiqueta
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "");

  switch (base) {
    case "nombre":
      return "nombre";
    case "apellido":
      return "apellido";
    case "whatsapp":
      return "whatsapp";
    default:
      return "telefono";
  }
}

function limpiarValorEtiqueta(valor: string): string {
  return valor.replace(/^[*_~]+|[*_~]+$/g, "").trim();
}

/**
 * Extrae el bloque desde un mensaje completo copiado de WhatsApp.
 *
 * Sólo reconoce líneas que empiezan con las etiquetas del comprador (después
 * de viñetas y espacios). Líneas como `Precio:`, `Total:` o `Nombre del
 * producto:` se ignoran. Si aparecen `WhatsApp:` y `Teléfono:`, se usa el
 * valor de `WhatsApp:`.
 */
export function parsearDatosComprador(
  texto: string | null | undefined,
): DatosComprador {
  if (typeof texto !== "string" || !texto) {
    return { ...DATOS_COMPRADOR_VACIO };
  }

  let nombre = "";
  let apellido = "";
  let whatsapp = "";
  let telefono = "";

  for (const lineaOriginal of texto.split(/\r\n|\n|\r/)) {
    const linea = quitarControles(
      quitarHtml(lineaOriginal.normalize("NFC")),
    )
      .replace(/\s+/g, " ")
      .trim();
    if (!linea) continue;

    const coincidencia = RE_ETIQUETA_COMPRADOR.exec(quitarVineta(linea));
    if (!coincidencia) continue;

    const campo = campoDeEtiqueta(coincidencia[1]);
    const valor = limpiarValorEtiqueta(coincidencia[2]);
    if (!valor) continue;

    // Ante campos repetidos, se conserva la primera aparición con contenido.
    if (campo === "nombre" && !nombre) nombre = valor;
    if (campo === "apellido" && !apellido) apellido = valor;
    if (campo === "whatsapp" && !whatsapp) whatsapp = valor;
    if (campo === "telefono" && !telefono) telefono = valor;
  }

  return normalizarDatosComprador({
    nombre,
    apellido,
    whatsapp: whatsapp || telefono,
  });
}

/* -------------------------------------------------------------------------- */
/* Búsqueda de clientes parecidos                                             */
/* -------------------------------------------------------------------------- */

/**
 * Clave local de 10 dígitos (área + abonado) para un teléfono argentino.
 * Acepta prefijo 0, `15` insertado, `54` y `9`. Devuelve `""` si no reduce a
 * una clave local válida.
 */
function claveTelefonoLocal(telefono: string): string {
  let digitos = telefono.replace(/\D/g, "");
  if (!digitos) return "";

  if (digitos.startsWith("00")) digitos = digitos.slice(2);

  if (digitos.startsWith("54")) {
    digitos = digitos.slice(2);
    if (digitos.startsWith("9")) digitos = digitos.slice(1);
  }

  digitos = digitos.replace(/^0+/, "");
  if (digitos.startsWith("9") && digitos.length === 11) {
    digitos = digitos.slice(1);
  }

  // "11 15 5555 0101" → "11 5555 0101": el 15 va entre área y abonado.
  if (digitos.length === 12) {
    for (const posicion of [2, 3, 4]) {
      if (digitos.slice(posicion, posicion + 2) === "15") {
        digitos = `${digitos.slice(0, posicion)}${digitos.slice(posicion + 2)}`;
        break;
      }
    }
  }

  return digitos.length === 10 ? digitos : "";
}

/**
 * Teléfono canónico (`549…`) para comparar clientes. Para teléfonos locales
 * de 10 dígitos arma la clave `549` + área + abonado, de modo que
 * `11 5555-0101`, `011 5555-0101`, `+54 9 11 5555-0101` y `+54 11 5555-0101`
 * coincidan. Los formatos que no se reducen a esa clave usan `whatsappPhone`.
 */
export function normalizarTelefonoComprador(
  telefono: string | null | undefined,
): string {
  const limpio = limpiarTexto(telefono);
  const local = claveTelefonoLocal(limpio);
  if (local) return `549${local}`;
  return whatsappPhone(limpio);
}

/**
 * Normaliza un nombre para comparar: minúsculas, sin acentos, sin HTML y con
 * los espacios colapsados. No se usa para mostrar.
 */
export function normalizarNombrePersona(
  valor: string | null | undefined,
): string {
  return limpiarTexto(valor)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Busca clientes parecidos a los datos del comprador.
 *
 * Compara el WhatsApp normalizado y el nombre completo normalizado. Primero
 * devuelve a quienes coinciden por teléfono (en el orden original) y después a
 * quienes coinciden sólo por nombre. Cada cliente aparece una sola vez con
 * todos sus motivos. No modifica la lista recibida.
 */
export function buscarClientesSimilares<T extends ClienteBuscable>(
  clientes: readonly T[],
  datos: Partial<DatosComprador> | null | undefined,
): Array<CoincidenciaCliente<T>> {
  const limpio = normalizarDatosComprador(datos);
  const telefonoBuscado = normalizarTelefonoComprador(limpio.whatsapp);
  const nombreBuscado = normalizarNombrePersona(
    nombreCompletoComprador(limpio),
  );

  if (!telefonoBuscado && !nombreBuscado) return [];

  const porTelefono: Array<CoincidenciaCliente<T>> = [];
  const porNombre: Array<CoincidenciaCliente<T>> = [];

  for (const cliente of clientes) {
    const coincideTelefono =
      telefonoBuscado !== "" &&
      normalizarTelefonoComprador(cliente.telefono) === telefonoBuscado;
    const coincideNombre =
      nombreBuscado !== "" &&
      normalizarNombrePersona(cliente.nombre) === nombreBuscado;

    if (!coincideTelefono && !coincideNombre) continue;

    const motivos: MotivoCoincidencia[] = [];
    if (coincideTelefono) motivos.push("telefono");
    if (coincideNombre) motivos.push("nombre");

    const coincidencia: CoincidenciaCliente<T> = { cliente, motivos };
    if (coincideTelefono) porTelefono.push(coincidencia);
    else porNombre.push(coincidencia);
  }

  return [...porTelefono, ...porNombre];
}

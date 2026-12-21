/**
 * Extractor de un mensaje de WhatsApp pegado por la vendedora.
 *
 * Complementa a `comprador.ts` (que ya extrae Nombre/Apellido/WhatsApp de
 * líneas etiquetadas) con la detección de las líneas de productos/cantidades
 * que la clienta escribe a mano o que vienen en la consulta del catálogo:
 *
 *   • 2 × Aritos — $ 20.000
 *   3 remeras negras x 3
 *   2 unidades de Collar dorado
 *
 * Es puro (sin React/Next/Supabase) y nunca lanza: lo que no reconoce se
 * ignora. El vendedor ve los productos detectados, los edita y recién ahí
 * toca "Aplicar productos al pedido".
 */

import {
  normalizarNombrePersona,
  parsearDatosComprador,
  type DatosComprador,
} from "./comprador.ts";
import {
  MAX_CANTIDAD_PRECARGA,
  MAX_ITEMS_PRECARGA,
} from "./ventaPrecarga.ts";

export interface ProductoDetectadoWhatsApp {
  /**
   * Nombre tal como aparece en el mensaje + cantidad. Límite vigente: no hay
   * variante de color estructurada; `productos.variantes` no viaja en el texto
   * ni en `?items=`, y dos líneas del mismo producto con distinto color se
   * emparejan al mismo producto y suman cantidad.
   */
  nombre: string;
  cantidad: number;
}

export interface MensajeVentaWhatsApp {
  comprador: DatosComprador;
  productos: ProductoDetectadoWhatsApp[];
}

export interface ProductoDetectadoEmparejado {
  productoId: string;
  nombre: string;
  cantidad: number;
}

export interface ResultadoEmparejarDetectados {
  /** Detectados que coincidieron con un producto del catálogo (sumados por id). */
  coincidencias: ProductoDetectadoEmparejado[];
  /** Detectados sin coincidencia: se muestran para avisar, no se aplican. */
  sinCoincidencia: ProductoDetectadoWhatsApp[];
}

const RE_ETIQUETA_CLIENTE =
  /^(?:datos\s+del\s+comprador|nombres?|apellidos?|whats\s*app|wsp|wpp|tel[eé]fono|tel|cel(?:ular)?|phone|m[oó]vil|contacto|cliente|n[uú]mero|nro\.?)\b/i;

const RE_LINEA_META =
  /^(?:total|subtotal|precio|modalidad|mi\s+consulta|consulta|link\s+de|para\s+cargar|pedido|hola\b|buenas\b|buenos\s+d[ií]as|buenas\s+tardes|buenas\s+noches|quiero|queria|quería|necesito|me\s+interesa|me\s+pasás|me\s+pasas)/i;

const RE_URL = /(?:https?:\/\/|www\.|wa\.me\/|api\.whatsapp\.com)/i;

const RE_VINETA = /^[\s•·▪▫◦‣∙●○■□▶►▸▹✓✔☑➤➢›»✦★◆◇\-–—]+/u;
const RE_EMOJI_INICIAL =
  /^[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\uFE0F\u200D]+/u;
const RE_NUMERACION = /^(?:\d{1,2}[.)]|\[\d+\])\s+/;

/** `2 × Aritos…`, `3x Remera negra…` (cantidad primero). */
const RE_CANTIDAD_PRIMERO = /^(\d{1,3})\s*(?:x|×)\s*(.+)$/i;
/** `Aritos x2`, `Remera negra x 3 unid.` (cantidad al final). */
const RE_CANTIDAD_FINAL = /^(.+?)\s*(?:x|×)\s*(\d{1,3})\s*(?:unid(?:ades)?\.?)?$/i;
/** `2 unidades de Collar`, `3 unid Aritos`. */
const RE_UNIDADES =
  /^(\d{1,3})\s*(?:unid(?:ades)?\.?|u\.|pcs\.?|piezas?)\s+(?:de\s+)?(.+)$/i;
/** `3 Remeras negras` (cantidad + espacio + nombre, sin x). */
const RE_CANTIDAD_ESPACIO = /^(\d{1,3})\s+(.+)$/;

function limpiarLinea(cruda: string): string {
  let linea = cruda.replace(/\u00a0/g, " ").trim();
  for (let vuelta = 0; vuelta < 4; vuelta += 1) {
    const antes = linea;
    linea = linea.replace(/^>\s*/, "");
    linea = linea.replace(RE_VINETA, "");
    linea = linea.replace(RE_EMOJI_INICIAL, "");
    linea = linea.replace(RE_NUMERACION, "");
    linea = linea.replace(/\s+/g, " ").trim();
    if (linea === antes) break;
  }
  // WhatsApp usa *negrita*, _cursiva_ y ~tachado~ alrededor del texto.
  // Además, un mensaje reenviado puede venir entre comillas.
  return linea
    .replace(/[*_~`]+/g, "")
    .replace(/^["“”'‘’«»]+|["“”'‘’«»]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Saca el precio (y el detalle de cuotas) que suele seguir al nombre. */
function limpiarNombreProducto(crudo: string): string {
  let nombre = crudo
    .replace(/\s+/g, " ")
    .trim()
    // "Blusa — $ 10.000", "Blusa - $10.000" o "Blusa — Contado $ 10.000"
    .replace(/\s*[—–-]\s*(?:contado\s+)?\$.*$/i, "")
    // "Blusa ($ 10.000)" / "Blusa (3 x $ 5.000)"
    .replace(/\s*\([^)]*\$[^)]*\)\s*$/i, "")
    // "Blusa $ 10.000"
    .replace(/\s*\$\s*[\d.,]+\s*$/i, "")
    .replace(/\s*[—–-]\s*$/g, "")
    .trim();
  // Comillas o adornos que envuelven el nombre.
  for (let vuelta = 0; vuelta < 2; vuelta += 1) {
    const antes = nombre;
    nombre = nombre
      .replace(/^["“”'‘’«»]+|["“”'‘’«»]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (nombre === antes) break;
  }
  return nombre;
}

function nombreUtil(nombre: string): boolean {
  if (nombre.length < 2 || nombre.length > 90) return false;
  if (!/[\p{L}\p{N}]/u.test(nombre)) return false;
  if (RE_ETIQUETA_CLIENTE.test(nombre)) return false;
  if (RE_LINEA_META.test(nombre)) return false;
  // Un nombre que es sólo números no es un producto.
  if (/^[\d\s.,]+$/.test(nombre)) return false;
  return true;
}

interface ParDetectado {
  nombre: string;
  cantidad: number;
}

function interpretarLinea(linea: string): ParDetectado | null {
  if (!linea || linea.length > 200) return null;
  if (RE_URL.test(linea)) return null;
  if (RE_ETIQUETA_CLIENTE.test(linea) || RE_LINEA_META.test(linea)) return null;

  let cantidad = 0;
  let nombreCrudo = "";

  const porUnidades = RE_UNIDADES.exec(linea);
  const porCantidadPrimero = porUnidades ? null : RE_CANTIDAD_PRIMERO.exec(linea);
  const porCantidadFinal =
    porUnidades || porCantidadPrimero ? null : RE_CANTIDAD_FINAL.exec(linea);
  const porCantidadEspacio =
    porUnidades || porCantidadPrimero || porCantidadFinal
      ? null
      : RE_CANTIDAD_ESPACIO.exec(linea);

  if (porUnidades) {
    cantidad = Number(porUnidades[1]);
    nombreCrudo = porUnidades[2];
  } else if (porCantidadPrimero) {
    cantidad = Number(porCantidadPrimero[1]);
    nombreCrudo = porCantidadPrimero[2];
  } else if (porCantidadFinal) {
    nombreCrudo = porCantidadFinal[1];
    cantidad = Number(porCantidadFinal[2]);
  } else if (porCantidadEspacio) {
    cantidad = Number(porCantidadEspacio[1]);
    nombreCrudo = porCantidadEspacio[2];
  } else {
    return null;
  }

  if (!Number.isFinite(cantidad) || cantidad < 1) return null;

  const nombre = limpiarNombreProducto(nombreCrudo);
  if (!nombreUtil(nombre)) return null;

  return {
    nombre: nombre.slice(0, 90),
    cantidad: Math.min(Math.trunc(cantidad), MAX_CANTIDAD_PRECARGA),
  };
}

/**
 * Extrae las líneas de producto/cantidad de un mensaje pegado.
 *
 * Reconoce `2 × Nombre`, `Nombre x2` y `2 unidades de Nombre`, además de
 * viñetas, emojis, negritas de WhatsApp y el precio que sigue al nombre.
 * Une repetidos por nombre normalizado (sin acentos ni mayúsculas) y corta a
 * `MAX_ITEMS_PRECARGA` productos distintos.
 */
export function parsearProductosWhatsApp(
  texto: string | null | undefined,
): ProductoDetectadoWhatsApp[] {
  if (typeof texto !== "string" || !texto) return [];

  const vistos = new Map<string, number>();
  const orden: string[] = [];
  const nombres = new Map<string, string>();

  for (const lineaCruda of texto.split(/\r\n|\n|\r/)) {
    const linea = limpiarLinea(lineaCruda);
    if (!linea) continue;
    const detectado = interpretarLinea(linea);
    if (!detectado) continue;

    const clave = normalizarNombrePersona(detectado.nombre);
    if (!clave) continue;

    if (vistos.has(clave)) {
      vistos.set(
        clave,
        Math.min(MAX_CANTIDAD_PRECARGA, (vistos.get(clave) ?? 0) + detectado.cantidad),
      );
      continue;
    }
    if (orden.length >= MAX_ITEMS_PRECARGA) continue;

    vistos.set(clave, detectado.cantidad);
    nombres.set(clave, detectado.nombre);
    orden.push(clave);
  }

  return orden.map((clave) => ({
    nombre: nombres.get(clave) ?? "",
    cantidad: vistos.get(clave) ?? 0,
  }));
}

/** Mensaje completo: datos del comprador (etiquetados) + productos detectados. */
export function parsearMensajeVentaWhatsApp(
  texto: string | null | undefined,
): MensajeVentaWhatsApp {
  const crudo = typeof texto === "string" ? texto : "";
  return {
    comprador: parsearDatosComprador(crudo),
    productos: parsearProductosWhatsApp(crudo),
  };
}

function claveProducto(valor: string): string {
  return normalizarNombrePersona(String(valor ?? ""));
}

/**
 * Empareja los productos detectados con el catálogo por nombre normalizado:
 * primero coincidencia exacta; si no, una coincidencia parcial inequívoca
 * (un único producto cuyo nombre contiene al detectado o viceversa).
 */
export function emparejarProductosDetectados<T extends { id: string; nombre: string }>(
  detectados: readonly ProductoDetectadoWhatsApp[],
  catalogo: readonly T[],
): ResultadoEmparejarDetectados {
  const acumulados = new Map<string, ProductoDetectadoEmparejado>();
  const sinCoincidencia: ProductoDetectadoWhatsApp[] = [];
  const porClave = new Map<string, T[]>();

  for (const producto of catalogo) {
    const clave = claveProducto(producto?.nombre);
    if (!clave) continue;
    const lista = porClave.get(clave);
    if (lista) lista.push(producto);
    else porClave.set(clave, [producto]);
  }

  for (const detectado of detectados) {
    const clave = claveProducto(detectado?.nombre);
    let candidatos: T[] = clave ? (porClave.get(clave) ?? []) : [];

    if (candidatos.length === 0 && clave.length >= 4) {
      const parciales = catalogo.filter((producto) => {
        const nombreProducto = claveProducto(producto?.nombre);
        if (!nombreProducto || nombreProducto.length < 4) return false;
        return nombreProducto.includes(clave) || clave.includes(nombreProducto);
      });
      const nombresDistintos = new Set(parciales.map((p) => claveProducto(p?.nombre)));
      if (nombresDistintos.size === 1) candidatos = parciales;
    }

    if (candidatos.length === 0) {
      if (detectado?.nombre) {
        sinCoincidencia.push({
          nombre: String(detectado.nombre),
          cantidad: Math.max(1, Math.trunc(Number(detectado.cantidad) || 1)),
        });
      }
      continue;
    }

    const producto = candidatos[0];
    const previo = acumulados.get(producto.id);
    const cantidad = Math.min(
      MAX_CANTIDAD_PRECARGA,
      (previo?.cantidad ?? 0) + Math.max(1, Math.trunc(Number(detectado.cantidad) || 1)),
    );
    acumulados.set(producto.id, {
      productoId: producto.id,
      nombre: producto.nombre,
      cantidad,
    });
  }

  return { coincidencias: Array.from(acumulados.values()), sinCoincidencia };
}

import { formatearMoneda, type Moneda } from "./monedas.ts";
import {
  bloqueDatosComprador,
  type DatosComprador,
} from "./comprador.ts";
import {
  estadoReserva,
  stockVisible,
  type MomentoReserva,
  type ReservaEncargo,
} from "./reservaEncargo.ts";

/**
 * Helpers puros del catálogo público.
 *
 * Este módulo no toca Supabase ni React: lo comparten las páginas del catálogo,
 * el panel privado (links y botones de compartir) y los tests con `node --test`.
 * Por eso no usa aliases `@/`: sólo importa helpers puros con extensión `.ts`
 * (`monedas.ts` para el formato). El normalizador de teléfono replica
 * `whatsappPhone` de `lib/format.ts` y hay un test que verifica que ambos
 * coincidan.
 *
 * Regla de oro: **nunca** se arma un link de WhatsApp sin teléfono válido ni un
 * mensaje sin el nombre del producto. Ante la duda, se devuelve `null` y la UI
 * oculta el botón.
 */

/**
 * Normaliza un teléfono argentino para `wa.me`: solo dígitos, con 54 9 y sin
 * el 0 inicial. Debe dar lo mismo que `whatsappPhone` de `lib/format.ts`.
 */
export function normalizarWhatsapp(telefono: string | null | undefined): string {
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

  return `549${digitos}`;
}

/**
 * Normaliza el WhatsApp de cobro/activación al formato internacional que
 * espera `wa.me`. Un valor vacío, sin dígitos o demasiado corto no es un
 * destinatario válido y devuelve `null`.
 */
export function normalizarWhatsappCobro(
  valor: string | null | undefined,
): string | null {
  const numero = normalizarWhatsapp(valor);
  if (numero.length < 11 || numero.length > 15) return null;
  return numero;
}

export const RUTA_CATALOGO = "/catalogo";

/** Negocio tal como lo devuelve la RPC pública. */
export interface NegocioCatalogo {
  id: string;
  nombre_negocio: string;
  slug: string;
  telefono: string | null;
  /** Foto de perfil del dueño (data URL o URL de Storage). */
  logo_url: string | null;
  /** Tema visual fijado por el negocio para su catálogo público (Fase 18). */
  tema_catalogo?: string | null;
  /** Modo día/noche por defecto del catálogo (Fase 70). */
  modo_catalogo?: "dia" | "noche" | null;
  /** Instagram configurado por la dueña (Fase 34). */
  instagram_url?: string | null;
  /** Fase 52: texto de envíos editable (default si está vacío). */
  envios_texto?: string | null;
  /** Fase 85: moneda de trabajo del negocio (sólo formato). */
  moneda?: Moneda | null;
  /** Fase 157: aviso breve y de alto contraste del catálogo público. */
  aviso_catalogo?: string | null;
  /** Fase 157: si el aviso de catálogo está activo. */
  aviso_catalogo_activo?: boolean | null;
}

/** Producto tal como lo devuelve la RPC pública (sin costos ni user_id). */
export interface VarianteCatalogo {
  color: string;
  imagen?: string | null;
}

export interface ProductoCatalogo {
  id: string;
  /** Slug legible para la URL de la ficha; puede faltar en respuestas viejas. */
  slug?: string | null;
  nombre: string;
  categoria: string | null;
  descripcion: string | null;
  /** SKU/código interno (Fase 10). Puede ser null en productos viejos. */
  codigo?: string | null;
  /** Colores disponibles y su foto opcional (Fase 17). */
  variantes?: VarianteCatalogo[];
  precio_venta: number;
  /** Fase 41: total del plan en cuotas (null = sólo contado). */
  precio_cuotas?: number | null;
  /** Fase 42: cantidad de cuotas del plan (N). null = sin plan o dato legado. */
  cantidad_cuotas?: number | null;
  /** Precio promocional (Fase 34). */
  precio_oferta?: number | null;
  /** Cuotas de una oferta relámpago vigente (sólo para transferir el plan). */
  promo_cuotas?: number | null;
  /** Monto por cuota de una oferta relámpago vigente. */
  promo_monto?: number | null;
  /** Etiquetas comerciales (Fase 34). */
  etiquetas?: string[];
  /** Guía de talles libre (Fase 34). */
  guia_talles?: string | null;
  /**
   * Fase 56: la RPC pública ya no devuelve productos ocultos; si llegan (base
   * sin migrar o datos viejos), `productosVisibles` los descarta igual.
   */
  oculto?: boolean;
  oculto_hasta?: string | null;
  /** Fase 158: semáforo de fotos (solo informativo, el filtro verde ya lo hace la RPC). */
  foto_estado?: "rojo" | "amarillo" | "verde" | null;
  /** Fase 158: timestamp de última actualización de foto (para verde automático). */
  foto_actualizada_en?: string | null;
  stock_actual: number;
  /**
   * Unidades apartadas por reservas por encargo vigentes (se calcula en el
   * cliente al aplicar las reservas locales; no viene de la RPC).
   */
  reservado?: number;
  imagen_url: string | null;
  /** Fase 62: galería de hasta 10 fotos. */
  imagenes?: string[] | null;
}

export interface CatalogoPublico {
  negocio: NegocioCatalogo;
  productos: ProductoCatalogo[];
}

export interface ProductoCatalogoDetalle {
  negocio: NegocioCatalogo;
  producto: ProductoCatalogo;
}

/** Slug aceptado en la URL: minúsculas, números y guiones simples. */
const SLUG_VALIDO = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Normaliza el slug que llega por la URL (decode + minúsculas + trim). */
export function normalizarSlug(valor: string | null | undefined): string {
  if (!valor) return "";
  try {
    return decodeURIComponent(valor).trim().toLowerCase();
  } catch {
    return valor.trim().toLowerCase();
  }
}

/** ¿Es un slug con forma válida? (evita pegarle a la base por URLs basura). */
export function esSlugValido(slug: string | null | undefined): boolean {
  const normalizado = normalizarSlug(slug);
  return normalizado.length > 0 && normalizado.length <= 80 && SLUG_VALIDO.test(normalizado);
}

/**
 * `/catalogo/<slug>` con `?ref=` opcional.
 *
 * El ref se conserva en cualquier link interno que vuelva al inicio del
 * catálogo: si la clienta llegó por el link de una vendedora, esa atribución
 * no puede perderse al navegar. El canónico (SEO/metadata) sigue llamando sin
 * `referido`.
 */
export function urlCatalogo(
  slug: string,
  referido?: string | null,
): string {
  const base = `${RUTA_CATALOGO}/${encodeURIComponent(normalizarSlug(slug))}`;
  const ref = normalizarReferido(referido);
  return ref ? `${base}?ref=${encodeURIComponent(ref)}` : base;
}

/** `/catalogo/<slug>?ocasion=<id>` para ver todas las opciones de una fecha. */
export function urlOcasionCatalogo(
  slug: string,
  ocasionId: string,
  referido?: string | null,
): string {
  const id = String(ocasionId ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 40);
  const base = urlCatalogo(slug);
  const params = new URLSearchParams();
  if (id) params.set("ocasion", id);
  const ref = normalizarReferido(referido);
  if (ref) params.set("ref", ref);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

/**
 * Intención del enlace de una ficha:
 * - `cliente`: ficha pública limpia (copiar/compartir con la clienta).
 * - `vendedora`: la misma ficha con `vender=1` para que la dueña/equipo vea
 *   el banner y abra Nueva venta con el producto precargado.
 */
export type ModoEnlaceProducto = "cliente" | "vendedora";

/**
 * Único constructor del enlace de una ficha de producto según la intención.
 *
 * Conserva `?ref=` en los dos modos. En `vendedora` agrega `vender=1` sin
 * duplicarlo. Los mensajes de compra/consulta que necesitan que la dueña pueda
 * cargar la venta deben usar este modo, nunca pegar `vender=1` a mano.
 */
export function urlProductoModo(
  slug: string,
  productoSlug: string,
  referido: string | null | undefined,
  modo: ModoEnlaceProducto = "cliente",
): string {
  const base = `${urlCatalogo(slug)}/${encodeURIComponent(productoSlug)}`;
  const ref = normalizarReferido(referido);
  const partes: string[] = [];
  if (ref) partes.push(`ref=${encodeURIComponent(ref)}`);
  if (modo === "vendedora") partes.push("vender=1");
  return partes.length > 0 ? `${base}?${partes.join("&")}` : base;
}

/**
 * `/catalogo/<slug>/<productoId>` (canónico, con `?ref=` opcional).
 *
 * Para un enlace con intención de venta usar `urlProductoModo(..., "vendedora")`.
 */
export function urlProducto(
  slug: string,
  productoSlug: string,
  referido?: string | null,
): string {
  return urlProductoModo(slug, productoSlug, referido, "cliente");
}

/**
 * URL pública para **compartir o copiar** la ficha de un producto (P5c).
 *
 * Nunca agrega `?vender=1`: comparte la ficha limpia, con `?ref=` sólo si
 * corresponde. El mensaje de compra usa `urlProductoModo(..., "vendedora")`
 * a propósito (así la dueña ve el banner de venta al abrirlo).
 */
export function urlCompartirProducto(
  slug: string,
  productoSlug: string,
  referido?: string | null,
): string {
  return urlProductoModo(slug, productoSlug, referido, "cliente");
}

/** ¿El enlace público es una ficha de producto abierta con intención de venta? */
export function esEnlaceProductoVendedora(url: string): boolean {
  const valor = String(url ?? "").trim();
  return (
    /(?:^|\/)catalogo\//i.test(valor) &&
    /[?&]vender=1(?:&|$)/.test(valor)
  );
}

/**
 * URL pública de un combo (F2): `/catalogo/<slug>?combo=<combo-slug>`.
 *
 * Nunca agrega `vender=1`; conserva `?ref=` si corresponde. La vidriera abre
 * el modal del combo al montar cuando recibe `?combo=`.
 */
export function urlCombo(
  slug: string,
  comboSlug: string | null | undefined,
  referido?: string | null,
): string {
  const base = urlCatalogo(slug);
  const params = new URLSearchParams();
  const combo = String(comboSlug ?? "").trim();
  const ref = normalizarReferido(referido);
  if (combo) params.set("combo", combo);
  if (ref) params.set("ref", ref);
  const consulta = params.toString();
  return consulta ? `${base}?${consulta}` : base;
}

/**
 * Link directo para cargar la venta (B3): `/ventas/nueva?...`.
 *
 * - Un producto: `producto_id` (+ `cantidad` si es > 1).
 * - Varios: `items=<id>:<qty>,…` (máximo 20, UUIDs y cantidades 1..99).
 * - Conserva `?ref=` (atribución) y agrega `cuotas`/`monto` si vienen juntos.
 * - Nunca agrega `vender=1`.
 */
export function urlVenta(opciones: {
  productoId?: string | null;
  items?: ReadonlyArray<{ productoId: string; cantidad: number }>;
  referido?: string | null;
  cuotas?: number | null;
  monto?: number | null;
  promo?: boolean;
  promoCuotas?: number | null;
  promoMonto?: number | null;
}): string {
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const items = (opciones.items ?? [])
    .map((item) => ({
      productoId: String(item.productoId ?? "").trim(),
      cantidad: Math.trunc(Number(item.cantidad)),
    }))
    .filter(
      (item) =>
        uuid.test(item.productoId) &&
        Number.isInteger(item.cantidad) &&
        item.cantidad >= 1 &&
        item.cantidad <= 99,
    )
    .slice(0, 20);

  const params = new URLSearchParams();

  if (items.length > 1) {
    params.set(
      "items",
      items.map((item) => `${item.productoId}:${item.cantidad}`).join(","),
    );
  } else if (items.length === 1) {
    params.set("producto_id", items[0].productoId);
    if (items[0].cantidad > 1) {
      params.set("cantidad", String(items[0].cantidad));
    }
  } else {
    const producto = String(opciones.productoId ?? "").trim();
    if (uuid.test(producto)) params.set("producto_id", producto);
  }

  const ref = normalizarReferido(opciones.referido);
  if (ref) params.set("ref", ref);

  if (opciones.promo === true) params.set("promo", "1");

  const promoCuotas = Math.trunc(Number(opciones.promoCuotas));
  const promoMonto = Number(opciones.promoMonto);
  if (
    Number.isInteger(promoCuotas) &&
    promoCuotas >= 1 &&
    promoCuotas <= 48 &&
    Number.isFinite(promoMonto) &&
    promoMonto > 0
  ) {
    params.set("promo_cuotas", String(promoCuotas));
    params.set("promo_monto", String(Math.round(promoMonto * 100) / 100));
  }

  const cuotas = Math.trunc(Number(opciones.cuotas));
  const monto = Number(opciones.monto);
  if (
    Number.isInteger(cuotas) &&
    cuotas >= 1 &&
    cuotas <= 48 &&
    Number.isFinite(monto) &&
    monto > 0
  ) {
    params.set("cuotas", String(cuotas));
    params.set("monto", String(Math.round(monto)));
  }

  const consulta = params.toString();
  return `/ventas/nueva${consulta ? `?${consulta}` : ""}`;
}

/**
 * Enlace "Para cargar la venta" de una consulta de WhatsApp.
 *
 * - Un solo producto sin plan acordado → ficha pública con `vender=1`: el
 *   vendedor ve primero la ficha/revisión del producto y recién desde el banner
 *   abre `/ventas/nueva`. La ruta interna nunca viaja a la clienta.
 * - Varios ítems → `/catalogo/<slug>?items=…&vender=1`: la vidriera pública
 *   muestra primero los productos del pedido y desde su barra se abre la app
 *   de ventas. Conserva `ref`, cantidades, plan y promo, sin PII en la URL.
 * - Si tras validar queda un único ítem (porque el resto eran inválidos), se
 *   mantiene el fallback de siempre de `urlVenta` para no romper enlaces.
 */
export function urlCargaVenta(opciones: {
  negocioSlug: string;
  items: ReadonlyArray<{
    productoId: string;
    productoSlug?: string | null;
    cantidad: number;
  }>;
  referido?: string | null;
  promo?: boolean;
  promoCuotas?: number | null;
  promoMonto?: number | null;
  cuotas?: number | null;
  monto?: number | null;
}): string | null {
  const items = (opciones.items ?? []).filter(
    (item) =>
      item.cantidad > 0 && String(item.productoId ?? "").trim() !== "",
  );
  if (items.length === 0) return null;

  const cuotas = Math.trunc(Number(opciones.cuotas));
  const monto = Number(opciones.monto);
  const conPlan =
    Number.isInteger(cuotas) &&
    cuotas >= 1 &&
    cuotas <= 48 &&
    Number.isFinite(monto) &&
    monto > 0;

  if (items.length === 1) {
    const item = items[0];
    const slug =
      String(item.productoSlug ?? "").trim() ||
      String(item.productoId ?? "").trim();
    const base = urlProductoModo(
      opciones.negocioSlug,
      slug,
      opciones.referido,
      "vendedora",
    );
    const extra = new URLSearchParams();
    if (item.cantidad > 1) extra.set("cantidad", String(item.cantidad));
    if (!conPlan) {
      const consultaExtra = extra.toString();
      return consultaExtra
        ? `${base}${base.includes("?") ? "&" : "?"}${consultaExtra}`
        : base;
    }
    // El plan acordado viaja a la ficha y el banner lo reenvía a /ventas/nueva.
    extra.set("cuotas", String(cuotas));
    extra.set("monto", String(Math.round(monto)));
    return `${base}${base.includes("?") ? "&" : "?"}${extra.toString()}`;
  }

  const urlInterna = urlVenta({
    items: items.map((item) => ({
      productoId: item.productoId,
      cantidad: item.cantidad,
    })),
    referido: opciones.referido,
    promo: opciones.promo,
    promoCuotas: opciones.promoCuotas,
    promoMonto: opciones.promoMonto,
    cuotas: opciones.cuotas,
    monto: opciones.monto,
  });

  // Reutilizamos la validación y el armado de parámetros de `urlVenta` (no se
  // modifica): si quedan varios ítems válidos, su query se muda a la vidriera
  // pública con `vender=1`. El resultado interno sigue siendo el mismo.
  const separador = urlInterna.indexOf("?");
  if (separador < 0) return urlInterna;
  const query = new URLSearchParams(urlInterna.slice(separador + 1));
  const itemsVenta = query.get("items");
  if (!itemsVenta) return urlInterna;
  query.delete("items");

  const params = new URLSearchParams();
  params.set("items", itemsVenta);
  params.set("vender", "1");
  for (const [clave, valor] of query) params.append(clave, valor);

  return `${urlCatalogo(opciones.negocioSlug)}?${params.toString()}`;
}

/** ¿El segmento de producto es un UUID viejo (para redirigir a su slug)? */export function esUuidProducto(valor: string | null | undefined): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    (valor ?? "").trim(),
  );
}

/**
 * Limpia el `ref` de la URL (nombre de quien recomienda).
 *
 * Es texto libre que se muestra en el mensaje de WhatsApp: se recorta, se
 * colapsan espacios, se quitan saltos/etiquetas y se limita a 60 caracteres.
 * Nunca se evalúa ni se usa como URL.
 */
export function normalizarReferido(
  valor: string | null | undefined,
): string | null {
  let texto = (valor ?? "").trim();
  if (!texto) return null;
  try {
    texto = decodeURIComponent(texto);
  } catch {
    /* se usa tal cual */
  }
  texto = texto
    .replace(/[\u0000-\u001f\u007f<>"']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return texto || null;
}

/**
 * Convierte una ruta interna en URL absoluta para compartir.
 * `origen` se toma de `window.location.origin` en el cliente.
 */
export function urlAbsoluta(ruta: string, origen: string): string {
  const base = (origen ?? "").replace(/\/+$/, "");
  const limpia = ruta.startsWith("/") ? ruta : `/${ruta}`;
  return `${base}${limpia}`;
}

/** Mensaje exacto pedido para "Comprar" en un producto. */
export function mensajeProducto(nombreProducto: string): string {
  return `¡Hola! Vi el producto ${nombreProducto.trim()} en tu catálogo y me interesa.`;
}

/**
 * Mensaje con atribución: la clienta llegó por el link de una revendedora.
 * El nombre queda visible para que la dueña sepa a quién asignar la comisión.
 */
export function mensajeProductoConReferido(
  nombreProducto: string,
  referido: string,
): string {
  const nombre = nombreProducto.trim();
  const quien = referido.trim();
  return `¡Hola! Vi el producto ${nombre} en tu catálogo y me interesa. Me lo recomendó ${quien}.`;
}

/** Mensaje para el botón general del encabezado. */
export function mensajeCatalogo(nombreNegocio?: string | null): string {
  const negocio = nombreNegocio?.trim();
  return negocio
    ? `¡Hola! Vi tu catálogo de ${negocio} y quería consultarte.`
    : "¡Hola! Vi tu catálogo y quería consultarte.";
}

/** Link de `wa.me` con destinatario y texto. `null` si no hay teléfono. */
export function linkWhatsapp(
  telefono: string | null | undefined,
  mensaje: string,
): string | null {
  const numero = normalizarWhatsapp(telefono);
  if (!numero) return null;
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensaje.trim())}`;
}

/** "Comprar" de un producto del catálogo (con `ref` opcional). */
export function linkWhatsappProducto(
  telefono: string | null | undefined,
  nombreProducto: string,
  referido?: string | null,
): string | null {
  const ref = normalizarReferido(referido);
  return linkWhatsapp(
    telefono,
    ref
      ? mensajeProductoConReferido(nombreProducto, ref)
      : mensajeProducto(nombreProducto),
  );
}

/** Botón general "Contactar por WhatsApp" del encabezado. */
export function linkWhatsappNegocio(
  telefono: string | null | undefined,
  nombreNegocio?: string | null,
): string | null {
  return linkWhatsapp(telefono, mensajeCatalogo(nombreNegocio));
}

/**
 * Compartir un link SIN destinatario fijo: WhatsApp abre la lista de contactos.
 * Es lo que usa la dueña/revendedora para mandarle el catálogo a una clienta.
 */
export function linkWhatsappCompartir(texto: string): string {
  return `https://wa.me/?text=${encodeURIComponent(texto.trim())}`;
}

/* -------------------------------------------------------------------------- */
/* Identidad de la vendedora y destino del WhatsApp (Fase 51 / E1-E2)         */
/* -------------------------------------------------------------------------- */

/**
 * Nombre visible de la vendedora: recorta, colapsa espacios y quita
 * caracteres de control/HTML. Nunca se interpreta como markup.
 */
export function limpiarNombreVendedor(
  valor: string | null | undefined,
): string | null {
  const texto = String(valor ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return texto || null;
}

/**
 * ¿Qué cuenta debe recibir el WhatsApp del catálogo?
 *
 * Regla única: la vendedora del `?ref=` si tiene teléfono; si no, el negocio;
 * si no hay ninguno, `null` (la UI ofrece copiar el mensaje a mano).
 */
export interface DestinoWhatsapp {
  /** Teléfono ya normalizado para `wa.me`. */
  telefono: string;
  /** Nombre a saludar/mostrar (saneado). */
  nombre: string | null;
  origen: "vendedora" | "negocio";
}

export function destinoWhatsapp(
  negocio: { telefono?: string | null; nombre_negocio?: string | null },
  vendedor?: { telefono?: string | null; nombre?: string | null } | null,
): DestinoWhatsapp | null {
  const telefonoVendedora = normalizarWhatsapp(vendedor?.telefono);
  if (telefonoVendedora) {
    return {
      telefono: telefonoVendedora,
      nombre: limpiarNombreVendedor(vendedor?.nombre),
      origen: "vendedora",
    };
  }

  const telefonoNegocio = normalizarWhatsapp(negocio?.telefono);
  if (telefonoNegocio) {
    return {
      telefono: telefonoNegocio,
      nombre: limpiarNombreVendedor(negocio?.nombre_negocio),
      origen: "negocio",
    };
  }

  return null;
}

/**
 * `?ref=` que debe llevar un link compartido desde el panel.
 *
 * Revendedoras y empleadas comparten con su propio uuid (atribución de
 * contacto); la dueña no necesita atribuirse a sí misma.
 */
export function referidoParaCompartir(
  rol: string | null | undefined,
  userId: string | null | undefined,
): string | null {
  const id = String(userId ?? "").trim();
  if (!id) return null;
  if (rol === "revendedor" || rol === "empleado") return id;
  return null;
}

/**
 * ¿El rol se muestra públicamente como vendedor del catálogo?
 *
 * Sólo la revendedora atiende y cobra: las empleadas rotan y no comisionan, así
 * que su link manda al negocio y no expone su nombre (Fase 54).
 */
export function esVendedorPublico(rol: string | null | undefined): boolean {
  return rol === "revendedor";
}

/**
 * Referencia interna para el negocio: nombre de la empleada que compartió el
 * link. Se agrega al mensaje ("Link de: …") pero no se muestra como vendedora.
 */
export function referenciaInternaDe(
  rol: string | null | undefined,
  nombre: string | null | undefined,
): string | null {
  const limpio = limpiarNombreVendedor(nombre);
  if (!limpio) return null;
  return esVendedorPublico(rol) ? null : limpio;
}

/* -------------------------------------------------------------------------- */
/* Texto de envíos y atribución visible (Fase 52 / F1)                        */
/* -------------------------------------------------------------------------- */

/** Texto de envíos por defecto cuando el negocio no cargó uno. */
export const ENVIOS_TEXTO_DEFAULT =
  "Envíos a domicilio en zona de Alta Gracia";

const UUID_REF =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ¿El valor tiene forma de UUID? */
export function esUuid(valor: string | null | undefined): boolean {
  return UUID_REF.test((valor ?? "").trim());
}

/**
 * Texto de envíos que se muestra en la ficha pública.
 *
 * Usa el del negocio (saneado y recortado a 120) o el default cuando está
 * vacío/NULL. Nunca queda una línea vacía en la ficha.
 */
export function textoEnvios(
  negocio?: { envios_texto?: string | null } | null,
): string {
  const limpio = String(negocio?.envios_texto ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return limpio || ENVIOS_TEXTO_DEFAULT;
}

/**
 * Nombre visible para "Te recomendó…".
 *
 * - Si el servidor resolvió a la vendedora, se usa ese nombre.
 * - Si el `?ref=` es un UUID sin nombre resuelto, devuelve `null` (nunca se
 *   muestra un UUID crudo).
 * - Si el `ref` es texto libre, se muestra saneado.
 */
export function textoRecomendado(
  referido: string | null | undefined,
  vendedorNombre?: string | null,
): string | null {
  const nombre = limpiarNombreVendedor(vendedorNombre);
  if (nombre) return nombre;

  const ref = normalizarReferido(referido);
  if (!ref) return null;
  return esUuid(ref) ? null : ref;
}


/**
 * Texto para compartir un producto desde la app privada.
 *
 * Fase 42: si el producto tiene plan en cuotas, el mensaje muestra los dos
 * precios con el formato `N x $M`. Sin plan, el texto queda idéntico al de
 * siempre. `resumenCuotas` llega ya formateado (`preciosProducto().resumenCuotas`).
 */
export function mensajeCompartirProducto(
  nombreProducto: string,
  precio: number,
  url: string,
  resumenCuotas?: string | null,
  moneda: Moneda | null | undefined = "ARS",
): string {
  const cuotasTxt = (resumenCuotas ?? "").trim();
  const detalle = cuotasTxt
    ? `Contado ${precioCatalogo(precio, moneda)} · en cuotas ${cuotasTxt}`
    : precioCatalogo(precio, moneda);
  return `¡Hola! Mirá este producto en mi catálogo: ${nombreProducto.trim()} - ${detalle}. Link: ${url.trim()}`;
}

/**
 * Mensaje de compra del catálogo público (Fase 10).
 *
 * Formato: nombre + SKU + precio. **No incluye el link** del catálogo: la
 * consulta que recibe el comercio queda limpia (sólo el producto y el precio).
 * Si vino `?ref=`, agrega la atribución al final. Si el producto no tiene SKU,
 * se omite el paréntesis.
 *
 * Fase 42: con plan en cuotas, el precio se reemplaza por
 * `Contado $X · en cuotas 3 x $5.000.` (el resumen llega ya formateado).
 */
export function mensajeCompraProducto(
  nombreProducto: string,
  codigo: string | null | undefined,
  precio: number,
  urlPublica: string,
  referido?: string | null,
  color?: string | null,
  vendedorNombre?: string | null,
  resumenCuotas?: string | null,
  referenciaInterna?: string | null,
  /** @deprecated La ruta interna /ventas/nueva no se expone en WhatsApp. */
  _urlVentaLink?: string | null,
  moneda: Moneda | null | undefined = "ARS",
  comprador?: Partial<DatosComprador> | null,
): string {
  const nombre = nombreProducto.trim();
  const sku = (codigo ?? "").trim();
  const ref = normalizarReferido(referido);
  const colorLimpio = (color ?? "").trim();
  const conSku = sku ? `${nombre} (${sku})` : nombre;

  // Sin plan en cuotas: "Precio: $X." (texto histórico, no cambia).
  // Con plan: contado + resumen N x $M.
  const cuotasTxt = (resumenCuotas ?? "").trim();
  const bloquePrecio = cuotasTxt
    ? `Contado ${precioCatalogo(precio, moneda)} · en cuotas ${cuotasTxt}.`
    : `Precio: ${precioCatalogo(precio, moneda)}.`;

  const base = colorLimpio
    ? `¡Hola! Quiero comprar ${nombre} en color ${colorLimpio}${sku ? ` (${sku})` : ""}. ${bloquePrecio}`
    : `¡Hola! Vi este producto en tu catálogo y me interesa: ${conSku}. ${bloquePrecio}`;
  const saludo = vendedorNombre?.trim()
    ? `¡Hola ${vendedorNombre.trim()}!`
    : "¡Hola!";
  const mensaje = base.replace(/^¡Hola! /, `${saludo} `);
  const atribuido = ref ? `${mensaje} Me lo recomendó ${ref}.` : mensaje;

  // Fase 54: referencia interna para el negocio (link compartido por empleada).
  const interna = limpiarNombreVendedor(referenciaInterna);
  const conInterna = interna ? `${atribuido} Link de: ${interna}.` : atribuido;

  const bloqueComprador = bloqueDatosComprador(comprador);
  const conComprador = bloqueComprador
    ? `${conInterna}\n\n${bloqueComprador}`
    : conInterna;

  // Fase 119: para que la dueña/revendedora pueda volver a cargar la venta,
  // el mensaje lleva la ficha pública con `vender=1` (nunca la ruta interna
  // `/ventas/nueva`). El banner de la ficha resuelve sesión y abre Nueva venta.
  const urlCarga = String(urlPublica ?? "").trim();
  if (!esEnlaceProductoVendedora(urlCarga)) return conComprador;

  return `${conComprador}\n\nPara cargar la venta: ${urlCarga}`;
}

/** Link de WhatsApp para cerrar la compra desde la ficha pública. */
export function linkWhatsappCompraProducto(
  telefono: string | null | undefined,
  nombreProducto: string,
  codigo: string | null | undefined,
  precio: number,
  url: string,
  referido?: string | null,
  color?: string | null,
  vendedorNombre?: string | null,
  resumenCuotas?: string | null,
  referenciaInterna?: string | null,
  urlVentaLink?: string | null,
  comprador?: Partial<DatosComprador> | null,
): string | null {
  return linkWhatsapp(
    telefono,
    mensajeCompraProducto(
      nombreProducto,
      codigo,
      precio,
      url,
      referido,
      color,
      vendedorNombre,
      resumenCuotas,
      referenciaInterna,
      urlVentaLink,
      undefined,
      comprador,
    ),
  );
}

/** Texto para compartir el catálogo completo desde la app privada. */
export function mensajeCompartirCatalogo(
  nombreNegocio: string | null | undefined,
  url: string,
): string {
  const negocio = nombreNegocio?.trim();
  return negocio
    ? `¡Hola! Te comparto el catálogo de ${negocio}:\n${url}`
    : `¡Hola! Te comparto mi catálogo:\n${url}`;
}

/** Etiquetas comerciales válidas (se guardan como texto en JSON). */
export const ETIQUETAS_PRODUCTO = [
  "nuevo",
  "oferta",
  "temporada",
  "mas_vendido",
] as const;

export type EtiquetaProducto = (typeof ETIQUETAS_PRODUCTO)[number];

/** Etiqueta libre: minúsculas, sin HTML, espacios simples y tope de 32. */
export function normalizarEtiquetaComercial(valor: unknown): string | null {
  const limpia = String(valor ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (limpia.length < 2 || limpia.length > 32) return null;
  if (limpia === "nueva temporada") return "temporada";
  if (limpia.includes("vendido")) return "mas_vendido";
  return limpia;
}

/** Agrega una etiqueta libre sin duplicar ni perder las existentes. */
export function agregarEtiquetaComercial(
  actuales: readonly string[],
  nueva: unknown,
): string[] {
  const limpia = normalizarEtiquetaComercial(nueva);
  if (!limpia || actuales.includes(limpia)) return [...actuales];
  return [...actuales, limpia];
}

export function normalizarEtiquetas(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  const vistas = new Set<string>();
  const etiquetas: string[] = [];
  for (const item of valor) {
    const etiqueta = normalizarEtiquetaComercial(item);
    if (etiqueta && !vistas.has(etiqueta)) {
      vistas.add(etiqueta);
      etiquetas.push(etiqueta);
    }
  }
  return etiquetas;
}

/** Valida y limpia el JSON de variantes que llega de Supabase. */
export function normalizarVariantes(valor: unknown): VarianteCatalogo[] {
  if (!Array.isArray(valor)) return [];

  const vistas = new Set<string>();
  const variantes: VarianteCatalogo[] = [];

  for (const item of valor) {
    if (variantes.length >= 12) break;
    if (typeof item !== "object" || item === null) continue;

    const fila = item as Record<string, unknown>;
    const color = typeof fila.color === "string" ? fila.color.trim() : "";
    if (!color || color.length > 40) continue;

    const clave = color.toLowerCase();
    if (vistas.has(clave)) continue;
    vistas.add(clave);

    const imagen =
      typeof fila.imagen === "string" &&
      /^(https?:\/\/|data:image\/(?:png|jpe?g|webp|gif);base64,)/i.test(
        fila.imagen.trim(),
      ) &&
      fila.imagen.trim().length <= 500_000
        ? fila.imagen.trim()
        : null;

    variantes.push({ color, imagen });
  }

  return variantes;
}

/** Descripción para la ficha pública: la cargada o un fallback honesto. */
export function descripcionProducto(producto: ProductoCatalogo): string {
  const propia = producto.descripcion?.trim();
  if (propia) return propia;

  const categoria = categoriaVisible(producto.categoria);
  if (categoria) {
    return `Un producto de ${categoria} de la colección. Consultanos por talles, colores y disponibilidad.`;
  }
  return "Consultanos por talles, colores y disponibilidad.";
}

/** Iniciales para el logo cuando el negocio no cargó una foto. */
export function inicialesNegocio(nombre: string | null | undefined): string {
  const palabras = (nombre ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  if (palabras.length === 0) return "PM";
  return palabras.map((palabra) => palabra.charAt(0).toUpperCase()).join("");
}

/** Aviso de stock bajo: solo 1 o 2 unidades (0 = agotado, >2 = nada). */
export function etiquetaDisponibilidad(stock: number): string | null {
  const unidades = Number.isFinite(stock) ? Math.max(0, Math.trunc(stock)) : 0;
  if (unidades === 0) return "Agotado";
  if (unidades === 1) return "¡Última unidad!";
  if (unidades === 2) return "¡Últimas 2 unidades!";
  return null;
}

/** Categorías cargadas, únicas y ordenadas alfabéticamente (sin vacías). */
/** Categorías de relleno que no aportan valor a la vidriera pública. */
const CATEGORIAS_GENERICAS = new Set([
  "autos",
  "camping",
  "electro",
  "electronica",
  "general",
]);

/**
 * Categoría visible en la vidriera. Las categorías de relleno se agrupan en
 * "Otros" para que no ensucien los filtros; las vacías se descartan.
 */
export function categoriaVisible(
  categoria: string | null | undefined,
): string {
  const limpia = (categoria ?? "").trim();
  if (!limpia) return "";
  const clave = normalizarBusqueda(limpia);
  return CATEGORIAS_GENERICAS.has(clave) ? "Otros" : limpia;
}

/** Orden estable: categoría A-Z y, dentro de ella, nombre A-Z. */
export function compararCategoriaNombre(
  a: { categoria?: string | null; nombre: string },
  b: { categoria?: string | null; nombre: string },
): number {
  const porCategoria = categoriaVisible(a.categoria).localeCompare(
    categoriaVisible(b.categoria),
    "es",
    { sensitivity: "base" },
  );
  if (porCategoria !== 0) return porCategoria;
  return a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" });
}

/** Copia ordenada por categoría y nombre, sin mutar la lista original. */
export function ordenarProductosCatalogo<
  T extends { categoria?: string | null; nombre: string },
>(productos: readonly T[]): T[] {
  return [...productos].sort(compararCategoriaNombre);
}

/** Categorías cargadas, únicas y ordenadas alfabéticamente (sin vacías). */
export function categoriasCatalogo(
  productos: readonly ProductoCatalogo[],
): string[] {
  const vistas = new Map<string, string>();
  for (const producto of productos) {
    const categoria = categoriaVisible(producto.categoria);
    if (!categoria) continue;
    const clave = normalizarBusqueda(categoria);
    if (!vistas.has(clave)) vistas.set(clave, categoria);
  }
  return Array.from(vistas.values()).sort((a, b) =>
    a.localeCompare(b, "es", { sensitivity: "base" }),
  );
}

/**
 * Filtra la vidriera por categoría. `null`, "" o "Todas" devuelven todo.
 * La comparación agrupa las categorías genéricas en "Otros".
 */
export function filtrarProductosPorCategoria(
  productos: readonly ProductoCatalogo[],
  categoria: string | null | undefined,
): ProductoCatalogo[] {
  const buscada = normalizarBusqueda(categoria);
  if (!buscada || buscada === "todas") return [...productos];
  return productos.filter(
    (producto) =>
      normalizarBusqueda(categoriaVisible(producto.categoria)) === buscada,
  );
}

/** Normaliza texto de búsqueda: minúsculas y sin acentos. */
function normalizarBusqueda(valor: string | null | undefined): string {
  return (valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Busca en nombre, SKU (`codigo`) y categoría, en tiempo real.
 * Vacío devuelve todos los productos.
 */
export function buscarProductos(
  productos: readonly ProductoCatalogo[],
  texto: string | null | undefined,
): ProductoCatalogo[] {
  const buscado = normalizarBusqueda(texto);
  if (!buscado) return [...productos];
  return productos.filter((producto) => {
    const campos = [
      producto.nombre,
      producto.codigo,
      producto.categoria,
      categoriaVisible(producto.categoria),
    ];
    return campos.some((campo) => normalizarBusqueda(campo).includes(buscado));
  });
}

/** Combina buscador + píldora de categoría (ambos filtros a la vez). */
export function filtrarCatalogo(
  productos: readonly ProductoCatalogo[],
  texto: string | null | undefined,
  categoria: string | null | undefined,
): ProductoCatalogo[] {
  return buscarProductos(
    filtrarProductosPorCategoria(productos, categoria),
    texto,
  );
}

export type FiltroPromocion =
  | "ofertas"
  | "novedades"
  | "vendidos"
  | "temporada";

/** Filtra la grilla por las píldoras rápidas del catálogo. */
export function filtrarPorPromocion(
  productos: readonly ProductoCatalogo[],
  filtro: FiltroPromocion | null | undefined,
): ProductoCatalogo[] {
  if (!filtro) return [...productos];

  return productos.filter((producto) => {
    const etiquetas = (producto.etiquetas ?? []).map((etiqueta) =>
      etiqueta.toLowerCase(),
    );
    if (filtro === "novedades") {
      return etiquetas.some(
        (etiqueta) =>
          etiqueta.includes("nuevo") || etiqueta.includes("temporada"),
      );
    }
    if (filtro === "temporada") {
      return etiquetas.some((etiqueta) => etiqueta.includes("temporada"));
    }
    if (filtro === "vendidos") {
      return etiquetas.some((etiqueta) => etiqueta.includes("vendido"));
    }
    return (
      etiquetas.some((etiqueta) => etiqueta.includes("oferta")) ||
      (producto.precio_oferta != null &&
        producto.precio_oferta > 0 &&
        producto.precio_oferta < producto.precio_venta)
    );
  });
}


/** Solo productos publicables: stock > 0 (además del filtro de la RPC). */
/** Fecha local `YYYY-MM-DD` (misma semántica que la Fase 56). */
function hoyLocal(ahora: Date = new Date()): string {
  const anio = ahora.getFullYear();
  const mes = String(ahora.getMonth() + 1).padStart(2, "0");
  const dia = String(ahora.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

/**
 * Fase 56: el producto se muestra si no está oculto, o si su vencimiento pasó.
 * Se replica acá (sin importar `lib/producto`) para mantener este módulo
 * autocontenido, que es lo que usan los tests con node --test.
 */
function visibleEnCatalogo(
  producto: Pick<ProductoCatalogo, "oculto" | "oculto_hasta">,
  hoy: string = hoyLocal(),
): boolean {
  if (!producto?.oculto) return true;
  const hasta = String(producto.oculto_hasta ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(hasta) && hasta <= hoy;
}

/**
 * Aplica las reservas vigentes sobre una copia de los productos del catálogo.
 *
 * Devuelve copias con `stock_actual` = stock visible (real - reservado) y
 * `reservado` = unidades apartadas. **No modifica** los productos originales
 * ni el `stock_actual` real guardado en la base: el descuento es sólo de
 * presentación/cálculo.
 */
export function aplicarReservasCatalogo<
  T extends { id: string; stock_actual: number },
>(
  productos: readonly T[],
  reservas: readonly ReservaEncargo[] = [],
  ahora: MomentoReserva = Date.now(),
): Array<T & { reservado: number }> {
  const lista = Array.isArray(reservas) ? reservas : [];
  return productos.map((producto) => {
    const reservado = lista.reduce((total, reserva) => {
      if (!reserva || reserva.producto_id !== producto.id) return total;
      if (estadoReserva(reserva, ahora) !== "vigente") return total;
      const cantidad = Number(reserva.cantidad);
      return Number.isFinite(cantidad) && cantidad > 0
        ? total + Math.trunc(cantidad)
        : total;
    }, 0);

    return {
      ...producto,
      stock_actual: stockVisible(producto, lista, ahora),
      reservado,
    };
  });
}

export function productosVisibles(
  productos: readonly ProductoCatalogo[],
  reservas: readonly ReservaEncargo[] = [],
  ahora: MomentoReserva = Date.now(),
): ProductoCatalogo[] {
  const conReservas =
    Array.isArray(reservas) && reservas.length > 0
      ? aplicarReservasCatalogo(productos, reservas, ahora)
      : productos;
  return ordenarProductosCatalogo(
    conReservas.filter(
      (producto) =>
        Number.isFinite(producto.stock_actual) &&
        producto.stock_actual > 0 &&
        // Fase 56: defensa extra si la base todavía no filtró los ocultos.
        visibleEnCatalogo(producto),
    ),
  );
}

/**
 * Precio para mostrar en la vidriera.
 *
 * `moneda` es opcional y por defecto ARS: así los llamados históricos y los
 * tests no cambian. La moneda del negocio (Fase 85) se pasa explícitamente.
 */
export function precioCatalogo(
  precio: number,
  moneda: Moneda | null | undefined = "ARS",
): string {
  const valor = Number.isFinite(precio) ? Math.max(0, precio) : 0;
  return formatearMoneda(valor, moneda);
}

/* -------------------------------------------------------------------------- */
/* Dos precios: contado y cuotas (Fase 41)                                    */
/* -------------------------------------------------------------------------- */

/**
 * Cuotas de referencia para filas legadas (Fase 41: `precio_cuotas` sin
 * `cantidad_cuotas`). El plan normal de cada producto vive en su fila.
 */
export const CUOTAS_REFERENCIA = 6;

/** Número de precio saneado: sólo finitos y positivos; el resto vale 0. */
function precioPositivo(valor: number | null | undefined): number {
  return typeof valor === "number" && Number.isFinite(valor) && valor > 0
    ? valor
    : 0;
}

/** Monto de cada cuota, redondeado al peso. 0 si no hay precio en cuotas. */
export function precioCuota(
  precioCuotas: number | null | undefined,
  cantidad: number = CUOTAS_REFERENCIA,
): number {
  const total = precioPositivo(precioCuotas);
  const partes = Math.trunc(cantidad);
  if (total <= 0 || !Number.isFinite(partes) || partes < 1) return 0;
  return Math.round(total / partes);
}

/**
 * "3 x $ 5.000". Devuelve "" si no hay precio en cuotas, así la UI puede
 * ocultar la línea sin condicionales extra.
 */
export function textoCuotas(
  precioCuotas: number | null | undefined,
  cantidad: number = CUOTAS_REFERENCIA,
  moneda: Moneda | null | undefined = "ARS",
): string {
  const monto = precioCuota(precioCuotas, cantidad);
  if (monto <= 0) return "";
  return `${Math.trunc(cantidad)} x ${precioCatalogo(monto, moneda)}`;
}

/** Precios normalizados de un producto del catálogo (contado + plan N x $M). */
export interface PreciosProducto {
  /** Precio de contado de lista. */
  contado: number;
  /** Oferta válida (mayor a 0 y menor al contado), o `null`. */
  oferta: number | null;
  /** Lo que paga hoy el cliente: la oferta si existe, si no el contado. */
  contadoVigente: number;
  /** Total del plan en cuotas, o `null` si sólo se vende al contado. */
  cuotas: number | null;
  /** Cantidad de cuotas configurada (N), o `null` en filas legadas. */
  cantidadCuotas: number | null;
  /** Valor de cada cuota (M). 0 si no hay plan. */
  valorCuota: number;
  /**
   * Etiqueta corta lista para mostrar: `"3 x $ 5.000"`.
   * En filas legadas (total sin N) cae al total: `"$ 340.000"`.
   */
  resumenCuotas: string | null;
}

/**
 * Normaliza los precios de un producto público.
 *
 * Reglas (iguales que Supabase): una oferta sólo es válida si es mayor a 0 y
 * estrictamente menor al contado; el plan en cuotas sólo existe si el total es
 * > 0. Si hay `cantidad_cuotas` válida se usa como N; si no, la fila es legada
 * y el resumen muestra sólo el total (sin inventar una cantidad).
 */
export function preciosProducto(
  producto: Pick<
    ProductoCatalogo,
    "precio_venta" | "precio_oferta" | "precio_cuotas" | "cantidad_cuotas"
  >,
  moneda: Moneda | null | undefined = "ARS",
): PreciosProducto {
  const contado = precioPositivo(producto?.precio_venta);
  const ofertaCruda = producto?.precio_oferta;
  const oferta =
    typeof ofertaCruda === "number" &&
    Number.isFinite(ofertaCruda) &&
    ofertaCruda > 0 &&
    ofertaCruda < contado
      ? ofertaCruda
      : null;
  const cuotasCrudas = producto?.precio_cuotas;
  const cuotas =
    typeof cuotasCrudas === "number" &&
    Number.isFinite(cuotasCrudas) &&
    cuotasCrudas > 0
      ? cuotasCrudas
      : null;

  const cantidadCruda = producto?.cantidad_cuotas;
  const cantidadCuotas =
    cuotas != null &&
    typeof cantidadCruda === "number" &&
    Number.isInteger(cantidadCruda) &&
    cantidadCruda > 0
      ? cantidadCruda
      : null;

  const valorCuota =
    cuotas == null
      ? 0
      : Math.round(cuotas / (cantidadCuotas ?? CUOTAS_REFERENCIA));

  const resumenCuotas =
    cuotas == null
      ? null
      : cantidadCuotas != null && valorCuota > 0
        ? textoCuotas(cuotas, cantidadCuotas, moneda)
        : precioCatalogo(cuotas, moneda);

  return {
    contado,
    oferta,
    contadoVigente: oferta ?? contado,
    cuotas,
    cantidadCuotas,
    valorCuota,
    resumenCuotas,
  };
}

/**
 * Cuotas que se pueden mostrar sin mentir: hace falta precio de contado válido,
 * total del plan, cantidad de cuotas y valor de cuota coherentes.
 */
export function resumenCuotasCoherente(
  producto: Parameters<typeof preciosProducto>[0],
  moneda: Moneda | null | undefined = "ARS",
): string | null {
  const precios = preciosProducto(producto, moneda);
  if (
    precios.contado <= 0 ||
    precios.cuotas == null ||
    precios.cantidadCuotas == null ||
    precios.cantidadCuotas < 1 ||
    precios.cantidadCuotas > 48 ||
    precios.valorCuota <= 0
  ) {
    return null;
  }
  return precios.resumenCuotas;
}

/* -------------------------------------------------------------------------- */
/* Puente catálogo → venta (Fase 51 / E5)                                     */
/* -------------------------------------------------------------------------- */

/**
 * Precio con el que un producto entra a una venta: **la oferta vigente** si
 * existe (lo que la clienta vio en el catálogo), si no el contado.
 */
export function precioParaVenta(
  producto: Parameters<typeof preciosProducto>[0],
): number {
  return preciosProducto(producto).contadoVigente;
}

/** Plan del producto listo para aplicar en Nueva venta. */
export interface PlanParaVenta {
  /** Cantidad de cuotas (N). */
  cantidad: number;
  /** Total financiado (N × M). */
  total: number;
  /** Valor de cada cuota (M). */
  valorCuota: number;
  /** Etiqueta corta: `"3 x $ 10.000"`. */
  resumen: string;
}

/**
 * Plan `N x $M` del producto, o `null` si se vende sólo al contado.
 *
 * Exige cantidad **y** total: una fila legada con sólo el total no es un plan
 * aplicable (no se sabe en cuántas cuotas se cobra).
 */
export function planParaVenta(
  producto: Parameters<typeof preciosProducto>[0],
): PlanParaVenta | null {
  const precios = preciosProducto(producto);
  if (precios.cuotas == null || precios.cuotas <= 0) return null;
  if (precios.cantidadCuotas == null || precios.cantidadCuotas <= 0) return null;

  return {
    cantidad: precios.cantidadCuotas,
    total: precios.cuotas,
    valorCuota: precios.valorCuota,
    resumen:
      precios.resumenCuotas ??
      `${precios.cantidadCuotas} x ${precioCatalogo(precios.valorCuota)}`,
  };
}

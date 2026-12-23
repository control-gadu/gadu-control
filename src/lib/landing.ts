/**
 * Helpers puros de la landing pública del comercio (`/<slug>`).
 *
 * La landing es la página web oficial del comercio: portada, logo, descripción,
 * horarios, dirección con mapa, WhatsApp, redes y productos destacados.
 *
 * Regla freemium: editar y ver la vista previa es gratis para todos; publicar
 * la URL pública requiere Plan Pro (lo decide el SQL `landing_publica`).
 *
 * Módulo puro (sin React ni Supabase) para testear con `node --test`.
 */

import { linkWhatsapp } from "./catalogo.ts";
import {
  normalizarDisenoLanding,
  normalizarTemaLanding,
  normalizarTemaVariante,
} from "./landingTemas.ts";
import { analizarEnlaceYouTube } from "./youtube.ts";

export interface ComentarioLanding {
  nombre: string;
  texto: string;
  /** Calificación opcional de 1 a 5. */
  estrellas: number | null;
}

/** Foto del carrusel libre: equipo, servicios, trabajos, sucursales, etc. */
export interface GaleriaLandingItem {
  id: string;
  titulo: string;
  descripcion: string;
  imagenUrl: string;
}

/** Pregunta frecuente opcional de la landing. */
export interface PreguntaFrecuenteLanding {
  pregunta: string;
  respuesta: string;
}

export interface LandingConfig {
  /** Tema visual de la landing (id de paleta). */
  tema: string;
  /** Variante armónica del tema (0 base, 1 contraste, 2 profunda). */
  temaVariante: number;
  /** Modo día/noche elegido por la dueña para la landing pública. */
  modo: "dia" | "noche";
  /** Diseño/composición de la landing. */
  diseno: string;
  /** URL de la imagen de portada. */
  portadaUrl: string;
  /** URL opcional de portada para móvil; si falta, usa la principal. */
  portadaMovilUrl: string;
  /** Texto de presentación del comercio. */
  descripcion: string;
  /** Horarios de atención en texto libre. */
  horarios: string;
  /**
   * Fase 109: link público de reservas de GADU Turnos (https).
   * Vacío = la landing no muestra el botón "Reservar turno".
   */
  urlTurnos: string;
  /** Dirección física. */
  direccion: string;
  /** URL de Google Maps (u otro mapa) para "Cómo llegar". */
  mapaUrl: string;
  /** Formas de pago aceptadas (texto breve). */
  formasPago: string;
  /** Condiciones de envío a domicilio (texto breve). */
  envios: string;
  /** WhatsApp de contacto del comercio (sólo este canal público). */
  whatsapp: string;
  /** Instagram (usuario o URL). */
  instagram: string;
  /** Facebook (usuario o URL). */
  facebook: string;
  /** TikTok (usuario o URL). */
  tiktok: string;
  /** Video de YouTube de la landing (URL canónica o vacío). */
  videoUrl: string;
  /** Logo del comercio (heredado de `negocios.logo_url`, sólo lectura). */
  logoUrl: string;
  /** IDs de productos destacados (máximo 6). */
  destacados: string[];
  /** Mostrar bloque de reseñas/comentarios. */
  mostrarResenas: boolean;
  /** Enlace público a las reseñas de Google del comercio. */
  googleResenasUrl: string;
  /** Comentarios manuales curados por la dueña. */
  comentarios: ComentarioLanding[];
  /** Mostrar el segundo carrusel libre. */
  mostrarGaleria: boolean;
  /** Fotos libres con título y descripción. */
  galeria: GaleriaLandingItem[];
  /** Mostrar el formulario de consulta por WhatsApp. */
  mostrarConsulta: boolean;
  /** Tipos de consulta opcionales del formulario. */
  tiposConsulta: string[];
  /** Preguntas frecuentes opcionales (máximo 6). */
  preguntasFrecuentes: PreguntaFrecuenteLanding[];
  /** Servicios opcionales de la landing (independientes del catálogo de productos). */
  servicioTitulo: string;
  servicioDescripcion: string;
  servicioDuracion: string;
  /** Precio/seña orientativa (ej.: "Seña $5.000"); vacío = sin seña. */
  servicioSeña: string;
  /** Notas previas opcionales para el servicio. */
  servicioNotas: string;
  /** Aviso breve y de alto contraste para el catálogo público (texto plano). */
  avisoCatalogo: string;
  /** Si el aviso de catálogo está activo. */
  avisoCatalogoActivo: boolean;
}

export interface ProductoLanding {
  id: string;
  nombre: string;
  slug: string | null;
  categoria: string | null;
  descripcion: string | null;
  precio_venta: number;
  precio_oferta: number | null;
  precio_cuotas: number | null;
  cantidad_cuotas: number | null;
  imagen_url: string | null;
}

export interface LandingPublica extends LandingConfig {
  negocioId: string;
  nombreNegocio: string;
  slug: string;
  telefono: string | null;
  instagramUrl: string | null;
  catalogoUrl: string;
  productos: ProductoLanding[];
  /** Servicios editoriales independientes del catálogo (stock). */
  servicioTitulo: string;
  servicioDescripcion: string;
  servicioDuracion: string;
  /** Precio/seña orientativa (ej.: "Seña $5.000"); vacío = sin seña. */
  servicioSeña: string;
  /** Notas previas opcionales para el servicio. */
  servicioNotas: string;
}

export const LANDING_MAX_DESTACADOS = 6;
export const LANDING_MAX_COMENTARIOS = 3;
export const LANDING_MAX_GALERIA = 6;
export const LANDING_MAX_TIPOS_CONSULTA = 8;
export const LANDING_MAX_FAQ = 6;

export const LANDING_VACIA: LandingConfig = {
  tema: "libreta",
  temaVariante: 0,
  modo: "dia",
  diseno: "clasico",
  portadaUrl: "",
  portadaMovilUrl: "",
  descripcion: "",
  horarios: "",
  servicioTitulo: "",
  servicioDescripcion: "",
  servicioDuracion: "",
  servicioSeña: "",
  servicioNotas: "",
  avisoCatalogo: "",
  avisoCatalogoActivo: false,
  urlTurnos: "",
  direccion: "",
  mapaUrl: "",
  formasPago: "",
  envios: "",
  whatsapp: "",
  instagram: "",
  facebook: "",
  tiktok: "",
  videoUrl: "",
  logoUrl: "",
  destacados: [],
  mostrarResenas: false,
  googleResenasUrl: "",
  comentarios: [],
  mostrarGaleria: false,
  galeria: [],
  mostrarConsulta: false,
  tiposConsulta: [],
  preguntasFrecuentes: [],
};

/** Texto de presentación por defecto cuando el comercio no cargó uno. */
export function descripcionLanding(
  nombre: string | null | undefined,
  descripcion: string | null | undefined,
): string {
  const propia = String(descripcion ?? "").trim();
  if (propia) return propia;
  const comercio = String(nombre ?? "").trim();
  return comercio
    ? `Bienvenido a ${comercio}. Mirá el catálogo y consultanos por WhatsApp.`
    : "Mirá el catálogo y consultanos por WhatsApp.";
}

/** Normaliza un texto corto (sin controles/HTML, espacios simples). */
export function textoSeguro(
  valor: unknown,
  maximo = 300,
): string {
  return String(valor ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximo);
}

/**
 * Normaliza una URL http(s) o, si se permite, una imagen en data URL.
 * Devuelve "" si no es válida.
 */
export function urlSegura(
  valor: unknown,
  maximo = 2000,
  permitirDataImagen = false,
): string {
  const texto = String(valor ?? "").trim().slice(0, maximo);
  if (!texto) return "";
  if (permitirDataImagen && /^data:image\/(png|jpe?g|webp);base64,/i.test(texto)) {
    return texto;
  }
  if (!/^https?:\/\//i.test(texto)) return "";
  try {
    const url = new URL(texto);
    return url.protocol === "http:" || url.protocol === "https:" ? texto : "";
  } catch {
    return "";
  }
}

/* -------------------------------------------------------------------------- */
/* Fase 109: link de reservas de GADU Turnos                                  */
/* -------------------------------------------------------------------------- */

/** Largo máximo del link de reservas (coincide con el CHECK de la base). */
export const URL_RESERVAS_MAX = 500;

/**
 * ¿El hostname apunta a la propia máquina o a una red privada?
 *
 * El link se publica en una página abierta: no queremos `localhost`, rangos
 * privados ni `*.local` en un botón que ve cualquiera.
 */
function esHostNoPublico(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!host) return true;

  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }

  // IPv6: loopback, link-local (fe80::/10) y rangos privados (fc00::/7).
  if (host.includes(":")) {
    if (host === "::" || host === "::1") return true;
    if (/^fe80:/.test(host)) return true;
    if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
    return false;
  }

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const primero = Number(ipv4[1]);
    const segundo = Number(ipv4[2]);
    if (primero === 0 || primero === 10 || primero === 127) return true;
    if (primero === 169 && segundo === 254) return true;
    if (primero === 172 && segundo >= 16 && segundo <= 31) return true;
    if (primero === 192 && segundo === 168) return true;
    if (primero === 100 && segundo >= 64 && segundo <= 127) return true;
    if (primero >= 224) return true;
    return false;
  }

  return false;
}

/**
 * Normaliza el link de reservas de GADU Turnos.
 *
 * Sólo `https://` público, sin credenciales embebidas, sin espacios ni
 * caracteres que puedan romper el atributo `href`. Devuelve "" si no sirve.
 */
export function urlReservasLanding(valor: unknown): string {
  const texto = String(valor ?? "").trim();
  // Un link recortado a la mitad queda roto: si no entra, no se guarda.
  if (!texto || texto.length > URL_RESERVAS_MAX) return "";
  if (!/^https:\/\//i.test(texto)) return "";
  if (/[\s<>"'`]/.test(texto)) return "";

  try {
    const url = new URL(texto);
    if (url.protocol !== "https:") return "";
    if (url.username || url.password) return "";
    if (esHostNoPublico(url.hostname)) return "";
    return texto;
  } catch {
    return "";
  }
}

/** Host de producción de GADU Turnos usado como referencia. */
const HOST_TURNOS = "gaduturnos.vercel.app";

/**
 * ¿El link apunta a un host conocido de GADU Turnos?
 *
 * No bloquea el guardado: los comercios pueden usar dominios propios. Sirve
 * para mostrar una advertencia no bloqueante en `/mi-pagina` cuando el link
 * no coincide con GADU Turnos ni con `NEXT_PUBLIC_GADU_TURNOS_URL`.
 */
export function esHostTurnosConocido(valor: unknown): boolean {
  const texto = String(valor ?? "").trim();
  if (!texto) return false;

  try {
    const url = new URL(texto);
    if (url.protocol !== "https:") return false;

    const hosts = new Set([HOST_TURNOS]);
    const configurado = (process.env.NEXT_PUBLIC_GADU_TURNOS_URL ?? "").trim();
    if (configurado) {
      try {
        const configUrl = new URL(configurado);
        if (configUrl.protocol === "https:") {
          hosts.add(configUrl.hostname.toLowerCase());
        }
      } catch {
        /* variable inválida: queda solo el host de producción */
      }
    }

    return hosts.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Convierte un usuario de Instagram en URL (acepta @usuario o URL completa). */
export function urlInstagram(valor: unknown): string {
  const texto = textoSeguro(valor, 200);
  if (!texto) return "";
  if (/^https?:\/\//i.test(texto)) return urlSegura(texto);
  const usuario = texto.replace(/^@+/, "").replace(/[^a-zA-Z0-9._]/g, "");
  return usuario ? `https://www.instagram.com/${usuario}` : "";
}

/** Convierte un usuario de Facebook en una URL limpia de facebook.com. */
export function urlFacebook(valor: unknown): string {
  const texto = textoSeguro(valor, 200);
  if (!texto) return "";

  if (/^https?:\/\//i.test(texto)) {
    try {
      const url = new URL(texto);
      const host = url.hostname.toLowerCase();
      if (
        host !== "facebook.com" &&
        host !== "www.facebook.com" &&
        host !== "m.facebook.com" &&
        host !== "fb.com"
      ) {
        return "";
      }
      const path = url.pathname.replace(/\/+$/, "");
      return `https://www.facebook.com${path}${url.search}`;
    } catch {
      return "";
    }
  }

  const usuario = texto
    .replace(/^@+/, "")
    .replace(/^(?:www\.)?(?:facebook\.com|fb\.com)\//i, "")
    .replace(/[^a-zA-Z0-9._-]/g, "");
  return usuario ? `https://www.facebook.com/${usuario}` : "";
}

/** Convierte un usuario de TikTok en una URL limpia de tiktok.com. */
export function urlTikTok(valor: unknown): string {
  const texto = textoSeguro(valor, 200);
  if (!texto) return "";

  if (/^https?:\/\//i.test(texto)) {
    try {
      const url = new URL(texto);
      const host = url.hostname.toLowerCase();
      if (host !== "tiktok.com" && host !== "www.tiktok.com") return "";
      const path = url.pathname.replace(/\/+$/, "");
      return `https://www.tiktok.com${path}`;
    } catch {
      return "";
    }
  }

  const usuario = texto
    .replace(/^@+/, "")
    .replace(/^(?:www\.)?tiktok\.com\//i, "")
    .replace(/[^a-zA-Z0-9._]/g, "");
  return usuario ? `https://www.tiktok.com/@${usuario}` : "";
}

/**
 * URL de embed de YouTube para la landing.
 *
 * Reutiliza el parser existente (watch, youtu.be, shorts, embed). Devuelve
 * `null` para cualquier enlace que no sea de YouTube. El iframe arranca
 * silenciado y sin controles invasivos; el componente que lo consume decide
 * cuándo montarlo.
 */
export function urlVideoLanding(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const analisis = analizarEnlaceYouTube(valor);
  if (!analisis) return null;
  return `https://www.youtube-nocookie.com/embed/${analisis.videoId}?autoplay=1&mute=1&playsinline=1&rel=0`;
}

/** Normaliza los IDs de productos destacados (UUIDs únicos, máximo 6). */
export function normalizarDestacados(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  const vistos = new Set<string>();
  const salida: string[] = [];
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  for (const item of valor) {
    const id = String(item ?? "").trim();
    if (!uuid.test(id)) continue;
    const clave = id.toLowerCase();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push(id);
    if (salida.length >= LANDING_MAX_DESTACADOS) break;
  }
  return salida;
}

/** Normaliza comentarios/reseñas manuales (máximo 3, sin HTML). */
export function normalizarComentarios(valor: unknown): ComentarioLanding[] {
  if (!Array.isArray(valor)) return [];
  const salida: ComentarioLanding[] = [];
  for (const item of valor) {
    if (!item || typeof item !== "object") continue;
    const fila = item as Record<string, unknown>;
    const texto = textoSeguro(fila.texto, 400);
    if (!texto) continue;
    const estrellasCrudas = Number(fila.estrellas);
    const estrellas =
      Number.isFinite(estrellasCrudas) && estrellasCrudas > 0
        ? Math.min(5, Math.max(1, Math.round(estrellasCrudas)))
        : null;
    salida.push({
      nombre: textoSeguro(fila.nombre, 60) || "Clienta",
      texto,
      estrellas,
    });
    if (salida.length >= LANDING_MAX_COMENTARIOS) break;
  }
  return salida;
}

/** Normaliza el carrusel libre (fotos con título y descripción). */
export function normalizarGaleria(valor: unknown): GaleriaLandingItem[] {
  if (!Array.isArray(valor)) return [];
  const salida: GaleriaLandingItem[] = [];
  for (const item of valor) {
    if (!item || typeof item !== "object") continue;
    const fila = item as Record<string, unknown>;
    const imagenUrl = urlSegura(fila.imagenUrl, 1_200_000, true);
    if (!imagenUrl) continue;
    const id = textoSeguro(fila.id, 80) || `galeria-${salida.length + 1}`;
    salida.push({
      id,
      titulo: textoSeguro(fila.titulo, 80),
      descripcion: textoSeguro(fila.descripcion, 400),
      imagenUrl,
    });
    if (salida.length >= LANDING_MAX_GALERIA) break;
  }
  return salida;
}

/** Tipos de consulta editables; sin duplicados y con tope. */
export function normalizarTiposConsulta(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const item of valor) {
    const tipo = textoSeguro(item, 60);
    if (!tipo) continue;
    const clave = tipo.toLowerCase();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push(tipo);
    if (salida.length >= LANDING_MAX_TIPOS_CONSULTA) break;
  }
  return salida;
}

/** Preguntas frecuentes editables; sin duplicados y con tope. */
export function normalizarPreguntasFrecuentes(
  valor: unknown,
): PreguntaFrecuenteLanding[] {
  if (!Array.isArray(valor)) return [];
  const salida: PreguntaFrecuenteLanding[] = [];
  const vistos = new Set<string>();
  for (const item of valor) {
    if (!item || typeof item !== "object") continue;
    const fila = item as Record<string, unknown>;
    const pregunta = textoSeguro(fila.pregunta, 160);
    const respuesta = textoSeguro(fila.respuesta, 600);
    if (!pregunta || !respuesta) continue;
    const clave = pregunta.toLowerCase();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push({ pregunta, respuesta });
    if (salida.length >= LANDING_MAX_FAQ) break;
  }
  return salida;
}

/** Sanitiza la configuración que llega de un formulario antes de guardarla. */
export function normalizarLandingConfig(
  valor: Partial<LandingConfig> | null | undefined,
): LandingConfig {
  return {
    tema: normalizarTemaLanding(valor?.tema),
    temaVariante: normalizarTemaVariante(valor?.temaVariante),
    modo: valor?.modo === "noche" ? "noche" : "dia",
    diseno: normalizarDisenoLanding(valor?.diseno),
    portadaUrl: urlSegura(valor?.portadaUrl, 1_200_000, true),
    portadaMovilUrl: urlSegura(valor?.portadaMovilUrl, 1_200_000),
    descripcion: textoSeguro(valor?.descripcion, 600),
    horarios: textoSeguro(valor?.horarios, 300),
    urlTurnos: urlReservasLanding(valor?.urlTurnos),
    direccion: textoSeguro(valor?.direccion, 300),
    mapaUrl: urlSegura(valor?.mapaUrl),
    formasPago: textoSeguro(valor?.formasPago, 200),
    envios: textoSeguro(valor?.envios, 200),
    whatsapp: textoSeguro(valor?.whatsapp, 40),
    instagram: textoSeguro(valor?.instagram, 200),
    facebook: textoSeguro(valor?.facebook, 200),
    tiktok: textoSeguro(valor?.tiktok, 200),
    videoUrl:
      analizarEnlaceYouTube(
        typeof valor?.videoUrl === "string" ? valor.videoUrl : "",
      )?.url ?? "",
    logoUrl: urlSegura(valor?.logoUrl, 1_200_000, true),
    destacados: normalizarDestacados(valor?.destacados),
    mostrarResenas: valor?.mostrarResenas === true,
    googleResenasUrl: urlSegura(valor?.googleResenasUrl),
    comentarios: normalizarComentarios(valor?.comentarios),
    mostrarGaleria: valor?.mostrarGaleria === true,
    galeria: normalizarGaleria(valor?.galeria),
    mostrarConsulta: valor?.mostrarConsulta === true,
    tiposConsulta: normalizarTiposConsulta(valor?.tiposConsulta),
    preguntasFrecuentes: normalizarPreguntasFrecuentes(
      valor?.preguntasFrecuentes,
    ),
    servicioTitulo: valor?.servicioTitulo ?? "",
    servicioDescripcion: valor?.servicioDescripcion ?? "",
    servicioDuracion: valor?.servicioDuracion ?? "",
    servicioSeña: valor?.servicioSeña ?? "",
    servicioNotas: valor?.servicioNotas ?? "",
    avisoCatalogo: String(valor?.avisoCatalogo ?? ""),
    avisoCatalogoActivo: valor?.avisoCatalogoActivo === true,
  };
}

/** Mensaje limpio de consulta desde la landing (sin link ni combos). */
export function mensajeLanding(nombreComercio?: string | null): string {
  const nombre = String(nombreComercio ?? "").trim();
  return nombre
    ? `¡Hola! Vi la página web de ${nombre} y quería hacer una consulta.`
    : "¡Hola! Vi tu página web y quería hacer una consulta.";
}

/** Mensaje limpio de consulta por un producto (sin link ni descuentos). */
export function mensajeProductoLanding(nombreProducto: string): string {
  return `¡Hola! Vi el producto ${String(nombreProducto ?? "").trim()} en tu página y me interesa.`;
}

export interface ConsultaWhatsAppDatos {
  nombre: string;
  telefono: string;
  zona: string;
  tipo?: string;
  detalle?: string;
}

/** Mensaje de consulta versátil para la landing (sin datos sensibles). */
export function mensajeConsultaLanding(
  nombreComercio: string | null | undefined,
  datos: ConsultaWhatsAppDatos,
): string {
  const comercio = String(nombreComercio ?? "").trim();
  const nombre = textoSeguro(datos.nombre, 80);
  const telefono = textoSeguro(datos.telefono, 40);
  const zona = textoSeguro(datos.zona, 100);
  const tipo = textoSeguro(datos.tipo, 60);
  const detalle = textoSeguro(datos.detalle, 500);
  const lineas = [
    comercio ? `¡Hola ${comercio}!` : "¡Hola!",
    `Soy ${nombre}.`,
    `Teléfono: ${telefono}.`,
    `Zona: ${zona}.`,
  ];
  if (tipo) lineas.push(`Consulta: ${tipo}.`);
  if (detalle) lineas.push(`Detalle: ${detalle}`);
  return lineas.join(" ");
}

/** Link `wa.me` de la consulta; `null` si el comercio no cargó teléfono. */
export function linkConsultaWhatsApp(
  telefono: string | null | undefined,
  nombreComercio: string | null | undefined,
  datos: ConsultaWhatsAppDatos,
): string | null {
  return linkWhatsapp(telefono, mensajeConsultaLanding(nombreComercio, datos));
}

/**
 * Link de ubicación: usa el mapa directo si existe o busca la dirección en
 * Google Maps. No confundir con el enlace de reseñas de Google.
 */
export function urlMapaLanding(
  direccion: string | null | undefined,
  mapaUrl?: string | null,
): string | null {
  const directo = urlSegura(mapaUrl);
  if (directo) return directo;
  const texto = textoSeguro(direccion, 300);
  return texto
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(texto)}`
    : null;
}

/**
 * URL de embed de Google Maps para el iframe de la landing.
 * Usa la dirección si existe; si no, la búsqueda guardada en `mapaUrl`.
 */
export function urlMapaEmbedLanding(
  direccion: string | null | undefined,
  mapaUrl?: string | null,
): string | null {
  const texto = textoSeguro(direccion, 300);
  const consulta = texto || urlSegura(mapaUrl);
  if (!consulta) return null;
  return `https://www.google.com/maps?q=${encodeURIComponent(consulta)}&output=embed`;
}

/** Link de WhatsApp del comercio para la landing. */
export function linkWhatsappLanding(
  telefono: string | null | undefined,
  nombreComercio?: string | null,
): string | null {
  return linkWhatsapp(telefono, mensajeLanding(nombreComercio));
}

/** Link de WhatsApp por un producto de la landing. */
export function linkWhatsappProductoLanding(
  telefono: string | null | undefined,
  nombreProducto: string,
): string | null {
  return linkWhatsapp(telefono, mensajeProductoLanding(nombreProducto));
}

/** ¿La landing tiene lo mínimo para verse bien publicada? */
export function landingCompleta(config: LandingConfig): boolean {
  return Boolean(
    config.descripcion.trim() &&
      (config.whatsapp.trim() || config.horarios.trim()),
  );
}

/**
 * ¿Corresponde el aviso glassmorphism de "landing no publicada"?
 *
 * Se muestra solo a quien ve la landing sin publicarla y sin un plan que la
 * libere (Freemium). Founder/Pro (`liberaLanding === true`) no lo ven, y una
 * landing ya publicada tampoco. Módulo puro para testear la tabla de verdad.
 */
export function debeMostrarAvisoNoPublicada({
  liberaLanding,
  publicada,
}: {
  liberaLanding: boolean;
  publicada: boolean;
}): boolean {
  return !liberaLanding && !publicada;
}

export type AtajoHorario =
  | "lun-vie"
  | "lun-sab"
  | "9-13"
  | "16-20"
  | "corrido"
  | "manana-tarde"
  | "24hs"
  | "cerrado";

export const ATAJOS_HORARIO: readonly { id: AtajoHorario; label: string }[] = [
  { id: "lun-vie", label: "Lun a Vie" },
  { id: "lun-sab", label: "Lun a Sáb" },
  { id: "9-13", label: "Mañana 9–13" },
  { id: "16-20", label: "Tarde 16–20" },
  { id: "manana-tarde", label: "Mañana y tarde" },
  { id: "corrido", label: "Corrido" },
  { id: "24hs", label: "24 hs" },
  { id: "cerrado", label: "Cerrado" },
];

/** Fragmentos para sumar al texto libre sin pisar lo anterior. */
export const EXTRAS_HORARIO: readonly { label: string; texto: string }[] = [
  { label: "Sábado", texto: "Sábado 09:00–13:00" },
  { label: "Domingo", texto: "Domingo cerrado" },
  { label: "Feriados", texto: "Feriados cerrado" },
];

/** Opciones de hora cada 30 minutos, de 00:00 a 23:30. */
export const HORAS_HORARIO: readonly string[] = Array.from(
  { length: 48 },
  (_, indice) => {
    const hora = Math.floor(indice / 2);
    const minutos = indice % 2 === 0 ? "00" : "30";
    return `${String(hora).padStart(2, "0")}:${minutos}`;
  },
);

/** Días/bloques para el armador de horarios. */
export const DIAS_HORARIO: readonly string[] = [
  "Lun a Vie",
  "Lun a Sáb",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
  "Feriados",
  "Todos los días",
];

function horaValida(valor: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(valor);
}

/**
 * Agrega un turno `Día · 09:00–13:00`. Si el día ya existe, suma el segundo
 * turno (`09:00–13:00 y 16:00–20:00`) en lugar de repetir el día.
 */
export function agregarTurnoHorario(
  actual: string | null | undefined,
  dia: string,
  apertura: string,
  cierre: string,
): string {
  const base = String(actual ?? "").trim();
  const diaLimpio = String(dia ?? "").trim();
  const desde = String(apertura ?? "").trim();
  const hasta = String(cierre ?? "").trim();
  if (!diaLimpio || !horaValida(desde) || !horaValida(hasta)) return base;
  if (desde >= hasta) return base;

  const turno = `${desde}–${hasta}`;
  const partes = base
    .split("·")
    .map((parte) => parte.trim())
    .filter(Boolean);
  const indiceDia = partes.findIndex(
    (parte) => parte.toLowerCase() === diaLimpio.toLowerCase(),
  );

  if (indiceDia < 0) {
    partes.push(diaLimpio, turno);
  } else {
    const siguiente = partes[indiceDia + 1] ?? "";
    if (/^\d{2}:\d{2}[–-]\d{2}:\d{2}/.test(siguiente)) {
      if (!siguiente.includes(turno)) {
        partes[indiceDia + 1] = `${siguiente} y ${turno}`;
      }
    } else if (
      siguiente.toLowerCase() === "cerrado" ||
      siguiente.toLowerCase() === "24 hs"
    ) {
      partes[indiceDia + 1] = turno;
    } else {
      partes.splice(indiceDia + 1, 0, turno);
    }
  }

  return partes.join(" · ");
}

/** Marca un día como cerrado o 24 hs, reemplazando su turno si ya existía. */
export function agregarEstadoHorario(
  actual: string | null | undefined,
  dia: string,
  estado: "Cerrado" | "24 hs",
): string {
  const base = String(actual ?? "").trim();
  const diaLimpio = String(dia ?? "").trim();
  if (!diaLimpio) return base;

  const partes = base
    .split("·")
    .map((parte) => parte.trim())
    .filter(Boolean);
  const indiceDia = partes.findIndex(
    (parte) => parte.toLowerCase() === diaLimpio.toLowerCase(),
  );
  if (indiceDia < 0) {
    partes.push(diaLimpio, estado);
  } else {
    const siguiente = partes[indiceDia + 1] ?? "";
    if (
      /^\d{2}:\d{2}[–-]\d{2}:\d{2}/.test(siguiente) ||
      siguiente.toLowerCase() === "cerrado" ||
      siguiente.toLowerCase() === "24 hs"
    ) {
      partes[indiceDia + 1] = estado;
    } else {
      partes.splice(indiceDia + 1, 0, estado);
    }
  }
  return partes.join(" · ");
}

/** Agrega un fragmento al horario si todavía no está. */
export function agregarHorario(
  actual: string | null | undefined,
  fragmento: string,
): string {
  const base = String(actual ?? "").trim();
  const extra = String(fragmento ?? "").trim();
  if (!extra) return base;
  if (base.toLowerCase().includes(extra.toLowerCase())) return base;
  return base ? `${base} · ${extra}` : extra;
}

/**
 * Aplica un atajo de días/horarios sobre el texto libre sin borrar la otra
 * mitad: `Lun a Sáb · 9 a 13 hs`. El usuario puede seguir editando a mano.
 */
export function aplicarAtajoHorario(
  actual: string | null | undefined,
  atajo: AtajoHorario,
): string {
  if (atajo === "24hs") return "24 hs";
  if (atajo === "cerrado") return "Cerrado";

  const partes = String(actual ?? "")
    .split("·")
    .map((parte) => parte.trim())
    .filter(Boolean);
  let dias = partes[0] ?? "";
  let horas = partes.slice(1).join(" · ") || "";

  switch (atajo) {
    case "lun-vie":
      dias = "Lun a Vie";
      break;
    case "lun-sab":
      dias = "Lun a Sáb";
      break;
    case "9-13":
      horas = "9 a 13 hs";
      break;
    case "16-20":
      horas = "16 a 20 hs";
      break;
    case "manana-tarde":
      dias = dias || "Lun a Vie";
      horas = "09:00–13:00 y 16:00–20:00";
      break;
    case "corrido":
      horas = "Corrido";
      break;
  }

  if (!dias) dias = "Lun a Vie";
  if (!horas) horas = "9 a 19 hs";
  return `${dias} · ${horas}`;
}

/** Resume el texto libre en líneas separadas para leerlo en la landing. */
export function resumenHorarios(valor: string | null | undefined): string {
  return String(valor ?? "")
    .split("·")
    .map((parte) => parte.trim())
    .filter(Boolean)
    .join("\n");
}

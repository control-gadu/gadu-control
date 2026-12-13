/**
 * Contrato compartido de tickets de soporte (Fase 149).
 * Sin acceso a Supabase: validaciones puras y etiquetas de UI.
 */

export const TIPOS_TICKET = [
  "duda",
  "falla",
  "plan_pago",
  "carga_catalogo",
] as const;

export type TipoTicket = (typeof TIPOS_TICKET)[number];

export const ESTADOS_TICKET = [
  "abierto",
  "en_revision",
  "esperando_negocio",
  "resuelto",
  "cerrado",
] as const;

export type EstadoTicket = (typeof ESTADOS_TICKET)[number];

export const MODALIDADES_CARGA = ["material", "visita"] as const;
export type ModalidadCarga = (typeof MODALIDADES_CARGA)[number];

export const CANTIDADES_CARGA = [
  "1-50",
  "51-200",
  "201-500",
  "mas_500",
] as const;
export type CantidadCarga = (typeof CANTIDADES_CARGA)[number];

export const TIPO_LABEL: Record<TipoTicket, string> = {
  duda: "Duda",
  falla: "Falla",
  plan_pago: "Plan / pago",
  carga_catalogo: "Carga de catálogo",
};

export const ESTADO_LABEL: Record<EstadoTicket, string> = {
  abierto: "Abierto",
  en_revision: "En revisión",
  esperando_negocio: "Esperando tu respuesta",
  resuelto: "Resuelto",
  cerrado: "Cerrado",
};

export const MODALIDAD_LABEL: Record<ModalidadCarga, string> = {
  material: "Envío mi material",
  visita: "Solicito visita al local",
};

export const CANTIDAD_LABEL: Record<CantidadCarga, string> = {
  "1-50": "1 a 50 productos",
  "51-200": "51 a 200 productos",
  "201-500": "201 a 500 productos",
  mas_500: "Más de 500 productos",
};

/** La RPC usa `500+`; la UI mantiene `mas_500` para no mostrar el signo. */
export function cantidadParaRpc(cantidad: CantidadCarga): string {
  return cantidad === "mas_500" ? "500+" : cantidad;
}

export interface SolicitudCatalogoForm {
  nombre: string;
  whatsapp: string;
  email: string;
  modalidad: ModalidadCarga;
  cantidad: CantidadCarga;
  comentario: string;
  honeypot: string;
}

export interface SolicitudCatalogoNormalizada {
  nombre: string;
  whatsapp: string | null;
  email: string | null;
  modalidad: ModalidadCarga;
  cantidad: CantidadCarga;
  comentario: string | null;
  honeypot: string;
}

export type ErroresSolicitudCatalogo = Partial<
  Record<keyof SolicitudCatalogoForm, string>
>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function soloDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

/**
 * Valida y normaliza el formulario. No hace red.
 * Regla de contacto: nombre + (WhatsApp o email) obligatorios.
 */
export function validarSolicitudCatalogo(
  datos: SolicitudCatalogoForm,
):
  | { ok: true; datos: SolicitudCatalogoNormalizada }
  | { ok: false; errores: ErroresSolicitudCatalogo } {
  const errores: ErroresSolicitudCatalogo = {};
  const nombre = datos.nombre.trim();
  const email = datos.email.trim().toLowerCase();
  const whatsapp = soloDigitos(datos.whatsapp);
  const comentario = datos.comentario.trim();

  if (nombre.length < 2 || nombre.length > 80) {
    errores.nombre = "Ingresá un nombre de entre 2 y 80 caracteres.";
  }
  if (datos.honeypot.trim() !== "") {
    errores.honeypot = "No pudimos validar la solicitud.";
  }
  if (!email && !whatsapp) {
    errores.email = "Dejá un email o un WhatsApp para contactarte.";
    errores.whatsapp = errores.email;
  } else {
    if (email && (email.length > 320 || !EMAIL_RE.test(email))) {
      errores.email = "Ingresá un email válido.";
    }
    if (whatsapp && (whatsapp.length < 8 || whatsapp.length > 15)) {
      errores.whatsapp = "Ingresá un WhatsApp con entre 8 y 15 dígitos.";
    }
  }
  if (!MODALIDADES_CARGA.includes(datos.modalidad)) {
    errores.modalidad = "Elegí una modalidad.";
  }
  if (!CANTIDADES_CARGA.includes(datos.cantidad)) {
    errores.cantidad = "Elegí una cantidad estimada.";
  }
  if (comentario.length > 1000) {
    errores.comentario = "El comentario no puede superar los 1.000 caracteres.";
  }

  if (Object.keys(errores).length > 0) return { ok: false, errores };

  return {
    ok: true,
    datos: {
      nombre,
      whatsapp: whatsapp || null,
      email: email || null,
      modalidad: datos.modalidad,
      cantidad: datos.cantidad,
      comentario: comentario || null,
      honeypot: "",
    },
  };
}

export function mensajeErrorTicket(motivo: string | null | undefined): string {
  switch (motivo) {
    case "rate_limited":
      return "Ya recibimos una solicitud con este contacto en las últimas 24 horas. Te vamos a escribir.";
    case "contacto_requerido":
      return "Necesitamos un email o un WhatsApp para responderte.";
    case "email_invalido":
      return "El email no parece válido.";
    case "whatsapp_invalido":
      return "El WhatsApp debe tener entre 8 y 15 dígitos.";
    case "modalidad_invalida":
    case "cantidad_invalida":
      return "Revisá la modalidad y la cantidad estimada.";
    case "comentario_largo":
      return "El comentario es demasiado largo.";
    case "no_disponible":
      return "No pudimos validar la solicitud. Intentá de nuevo.";
    case "sin_sql":
      return "Estamos terminando de habilitar las solicitudes. Probá en unos minutos.";
    case "no_superadmin":
      return "Solo el SuperAdmin con MFA puede ver los tickets.";
    case "sin_negocio":
      return "Sólo la dueña o una persona admin del negocio puede abrir tickets.";
    case "limite_tickets":
      return "Tenés demasiados tickets abiertos. Cerrá uno antes de abrir otro.";
    case "no_existe":
      return "No encontramos ese ticket.";
    case "cerrado":
      return "Ese ticket ya está cerrado.";
    case "tipo_invalido":
      return "Elegí un tipo de ticket válido.";
    case "asunto_invalido":
      return "El asunto debe tener entre 3 y 120 caracteres.";
    case "descripcion_invalida":
      return "La descripción debe tener entre 3 y 4.000 caracteres.";
    case "mensaje_invalido":
      return "Escribí un mensaje antes de enviar.";
    default:
      return "No pudimos enviar la solicitud. Probá de nuevo en unos minutos.";
  }
}

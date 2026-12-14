/**
 * Datos y versión de los documentos legales.
 *
 * La versión se publica en la app y debe acompañar cualquier cambio de fondo
 * en Términos, Privacidad, Cookies o Aviso Legal.
 */

export const TERMINOS_VERSION = "2026-12-14";
export const LEGAL_ACTUALIZADO = "14 de diciembre de 2026";

export const TITULAR = {
  nombre: "Franco S. Maldonado (Jacinto Cards)",
  producto: "GADU Control",
  email: "jacintocards@gmail.com",
  instagram: "@jacinto.cards",
  instagramUrl: "https://www.instagram.com/jacinto.cards",
  domicilio: "Lima 766, Alta Gracia, Córdoba, Argentina",
  cuil: "23-30772306-9",
  pais: "Argentina",
  jurisdiccion: "Alta Gracia, Córdoba, Argentina",
} as const;

export const PROVEEDORES = {
  supabase: "Supabase",
  vercel: "Vercel",
  sentry: "Sentry (Functional Software, Inc.)",
} as const;

/**
 * Aviso que acompaña a los cuatro documentos. No convierte los textos en un
 * dictamen jurídico: deja claro que son un borrador para revisión profesional.
 */
export const NOTA_LEGAL =
  "Este documento es un borrador orientativo y no reemplaza asesoramiento legal profesional. Antes de publicarlo, revisá con un abogado los datos, la retención de información y el encuadre aplicable.";

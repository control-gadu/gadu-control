import {
  LANDING_VACIA,
  normalizarDestacados,
  normalizarLandingConfig,
  normalizarPreguntasFrecuentes,
  type LandingConfig,
  type LandingPublica,
  type ProductoLanding,
} from "@/lib/landing";
import { getAccesoActual } from "@/lib/accesoActual";
import { getSupabaseClient } from "@/lib/supabase/client";
import { getSupabasePublico } from "@/lib/supabase/publico";

/**
 * Lectura/escritura de la landing del comercio contra Supabase.
 *
 * - Backoffice: `mi_landing_propia()` y `guardar_mi_landing(jsonb)` (RPC
 *   SECURITY DEFINER; la segunda valida admin y Plan Pro del lado servidor).
 * - Público: `landing_publica(slug)` con la anon key, sólo devuelve datos si el
 *   negocio tiene Plan Pro y la landing publicada.
 *
 * Nunca lanza: devuelve resultados tipados para que la UI explique el motivo.
 */

export type MotivoLanding =
  | "sin_sesion"
  | "sin_negocio"
  | "no_admin"
  | "plan_pro_requerido"
  | "plan_requerido"
  | "tema_no_permitido"
  | "diseno_no_permitido"
  | "no_publicada"
  | "no_existe"
  | "slug_invalido"
  | "config_invalida"
  | "url_invalida"
  | "sin_sql"
  | "error";

export interface ResultadoLandingPropia {
  ok: boolean;
  planPro?: boolean;
  publicada?: boolean;
  nombreNegocio?: string | null;
  slug?: string | null;
  telefono?: string | null;
  logoUrl?: string | null;
  config?: LandingConfig;
  motivo?: MotivoLanding;
  error?: string;
}

export interface ResultadoGuardarLanding {
  ok: boolean;
  planPro?: boolean;
  publicada?: boolean;
  motivo?: MotivoLanding;
  error?: string;
}

export interface ResultadoLandingPublica {
  ok: boolean;
  landing?: LandingPublica;
  motivo?: MotivoLanding;
  error?: string;
}

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return comoObjeto(valor[0]);
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function booleano(valor: unknown): boolean {
  return valor === true || valor === "true";
}

function esFuncionInexistente(error: {
  code?: string | null;
  message?: string | null;
} | null | undefined): boolean {
  if (!error) return false;
  const codigo = (error.code ?? "").toUpperCase();
  const mensaje = (error.message ?? "").toLowerCase();
  return (
    codigo === "PGRST202" ||
    codigo === "42883" ||
    mensaje.includes("could not find the function") ||
    mensaje.includes("function public.")
  );
}

/** Ruido típico de red móvil/Supabase intermitente. */
export function esErrorDeRed(fallo: unknown): boolean {
  const texto = fallo instanceof Error ? fallo.message : String(fallo ?? "");
  return /failed to fetch|networkerror|load failed|fetch failed|network request failed/i.test(
    texto,
  );
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function motivoDe(valor: unknown): MotivoLanding {
  const permitidos: MotivoLanding[] = [
    "sin_sesion",
    "sin_negocio",
    "no_admin",
    "plan_pro_requerido",
    "plan_requerido",
    "tema_no_permitido",
    "diseno_no_permitido",
    "no_publicada",
    "no_existe",
    "slug_invalido",
    "config_invalida",
    "url_invalida",
    "sin_sql",
    "error",
  ];
  const crudo = texto(valor);
  return crudo && (permitidos as string[]).includes(crudo)
    ? (crudo as MotivoLanding)
    : "error";
}

function configDesdeJson(valor: unknown): LandingConfig {
  const fila = comoObjeto(valor);
  if (!fila) return { ...LANDING_VACIA };
  return normalizarLandingConfig({
    tema: texto(fila.tema) ?? "libreta",
    temaVariante: (() => {
      const numeroVariante = Number(fila.tema_variante);
      return Number.isFinite(numeroVariante)
        ? Math.min(2, Math.max(0, Math.trunc(numeroVariante)))
        : 0;
    })(),
    modo: texto(fila.modo) === "noche" ? "noche" : "dia",
    diseno: texto(fila.diseno) ?? "clasico",
    portadaUrl: texto(fila.portada_url) ?? "",
    portadaMovilUrl: texto(fila.portada_movil_url) ?? "",
    descripcion: texto(fila.descripcion) ?? "",
    horarios: texto(fila.horarios) ?? "",
    urlTurnos: texto(fila.url_turnos) ?? "",
    direccion: texto(fila.direccion) ?? "",
    mapaUrl: texto(fila.mapa_url) ?? "",
    formasPago: texto(fila.formas_pago) ?? "",
    envios: texto(fila.envios) ?? "",
    whatsapp: texto(fila.whatsapp) ?? "",
    instagram: texto(fila.instagram) ?? "",
    facebook: texto(fila.facebook) ?? "",
    tiktok: texto(fila.tiktok) ?? "",
    videoUrl: texto(fila.video_url) ?? "",
    logoUrl: texto(fila.logo_url) ?? "",
    destacados: normalizarDestacados(fila.destacados),
    mostrarResenas: booleano(fila.mostrar_resenas),
    googleResenasUrl: texto(fila.google_resenas_url) ?? "",
    comentarios: Array.isArray(fila.comentarios) ? fila.comentarios : [],
    mostrarGaleria: booleano(fila.mostrar_galeria),
    galeria: Array.isArray(fila.galeria) ? fila.galeria : [],
    mostrarConsulta: booleano(fila.mostrar_consulta),
    tiposConsulta: Array.isArray(fila.tipos_consulta)
      ? fila.tipos_consulta
      : [],
    preguntasFrecuentes: normalizarPreguntasFrecuentes(
      fila.preguntas_frecuentes,
    ),
    avisoCatalogo: texto(fila.aviso_catalogo) ?? "",
    avisoCatalogoActivo: fila.aviso_catalogo_activo === true,
  });
}

function productoDe(valor: unknown): ProductoLanding | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const id = texto(fila.id);
  const nombre = texto(fila.nombre);
  if (!id || !nombre) return null;
  const numero = (crudo: unknown): number | null => {
    const n = Number(crudo);
    return Number.isFinite(n) ? n : null;
  };
  return {
    id,
    nombre,
    slug: texto(fila.slug),
    categoria: texto(fila.categoria),
    descripcion: texto(fila.descripcion),
    precio_venta: numero(fila.precio_venta) ?? 0,
    precio_oferta: numero(fila.precio_oferta),
    precio_cuotas: numero(fila.precio_cuotas),
    cantidad_cuotas: numero(fila.cantidad_cuotas),
    imagen_url: texto(fila.imagen_url),
  };
}

/* -------------------------------------------------------------------------- */
/* Backoffice                                                                 */
/* -------------------------------------------------------------------------- */

export async function consultarLandingPropia(): Promise<ResultadoLandingPropia> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("mi_landing_propia", { p_negocio_id: negocioId })
      : await cliente.rpc("mi_landing_propia");
    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) return { ok: false, motivo: "error", error: "Respuesta inesperada." };
    if (cuerpo.ok === false) {
      return { ok: false, motivo: motivoDe(cuerpo.motivo) };
    }

    return {
      ok: true,
      planPro: booleano(cuerpo.plan_pro),
      publicada: booleano(cuerpo.landing_publicada),
      nombreNegocio: texto(cuerpo.nombre_negocio),
      slug: texto(cuerpo.slug),
      telefono: texto(cuerpo.telefono),
      logoUrl: texto(cuerpo.logo_url),
      config: configDesdeJson(cuerpo.landing),
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

export async function guardarMiLanding(
  config: LandingConfig,
  publicar: boolean,
): Promise<ResultadoGuardarLanding> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };

  const limpia = normalizarLandingConfig(config);
  const pConfig = {
    tema: limpia.tema,
    tema_variante: limpia.temaVariante,
    modo: limpia.modo,
    diseno: limpia.diseno,
    portada_url: limpia.portadaUrl,
    portada_movil_url: limpia.portadaMovilUrl,
    descripcion: limpia.descripcion,
    horarios: limpia.horarios,
    url_turnos: limpia.urlTurnos,
    direccion: limpia.direccion,
    mapa_url: limpia.mapaUrl,
    formas_pago: limpia.formasPago,
    envios: limpia.envios,
    whatsapp: limpia.whatsapp,
    instagram: limpia.instagram,
    facebook: limpia.facebook,
    tiktok: limpia.tiktok,
    video_url: limpia.videoUrl,
    destacados: limpia.destacados,
    mostrar_resenas: limpia.mostrarResenas,
    google_resenas_url: limpia.googleResenasUrl,
    comentarios: limpia.comentarios,
    mostrar_galeria: limpia.mostrarGaleria,
    galeria: limpia.galeria,
    mostrar_consulta: limpia.mostrarConsulta,
    tipos_consulta: limpia.tiposConsulta,
    preguntas_frecuentes: limpia.preguntasFrecuentes,
    aviso_catalogo: limpia.avisoCatalogo,
    aviso_catalogo_activo: limpia.avisoCatalogoActivo,
    publicar,
  };

  for (let intento = 0; intento < 2; intento += 1) {
    try {
      const negocioId = getAccesoActual()?.negocioId ?? null;
      const { data, error } = negocioId
        ? await cliente.rpc("guardar_mi_landing", {
            p_config: pConfig,
            p_negocio_id: negocioId,
          })
        : await cliente.rpc("guardar_mi_landing", { p_config: pConfig });

      if (error) {
        return {
          ok: false,
          motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
          error: error.message,
        };
      }

      const cuerpo = comoObjeto(data);
      if (!cuerpo) {
        return { ok: false, motivo: "error", error: "Respuesta inesperada." };
      }
      if (cuerpo.ok === false) {
        return {
          ok: false,
          motivo: motivoDe(cuerpo.motivo),
          error: texto(cuerpo.detalle) ?? undefined,
        };
      }

      return {
        ok: true,
        planPro: booleano(cuerpo.plan_pro),
        publicada: booleano(cuerpo.landing_publicada),
      };
    } catch (fallo) {
      if (intento === 0 && esErrorDeRed(fallo)) {
        await esperar(600);
        continue;
      }
      return {
        ok: false,
        motivo: "error",
        error: esErrorDeRed(fallo)
          ? "No pudimos conectar con el servidor. Revisá tu conexión y probá de nuevo; tus cambios siguen en el formulario."
          : fallo instanceof Error
            ? fallo.message
            : "Error inesperado.",
      };
    }
  }

  return {
    ok: false,
    motivo: "error",
    error: "No pudimos guardar la página. Probá de nuevo.",
  };
}

/* -------------------------------------------------------------------------- */
/* Público                                                                    */
/* -------------------------------------------------------------------------- */

export async function consultarLandingPublica(
  slug: string,
): Promise<ResultadoLandingPublica> {
  const cliente = getSupabasePublico();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  try {
    const { data, error } = await cliente.rpc("landing_publica", {
      p_slug: slug,
    });
    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) return { ok: false, motivo: "error", error: "Respuesta inesperada." };
    if (cuerpo.ok === false) {
      return { ok: false, motivo: motivoDe(cuerpo.motivo) };
    }

    const fila = comoObjeto(cuerpo.landing);
    if (!fila) return { ok: false, motivo: "error", error: "Landing vacía." };

    const productos = Array.isArray(fila.productos)
      ? fila.productos
          .map((item) => productoDe(item))
          .filter((item): item is ProductoLanding => item !== null)
      : [];

    const config = configDesdeJson(fila);

    return {
      ok: true,
      landing: {
        ...config,
        negocioId: texto(fila.negocio_id) ?? "",
        nombreNegocio: texto(fila.nombre_negocio) ?? "Comercio",
        slug: texto(fila.slug) ?? slug,
        telefono: texto(fila.telefono),
        instagramUrl: texto(fila.instagram_url),
        catalogoUrl: texto(fila.catalogo_url) ?? `/catalogo/${slug}`,
        modo: texto(fila.modo) === "noche" ? "noche" : "dia",
        productos,
      },
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

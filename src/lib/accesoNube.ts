import { db } from "@/db/dexie";
import { leerSettings } from "@/lib/settingsLocal";
import { normalizarModoCatalogo, normalizarTemaCatalogo } from "@/lib/temaCatalogo";
import { normalizarModulos } from "@/lib/modulosNube";
import { normalizarMoneda } from "@/lib/monedas";
import {
  ACCESO_SETTINGS_KEY,
  deserializarAcceso,
  normalizarRolEfectivo,
  normalizarRolNegocio,
  serializarAcceso,
  setAccesoActual,
  type Acceso,
  type EstadoAcceso,
  type FuenteAcceso,
} from "@/lib/accesoActual";
import {
  getSupabaseClient,
  getSupabaseSession,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import { conTimeout, conTimeoutYAborto } from "@/lib/conTimeout";
import type { RolUsuario } from "@/types/models";
import { esPruebaProActiva } from "@/lib/suscripcion";
import {
  guardarVarianteAcceso,
  leerVarianteAcceso,
  ordenarVariantes,
  type VarianteAcceso,
} from "@/lib/varianteAcceso";
import { accesoOfflineVigente } from "@/lib/offline";
import {
  normalizarNegociosAcceso,
  type NegocioAccesoResumen,
} from "@/lib/negociosAcceso";
import {
  elegirMembresiaActiva,
  leerNegocioActivo,
  limpiarNegocioActivo,
} from "@/lib/negocioActivo";

/**
 * Resolución del acceso multi-tenant contra Supabase.
 *
 * Fuente de verdad: `public.miembros_negocio` (rol activo) + `public.negocios`
 * (nombre y dueño). `public.usuarios` solo se usa para saber si la cuenta es
 * `superadmin` (soporte de la plataforma, sin acceso a datos de negocio).
 *
 * La app es offline-first: el último acceso bueno se cachea en `settings` y se
 * usa si la red falla. Nunca se inventa un rol: si no hay dato, no hay acceso.
 *
 * Si el script multi-tenant todavía NO se corrió en Supabase, cae en "modo
 * legado": cada cuenta sigue viendo lo suyo como antes (rol local `admin`),
 * y la UI muestra un aviso para aplicar la migración. RLS sigue siendo la que
 * manda: sin el SQL, no hay aislamiento real entre negocios.
 */

export interface ResultadoAcceso {
  estado: EstadoAcceso;
  /** Acceso útil para la UI (puede venir del cache o del modo legado). */
  acceso: Acceso | null;
  /** Mensaje legible si algo falló. */
  error?: string;
}

/** Clave del error de PostgreSQL cuando falta una tabla (migración sin correr). */
const CODIGO_TABLA_INEXISTENTE = "42P01";

/** Topes para que una red móvil colgada no deje el acceso en `cargando`. */
const TIEMPO_MAXIMO_SESION_ACCESO_MS = 6_000;
const TIEMPO_MAXIMO_CONSULTA_ACCESO_MS = 7_000;
export const MENSAJE_TIMEOUT_ACCESO =
  "La consulta de tu acceso tardó demasiado. Revisá la conexión y reintentá.";

/** Corta la lectura de sesión sin confundir un timeout con “no hay sesión”. */
async function leerSesionParaAcceso(): Promise<{
  sesion: Awaited<ReturnType<typeof getSupabaseSession>>;
  agotado: boolean;
}> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getSupabaseSession().then((sesion) => ({ sesion, agotado: false })),
      new Promise<{ sesion: null; agotado: true }>((resolver) => {
        temporizador = setTimeout(
          () => resolver({ sesion: null, agotado: true }),
          TIEMPO_MAXIMO_SESION_ACCESO_MS,
        );
      }),
    ]);
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }
}

interface RelacionNegocio {
  nombre_negocio: string | null;
  /** Fase 2.1: solo existe si el SQL del catálogo ya se aplicó. */
  slug?: string | null;
  telefono?: string | null;
  /** Fase 5: logo del negocio (fuente de la identidad visual). */
  logo_url?: string | null;
  /** Fase 18: tema forzado del catálogo público. */
  tema_catalogo?: string | null;
  /** Fase 70: modo día/noche por defecto del catálogo. */
  modo_catalogo?: string | null;
  /** Fase 24: feature flags por negocio. */
  modulos?: unknown;
  /** Fase 34: Instagram público. */
  instagram_url?: string | null;
  /** Fase 52: texto de envíos del catálogo. */
  envios_texto?: string | null;
  /** Fase 85: moneda de trabajo del negocio (sólo formato). */
  moneda?: string | null;
  /** Fase 87: confirmación de moneda en primeros pasos. */
  moneda_confirmada_en?: string | null;
  /** Plan Pro (freemium): landing pública, catálogo ilimitado y revendedoras. */
  plan_pro?: boolean | null;
  /** Plan vigente (Fase 98): freemium | pro | premium. */
  plan_codigo?: string | null;
  /** Fase 114: prueba Pro (overlay sobre Freemium). */
  suscripciones?: SuscripcionAcceso | SuscripcionAcceso[] | null;
}

interface SuscripcionAcceso {
  pro_trial_hasta?: string | null;
  pro_trial_usado?: boolean | null;
  estado?: string | null;
  plan_id?: string | null;
}

interface FilaMembresia {
  id: string;
  negocio_id: string;
  rol: unknown;
  activo: boolean | null;
  creado_en: string | null;
  /** Fase 175: columna opcional hasta aplicar la migración. */
  ver_precio_costo?: boolean | null;
  negocios: RelacionNegocio | RelacionNegocio[] | null;
}

/* -------------------------------------------------------------------------- */
/* Cache local                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Tope para que una lectura/borrado de Dexie colgado no bloquee el arranque:
 * el provider arma el watchdog a los 9 s y la lectura de cache se descarta a
 * los ~1,5 s para seguir con la consulta a Supabase.
 */
const TIEMPO_MAXIMO_CACHE_ACCESO_MS = 1_500;

/** Último acceso bueno guardado en este dispositivo (sirve sin conexión). */
export async function leerAccesoCache(): Promise<Acceso | null> {
  try {
    return await conTimeout(
      (async () => {
        const fila = await db.settings.get(ACCESO_SETTINGS_KEY);
        const acceso = deserializarAcceso(fila?.value);
        if (!acceso) return null;

        // H-02: el cache offline no puede ser eterno. Si es demasiado viejo, se
        // descarta para no conservar rol/negocio de una sesión revocada.
        if (!accesoOfflineVigente(acceso.consultadoEn)) {
          await db.settings.delete(ACCESO_SETTINGS_KEY).catch(() => undefined);
          return null;
        }

        return acceso;
      })(),
      TIEMPO_MAXIMO_CACHE_ACCESO_MS,
    );
  } catch {
    return null;
  }
}

async function guardarAccesoCache(acceso: Acceso): Promise<void> {
  try {
    await db.settings.put({
      key: ACCESO_SETTINGS_KEY,
      value: serializarAcceso(acceso),
      updated_at: new Date().toISOString(),
    });
  } catch {
    // Sin IndexedDB la app igual funciona: el acceso se resuelve en cada carga.
  }
}

/** Borra el acceso cacheado (al cerrar sesión o si Supabase rechaza la cuenta). */
export async function limpiarAccesoCache(): Promise<void> {
  try {
    await db.settings.delete(ACCESO_SETTINGS_KEY);
  } catch {
    /* ignorado */
  }
}

/* -------------------------------------------------------------------------- */
/* Lectura de la nube                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Resultado de la lista de negocios asociados.
 *
 * `ok: false` = no se pudo confirmar la lista (sin cliente, sin usuario, red
 * o error de la consulta). `ok: true` con `negocios: []` = consulta
 * confirmada sin membresías activas. El llamador no debe limpiar la
 * preferencia cuando `ok` es false.
 */
export interface ResultadoNegociosAcceso {
  ok: boolean;
  negocios: NegocioAccesoResumen[];
  error?: string;
}

/**
 * Lista informativa de los negocios activos de la cuenta.
 *
 * No cambia el negocio activo ni escribe cache: sólo lee las membresías del
 * `auth.uid()` actual. La RLS sigue siendo la frontera real; además filtramos
 * por `usuario_id` y el parser vuelve a validarlo.
 */
export async function consultarNegociosAcceso(
  usuarioId: string,
): Promise<ResultadoNegociosAcceso> {
  const cliente = getSupabaseClient();
  const objetivo = String(usuarioId ?? "").trim();
  if (!cliente || !objetivo) {
    return {
      ok: false,
      negocios: [],
      error: !cliente
        ? "Supabase no configurado."
        : "No hay un usuario activo.",
    };
  }

  const consultar = (campos: string) =>
    cliente
      .from("miembros_negocio")
      .select(campos)
      .eq("usuario_id", objetivo)
      .eq("activo", true)
      .order("creado_en", { ascending: true });

  try {
    let respuesta = await consultar(
      "usuario_id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug)",
    );

    // Fase 2.1 puede no estar aplicada: sin slug seguimos mostrando la lista.
    if (respuesta.error?.code === "42703") {
      respuesta = await consultar(
        "usuario_id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio)",
      );
    }

    if (respuesta.error) {
      return {
        ok: false,
        negocios: [],
        error: respuesta.error.message,
      };
    }

    return {
      ok: true,
      negocios: normalizarNegociosAcceso(respuesta.data, objetivo),
    };
  } catch (fallo) {
    return {
      ok: false,
      negocios: [],
      error:
        fallo instanceof Error
          ? fallo.message
          : "No pudimos leer los negocios asociados.",
    };
  }
}

/**
 * Compatibilidad para consumidores que sólo necesitan la lista.
 * Si la consulta falla devuelve `[]`; usar `consultarNegociosAcceso` cuando
 * haya que distinguir una lista vacía confirmada de un error transitorio.
 */
export async function listarNegociosAcceso(
  usuarioId: string,
): Promise<NegocioAccesoResumen[]> {
  return (await consultarNegociosAcceso(usuarioId)).negocios;
}

function negocioDeFila(fila: FilaMembresia): RelacionNegocio | null {
  const relacion = fila.negocios;
  if (!relacion) return null;
  return Array.isArray(relacion) ? relacion[0] ?? null : relacion;
}

/** ¿El error significa que la columna no existe (Fase 2.1 sin aplicar)? */
function esColumnaInexistente(error: {
  code?: string | null;
  message?: string | null;
} | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42703") return true;
  const mensaje = (error.message ?? "").toLowerCase();
  return (
    mensaje.includes("column") &&
    (mensaje.includes("does not exist") || mensaje.includes("no existe"))
  );
}

/** ¿El error significa "la tabla todavía no existe"? */
export function esTablaInexistente(error: {
  code?: string | null;
  message?: string | null;
} | null | undefined): boolean {
  if (!error) return false;
  if (error.code === CODIGO_TABLA_INEXISTENTE) return true;
  const mensaje = (error.message ?? "").toLowerCase();
  return (
    mensaje.includes("does not exist") ||
    mensaje.includes("could not find the table") ||
    mensaje.includes("la relación") ||
    mensaje.includes("no existe la relación")
  );
}

/** Rol de la cuenta en el panel global (`superadmin` / `admin` / `user`). */
export async function leerRolCuenta(usuarioId: string): Promise<RolUsuario | null> {
  const cliente = getSupabaseClient();
  if (!cliente) return null;

  try {
    const { data, error } = await conTimeoutYAborto(
      (signal) =>
        cliente
          .from("usuarios")
          .select("rol")
          .eq("user_id", usuarioId)
          .abortSignal(signal)
          .maybeSingle(),
      TIEMPO_MAXIMO_CONSULTA_ACCESO_MS,
      MENSAJE_TIMEOUT_ACCESO,
    );

    if (error) return null;
    const rol = (data as { rol?: unknown } | null)?.rol;
    if (rol === "superadmin" || rol === "admin" || rol === "user") return rol;
    return null;
  } catch (error) {
    // Un timeout no es “no es superadmin”: tiene que poder usar el cache.
    if (error instanceof Error && error.message === MENSAJE_TIMEOUT_ACCESO) {
      throw error;
    }
    return null;
  }
}

/**
 * Lee la membresía activa de la cuenta.
 * Devuelve `null` si no tiene ninguna y `undefined` si no se pudo consultar
 * (tabla inexistente, red o RLS): son casos distintos para el llamador.
 */
async function leerMembresia(
  usuarioId: string,
): Promise<FilaMembresia | null | undefined> {
  const cliente = getSupabaseClient();
  if (!cliente) return undefined;

  const consultar = (campos: string, signal: AbortSignal) =>
    cliente
      .from("miembros_negocio")
      .select(campos)
      .eq("usuario_id", usuarioId)
      .eq("activo", true)
      .order("creado_en", { ascending: true })
      .limit(100)
      .abortSignal(signal);

  // Fase 2.1 agrega slug/telefono y Fase 5 logo_url a negocios. Si la base
  // todavía no tiene esas columnas, la app debe seguir resolviendo el rol, así
  // que se reintenta con cada nivel de detalle hasta quedar en el mínimo.
  // Fase 85: `moneda` entra en el nivel más completo y cae rápido si falta.
  // Fase 87: `moneda_confirmada_en` tiene su propio nivel para no perder el
  // resto del negocio cuando la migración todavía no está aplicada.
  const completoConPrecioCosto =
    "id, negocio_id, rol, activo, creado_en, ver_precio_costo, negocios(nombre_negocio, slug, telefono, logo_url, tema_catalogo, modo_catalogo, modulos, instagram_url, moneda, moneda_confirmada_en, plan_pro, plan_codigo, suscripciones(pro_trial_hasta, pro_trial_usado, estado, plan_id))";
  const completo =
    "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono, logo_url, tema_catalogo, modo_catalogo, modulos, instagram_url, moneda, moneda_confirmada_en, plan_pro, plan_codigo, suscripciones(pro_trial_hasta, pro_trial_usado, estado, plan_id))";
  const sinPruebaPro =
    "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono, logo_url, tema_catalogo, modo_catalogo, modulos, instagram_url, moneda, moneda_confirmada_en, plan_pro, plan_codigo)";
  const sinPlanCodigo =
    "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono, logo_url, tema_catalogo, modo_catalogo, modulos, instagram_url, moneda, moneda_confirmada_en, plan_pro)";
  const sinPlanPro =
    "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono, logo_url, tema_catalogo, modo_catalogo, modulos, instagram_url, moneda, moneda_confirmada_en)";
  const sinConfirmacion =
    "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono, logo_url, tema_catalogo, modo_catalogo, modulos, instagram_url, moneda)";
  const sinMoneda =
    "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono, logo_url, tema_catalogo, modo_catalogo, modulos, instagram_url)";
  const sinModo =
    "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono, logo_url, tema_catalogo, modulos, instagram_url)";
  const sinTema =
    "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono, logo_url, modulos, instagram_url)";
  const sinLogo =
    "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono)";
  const minimo = "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio)";

  /**
   * Variantes de campos, de la más completa a la mínima.
   *
   * Se recuerda en el dispositivo la última que funcionó y se intenta primero:
   * así, en un esquema viejo no se repiten hasta 10 consultas en cada arranque.
   */
  const variantes: ReadonlyArray<{ id: VarianteAcceso; campos: string }> = [
    { id: "con_precio_costo", campos: completoConPrecioCosto },
    { id: "completo", campos: completo },
    { id: "sin_prueba_pro", campos: sinPruebaPro },
    { id: "sin_plan_codigo", campos: sinPlanCodigo },
    { id: "sin_plan_pro", campos: sinPlanPro },
    { id: "sin_confirmacion", campos: sinConfirmacion },
    { id: "sin_moneda", campos: sinMoneda },
    { id: "sin_modo", campos: sinModo },
    { id: "sin_tema", campos: sinTema },
    {
      id: "sin_logo_fase5",
      campos:
        "id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio, slug, telefono, logo_url)",
    },
    { id: "sin_logo", campos: sinLogo },
    { id: "minimo", campos: minimo },
  ];

  const recordada = leerVarianteAcceso();
  let resultado: Awaited<ReturnType<typeof consultar>> | undefined;
  // Un solo plazo para toda la cadena de variantes: si la red se cuelga en la
  // primera consulta no queremos multiplicar el tiempo por cada fallback.
  const inicioConsulta = Date.now();

  for (const variante of ordenarVariantes(variantes, recordada)) {
    const restante =
      TIEMPO_MAXIMO_CONSULTA_ACCESO_MS - (Date.now() - inicioConsulta);
    if (restante <= 0) throw new Error(MENSAJE_TIMEOUT_ACCESO);
    resultado = await conTimeoutYAborto(
      (signal) => consultar(variante.campos, signal),
      restante,
      MENSAJE_TIMEOUT_ACCESO,
    );

    if (!resultado.error) {
      if (variante.id !== recordada) guardarVarianteAcceso(variante.id);
      break;
    }

    // Un error que no sea "columna inexistente" no se arregla cambiando campos.
    if (!esColumnaInexistente(resultado.error)) break;
  }

  if (!resultado) return undefined;

  const { data, error } = resultado;

  if (error) {
    if (esTablaInexistente(error)) return undefined;
    throw new Error(error.message);
  }

  const filas = (data as unknown as FilaMembresia[] | null) ?? [];
  const preferido = leerNegocioActivo(usuarioId);
  const elegida = elegirMembresiaActiva(filas, preferido);

  // Preferencia de un negocio donde ya no es miembro activo: se limpia para
  // que el próximo arranque no vuelva a intentar lo mismo.
  if (preferido && elegida?.negocio_id.toLowerCase() !== preferido) {
    limpiarNegocioActivo(usuarioId);
  }

  return elegida;
}

interface NegocioPropio {
  id: string;
  nombre_negocio: string | null;
}

/**
 * Primer ingreso de una cuenta nueva: si no tiene negocio, se le crea uno y el
 * trigger de Supabase la deja como `admin`. Es idempotente.
 *
 * Es `best-effort`: si RLS o la red fallan, devuelve `null` y la UI muestra
 * "sin negocio" en vez de romperse.
 */
export async function asegurarNegocioPropio(
  usuarioId: string,
  nombreSugerido: string,
): Promise<NegocioPropio | null> {
  const cliente = getSupabaseClient();
  if (!cliente) return null;

  try {
    const { data: existente } = await cliente
      .from("negocios")
      .select("id, nombre_negocio")
      .eq("dueno_id", usuarioId)
      .order("creado_en", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existente) {
      const negocio = existente as NegocioPropio;
      // Idempotente: si el trigger ya creó la membresía, no duplica ni
      // devuelve 409 (hay unique negocio_id + usuario_id).
      await cliente.from("miembros_negocio").upsert(
        {
          negocio_id: negocio.id,
          usuario_id: usuarioId,
          rol: "admin",
          activo: true,
        },
        { onConflict: "negocio_id,usuario_id", ignoreDuplicates: true },
      );
      return negocio;
    }

    const { data, error } = await cliente
      .from("negocios")
      .insert({
        nombre_negocio: nombreSugerido,
        dueno_id: usuarioId,
      })
      .select("id, nombre_negocio")
      .maybeSingle();

    if (error || !data) {
      console.warn("[acceso] no se pudo crear el negocio:", error?.message);
      return null;
    }

    return data as NegocioPropio;
  } catch (error) {
    console.warn(
      "[acceso] no se pudo preparar el negocio:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** Nombre por defecto para el negocio de una cuenta nueva. */
export async function nombreSugeridoNegocio(): Promise<string> {
  try {
    const settings = await leerSettings();
    if (settings.negocioNombre?.trim()) return settings.negocioNombre.trim();
    if (settings.perfilNombre?.trim()) {
      return `Negocio de ${settings.perfilNombre.trim()}`;
    }
  } catch {
    /* sin IndexedDB */
  }
  return "Mi negocio";
}

function accesoDesdeMembresia(
  usuarioId: string,
  email: string | null,
  nombre: string | null,
  fila: FilaMembresia,
): Acceso | null {
  const rol = normalizarRolNegocio(fila.rol);
  if (!rol) return null;

  const negocio = negocioDeFila(fila);
  const suscripcion = Array.isArray(negocio?.suscripciones)
    ? (negocio.suscripciones[0] ?? null)
    : (negocio?.suscripciones ?? null);
  const pruebaProActiva = esPruebaProActiva(
    suscripcion?.pro_trial_hasta,
    suscripcion?.pro_trial_usado,
  );

  return {
    userId: usuarioId,
    email,
    nombre,
    rol,
    negocioId: fila.negocio_id,
    nombreNegocio: negocio?.nombre_negocio ?? null,
    slug: typeof negocio?.slug === "string" && negocio.slug ? negocio.slug : null,
    telefono:
      typeof negocio?.telefono === "string" && negocio.telefono
        ? negocio.telefono
        : null,
    logoUrl:
      typeof negocio?.logo_url === "string" && negocio.logo_url
        ? negocio.logo_url
        : null,
    temaCatalogo: normalizarTemaCatalogo(negocio?.tema_catalogo),
    modoCatalogo: normalizarModoCatalogo(negocio?.modo_catalogo),
    instagramUrl:
      typeof negocio?.instagram_url === "string" && negocio.instagram_url
        ? negocio.instagram_url
        : null,
    enviosTexto:
      typeof negocio?.envios_texto === "string" && negocio.envios_texto
        ? negocio.envios_texto
        : null,
    moneda: normalizarMoneda(negocio?.moneda),
    // `undefined` = columna ausente (Fase 87 sin aplicar): no mostramos el paso.
    monedaConfirmadaEn:
      negocio && "moneda_confirmada_en" in negocio
        ? typeof negocio.moneda_confirmada_en === "string" &&
          negocio.moneda_confirmada_en
          ? negocio.moneda_confirmada_en
          : null
        : undefined,
    modulos: normalizarModulos(negocio?.modulos),
    planPro: negocio?.plan_pro === true || pruebaProActiva,
    planCodigo: pruebaProActiva
      ? "pro"
      : typeof negocio?.plan_codigo === "string" && negocio.plan_codigo.trim()
        ? negocio.plan_codigo.trim()
        : null,
    verPrecioCosto: fila.ver_precio_costo === true,
    activo: fila.activo !== false,
    fuente: "nube",
    consultadoEn: new Date().toISOString(),
  };
}

/** Acceso de soporte: ve negocios y miembros, nunca datos de clientes. */
function accesoSuperadmin(
  usuarioId: string,
  email: string | null,
  nombre: string | null,
): Acceso {
  return {
    userId: usuarioId,
    email,
    nombre,
    rol: "superadmin",
    negocioId: null,
    nombreNegocio: null,
    activo: true,
    fuente: "nube",
    consultadoEn: new Date().toISOString(),
  };
}

/**
 * Modo legado: el SQL multi-tenant todavía no está aplicado.
 *
 * Mantiene la app usable (cada cuenta ve su propia base IndexedDB) hasta que
 * se corra la migración, y marca la fuente como `legado` para que la UI avise.
 */
async function accesoLegado(
  usuarioId: string,
  email: string | null,
  nombre: string | null,
): Promise<Acceso> {
  const rolCuenta = await leerRolCuenta(usuarioId);
  if (rolCuenta === "superadmin") {
    return accesoSuperadmin(usuarioId, email, nombre);
  }

  return {
    userId: usuarioId,
    email,
    nombre,
    rol: "admin",
    negocioId: null,
    nombreNegocio: null,
    activo: true,
    fuente: "legado",
    consultadoEn: new Date().toISOString(),
  };
}

/* -------------------------------------------------------------------------- */
/* API principal                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Consulta el acceso real de la cuenta logueada.
 *
 * Nunca lanza: devuelve un estado explícito. `sin-sesion` no es un error.
 */
export async function consultarAccesoNube(): Promise<ResultadoAcceso> {
  if (!isSupabaseConfigured()) {
    // Instalación sin Supabase (modo local puro): no hay multi-tenant que leer.
    return { estado: "sin-migracion", acceso: null };
  }

  const cliente = getSupabaseClient();
  if (!cliente) return { estado: "sin-migracion", acceso: null };

  let usuarioId: string | null = null;
  let email: string | null = null;
  let nombre: string | null = null;

  try {
    const lectura = await leerSesionParaAcceso();
    // Un timeout de red NO es “sin sesión”: no hay que borrar un cache válido.
    if (lectura.agotado) throw new Error(MENSAJE_TIMEOUT_ACCESO);
    const sesion = lectura.sesion;
    usuarioId = sesion?.user?.id ?? null;
    email = sesion?.user?.email ?? null;

    const metadatos = (sesion?.user?.user_metadata ?? {}) as Record<
      string,
      unknown
    >;
    const nombreMeta =
      (typeof metadatos.full_name === "string" && metadatos.full_name) ||
      (typeof metadatos.nombre === "string" && metadatos.nombre) ||
      null;
    if (nombreMeta) nombre = nombreMeta;
  } catch {
    const cache = await leerAccesoCache().catch(() => null);
    return {
      estado: cache ? "listo" : "error",
      acceso: cache,
      error: MENSAJE_TIMEOUT_ACCESO,
    };
  }

  if (!usuarioId) {
    return { estado: "sin-sesion", acceso: null };
  }

  try {
    const membresia = await leerMembresia(usuarioId);

    if (membresia === undefined) {
      // Tabla ausente: la migración no está aplicada.
      return {
        estado: "sin-migracion",
        acceso: await accesoLegado(usuarioId, email, nombre),
        error:
          "La base todavía no tiene las tablas de negocios. Aplicá el SQL multi-tenant.",
      };
    }

    if (membresia === null) {
      // Sin membresía: puede ser soporte (superadmin) o una cuenta invitada
      // que todavía no fue dada de alta en ningún negocio.
      const rolCuenta = await leerRolCuenta(usuarioId);
      if (rolCuenta === "superadmin") {
        return {
          estado: "listo",
          acceso: accesoSuperadmin(usuarioId, email, nombre),
        };
      }

      // OJO: NO creamos un negocio automáticamente.
      //
      // Si lo hiciéramos, una empleada que se registra antes de que Paula la
      // invite quedaría como dueña de su propio negocio y luego vería ese (no
      // el de Paula). El alta del negocio la hace el SQL de la migración /
      // `asegurarNegocioPropio` (Fase 2, alta guiada), no el primer login.
      return {
        estado: "sin-negocio",
        acceso: null,
        error:
          "Tu cuenta todavía no está asociada a un negocio. Pedile a la dueña que te invite.",
      };
    }

    const acceso = accesoDesdeMembresia(usuarioId, email, nombre, membresia);
    if (!acceso) {
      return {
        estado: "sin-negocio",
        acceso: null,
        error: "Tu membresía tiene un rol desconocido. Consultá con la dueña.",
      };
    }

    return { estado: "listo", acceso };
  } catch (error) {
    const cache = await leerAccesoCache();

    if (cache) {
      // Sin red pero con cache: seguimos con el último acceso bueno.
      return { estado: "listo", acceso: cache };
    }

    return {
      estado: "error",
      acceso: null,
      error:
        error instanceof Error
          ? error.message
          : "No pudimos leer tu acceso en la nube.",
    };
  }
}

/**
 * Resuelve el acceso, lo cachea, lo publica en `accesoActual` y lo devuelve.
 *
 * Es el único punto que escribe el estado global: lo usa `AccesoProvider`.
 */
export async function sincronizarAcceso(): Promise<ResultadoAcceso> {
  const resultado = await consultarAccesoNube();

  if (resultado.acceso) {
    setAccesoActual(resultado.acceso);
    // Solo cacheamos datos reales de la nube; el modo legado debe poder
    // resolverse de nuevo en la próxima carga (por si ya se aplicó el SQL).
    if (resultado.acceso.fuente !== "legado") {
      // Fire-and-forget: el acceso ya está resuelto y la UI no debe esperar
      // a IndexedDB para salir de `cargando`.
      void guardarAccesoCache(resultado.acceso).catch(() => undefined);
    }
  } else if (resultado.estado === "sin-sesion") {
    setAccesoActual(null);
    await limpiarAccesoCache();
  } else if (resultado.estado === "sin-negocio") {
    // La cuenta quedó sin negocio (ej. revocada/transferida): no conservar el
    // acceso cacheado de una sesión anterior, para que una carga offline no
    // pinte un rol/negocio ya revocado (Fase 174).
    setAccesoActual(null);
    await limpiarAccesoCache();
  } else {
    setAccesoActual(null);
  }

  return resultado;
}

/** ¿Hay que mostrar el aviso de "aplicá la migración"? */
export function requiereMigracion(resultado: ResultadoAcceso): boolean {
  return resultado.estado === "sin-migracion";
}

/** Fuente legible para diagnósticos de la UI. */
export function etiquetaFuente(fuente: FuenteAcceso): string {
  if (fuente === "nube") return "Supabase";
  if (fuente === "cache") return "Último acceso guardado";
  return "Modo anterior a multi-tenant";
}

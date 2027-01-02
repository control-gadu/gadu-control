import type { TemaCatalogo, ModoCatalogo } from "@/lib/temaCatalogo";
import { normalizarMoneda, type Moneda } from "@/lib/monedas";
import {
  esEmailValido,
  limpiarSlug,
  rolInvitables,
  sugerirSlug,
  slugValido,
  type RolMiembro,
} from "@/lib/negocio";
import {
  getSupabaseClient,
  getSupabaseSessionConTiempo,
} from "@/lib/supabase/client";
import { getAccesoActual } from "@/lib/accesoActual";
import { aplicarFounderPendiente } from "@/lib/founderInvitacionesNube";
import {
  leerCodigoReferidoNegocio,
  limpiarCodigoReferidoNegocio,
  normalizarCodigoReferidoNegocio,
} from "@/lib/referidoNegocio";
import { registrarReferidoNegocio } from "@/lib/referidoNegocioNube";

/**
 * Acciones de la Fase 3 contra Supabase: crear el negocio (onboarding) y
 * gestionar el equipo (invitaciones / altas-bajas).
 *
 * - El alta de negocio es un INSERT con RLS (`dueno_id = auth.uid()`); el
 *   trigger de la base deja a la persona como admin y el slug se normaliza solo.
 * - Las invitaciones y la lista del equipo pasan por RPC SECURITY DEFINER
 *   (`invitar_miembro`, `equipo_negocio`, `cambiar_estado_miembro`) porque el
 *   cliente no puede leer `auth.users` de otras cuentas.
 *
 * Todo devuelve un resultado tipado y **nunca lanza**: la UI decide qué mostrar.
 * Si las RPC no existen todavía (SQL sin aplicar) se informa `motivo: "sin_sql"`
 * para que el panel lo explique en vez de mostrar un error crudo.
 */

export interface ResultadoCrearNegocio {
  ok: boolean;
  negocioId?: string;
  slug?: string | null;
  /** `true` si el SQL de la Fase 2.1 (slug/teléfono) todavía no está aplicado. */
  sinCatalogo?: boolean;
  error?: string;
  motivo?: "sin_sql" | "sin_sesion" | "slug_duplicado" | "error";
}

export interface MiembroEquipo {
  usuarioId: string;
  email: string | null;
  nombre: string | null;
  /** Fase 57: teléfono personal (o del negocio para la dueña). */
  telefono?: string | null;
  /** Fase 57: nombre con 2+ palabras y teléfono válido. */
  perfilCompleto?: boolean;
  rol: RolMiembro;
  /** Fase 175: sólo aplica a gestor_catalogo; lo habilita/revoca la dueña. */
  verPrecioCosto: boolean;
  activo: boolean;
  creadoEn: string | null;
  esDueno: boolean;
  /** Fase 36: % de comisión de la revendedora. */
  porcentajeComision?: number;
}

export interface ResultadoEquipo {
  ok: boolean;
  negocioId?: string;
  nombreNegocio?: string | null;
  duenoId?: string | null;
  miembros: MiembroEquipo[];
  motivo?: string;
  error?: string;
}

export interface ResultadoAccionEquipo {
  ok: boolean;
  motivo?: string;
  email?: string | null;
  rol?: RolMiembro | null;
  usuarioId?: string | null;
  error?: string;
  /** Fase 6: la persona todavía no tiene cuenta → invitación por link. */
  pendiente?: boolean;
  token?: string | null;
  linkInvitacion?: string | null;
  nombreNegocio?: string | null;
  /** Fase 175: estado devuelto al cambiar el permiso de lectura de costo. */
  verPrecioCosto?: boolean;
}

/** Error de PostgREST cuando la función todavía no existe en el esquema. */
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
    mensaje.includes("function public.invitar_miembro") ||
    mensaje.includes("function public.equipo_negocio") ||
    mensaje.includes("function public.cambiar_estado_miembro") ||
    mensaje.includes("function public.otorgar_precio_costo_gestor")
  );
}

/** Error de PostgreSQL cuando falta una columna (Fase 2.1 sin aplicar). */
function esColumnaInexistente(error: {
  code?: string | null;
  message?: string | null;
} | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42703") return true;
  const mensaje = (error.message ?? "").toLowerCase();
  return mensaje.includes("column") && mensaje.includes("does not exist");
}

/** Error de tabla inexistente (Fase 1 sin aplicar). */
function esTablaInexistente(error: {
  code?: string | null;
  message?: string | null;
} | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42P01") return true;
  const mensaje = (error.message ?? "").toLowerCase();
  return mensaje.includes("does not exist") && mensaje.includes("relation");
}

/** Objeto JSON defensivo (PostgREST devuelve `unknown` en las RPC). */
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

function rolDe(valor: unknown): RolMiembro {
  if (
    valor === "admin" ||
    valor === "empleado" ||
    valor === "revendedor" ||
    valor === "gestor_catalogo"
  ) {
    return valor;
  }
  return "empleado";
}

function parseMiembro(valor: unknown): MiembroEquipo | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const usuarioId = texto(fila.usuario_id);
  if (!usuarioId) return null;

  return {
    usuarioId,
    email: texto(fila.email),
    nombre: texto(fila.nombre),
    telefono: texto(fila.telefono),
    perfilCompleto: booleano(fila.perfil_completo),
    rol: rolDe(fila.rol),
    verPrecioCosto: booleano(fila.ver_precio_costo),
    activo: fila.activo !== false,
    creadoEn: texto(fila.creado_en),
    esDueno: booleano(fila.es_dueno),
  };
}

async function usuarioActual(): Promise<string | null> {
  try {
    const sesion = await getSupabaseSessionConTiempo(6000);
    return sesion?.user?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Crea el negocio de la cuenta logueada (onboarding).
 *
 * Si la base no tiene todavía las columnas `slug`/`telefono` (Fase 2.1), hace
 * un segundo intento solo con el nombre para no bloquear el alta: la app queda
 * usable y el catálogo público se activa cuando se aplique ese SQL.
 */
export async function crearMiNegocio(input: {
  nombre: string;
  telefono?: string;
  slug?: string;
  /** Código G-... capturado en /registro (primer toque, 60 días). */
  codigoReferido?: string | null;
}): Promise<ResultadoCrearNegocio> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return {
      ok: false,
      motivo: "sin_sql",
      error: "Supabase no está configurado en esta instalación.",
    };
  }

  const usuarioId = await usuarioActual();
  if (!usuarioId) {
    return {
      ok: false,
      motivo: "sin_sesion",
      error: "Se venció la sesión: volvé a iniciar sesión.",
    };
  }

  const codigoReferido = normalizarCodigoReferidoNegocio(
    input.codigoReferido ?? leerCodigoReferidoNegocio(),
  );

  async function registrarReferidoSiHay(negocioId: string | undefined) {
    if (!negocioId || !codigoReferido) return;
    try {
      const resultado = await registrarReferidoNegocio(negocioId, codigoReferido);
      if (resultado.ok) limpiarCodigoReferidoNegocio();
    } catch {
      /* best-effort: el alta no se bloquea por una RPC ausente */
    }
  }

  const nombre = input.nombre.trim();
  if (!nombre) {
    return { ok: false, motivo: "error", error: "Poné el nombre del negocio." };
  }

  const slugPedido = (input.slug ?? "").trim();
  const slug = slugPedido ? limpiarSlug(slugPedido) : sugerirSlug(nombre);
  if (!slugValido(slug)) {
    return {
      ok: false,
      motivo: "error",
      error: "El link solo puede tener minúsculas, números y guiones (máx. 60).",
    };
  }

  const telefono = (input.telefono ?? "").trim() || null;

  const alta = await cliente
    .from("negocios")
    .insert({
      nombre_negocio: nombre,
      telefono,
      slug,
      dueno_id: usuarioId,
    })
    .select("id, slug")
    .maybeSingle();

  if (alta.error && esColumnaInexistente(alta.error)) {
    // Base con Fase 1 pero sin Fase 2.1: creamos igual sin slug/teléfono.
    const sinCatalogo = await cliente
      .from("negocios")
      .insert({ nombre_negocio: nombre, dueno_id: usuarioId })
      .select("id")
      .maybeSingle();

    if (sinCatalogo.error) {
      return {
        ok: false,
        motivo: esTablaInexistente(sinCatalogo.error) ? "sin_sql" : "error",
        error: sinCatalogo.error.message,
      };
    }

    try {
      await aplicarFounderPendiente();
    } catch {
      /* best-effort: el onboarding no se bloquea por una RPC ausente */
    }

    const negocioId =
      texto((sinCatalogo.data as Record<string, unknown>)?.id) ?? undefined;
    await registrarReferidoSiHay(negocioId);

    return {
      ok: true,
      negocioId,
      slug: null,
      sinCatalogo: true,
    };
  }

  if (alta.error) {
    const codigo = alta.error.code ?? "";
    if (esTablaInexistente(alta.error)) {
      return {
        ok: false,
        motivo: "sin_sql",
        error:
          "Falta aplicar el SQL multi-tenant (negocios y miembros) en Supabase.",
      };
    }
    if (codigo === "23505") {
      return {
        ok: false,
        motivo: "slug_duplicado",
        error: "Ese link ya está en uso. Probá con otro.",
      };
    }
    return { ok: false, motivo: "error", error: alta.error.message };
  }

  const fila = (alta.data ?? {}) as Record<string, unknown>;

  try {
    await aplicarFounderPendiente();
  } catch {
    /* best-effort: el onboarding no se bloquea por una RPC ausente */
  }

  const negocioId = texto(fila.id) ?? undefined;
  await registrarReferidoSiHay(negocioId);

  return {
    ok: true,
    negocioId,
    slug: texto(fila.slug),
    sinCatalogo: false,
  };
}

/** Invita (o actualiza el rol de) una persona del equipo. Solo admin. */
export async function invitarMiembro(
  email: string,
  rol: "empleado" | "revendedor" | "gestor_catalogo",
): Promise<ResultadoAccionEquipo> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }
  if (!esEmailValido(email)) {
    return { ok: false, motivo: "email_invalido", error: "Correo inválido." };
  }
  if (!rolInvitables(rol)) {
    return { ok: false, motivo: "rol_invalido", error: "Rol inválido." };
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("invitar_miembro", {
          p_email: email.trim().toLowerCase(),
          p_rol: rol,
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("invitar_miembro", {
          p_email: email.trim().toLowerCase(),
          p_rol: rol,
        });

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "La base no devolvió datos." };
    }

    return {
      ok: booleano(cuerpo.ok),
      motivo: texto(cuerpo.motivo) ?? undefined,
      email: texto(cuerpo.email),
      rol: (texto(cuerpo.rol) as RolMiembro | null) ?? rol,
      usuarioId: texto(cuerpo.usuario_id),
      error: texto(cuerpo.detalle) ?? undefined,
      pendiente: booleano(cuerpo.pendiente),
      token: texto(cuerpo.token),
      linkInvitacion: texto(cuerpo.link_invitacion),
      nombreNegocio: texto(cuerpo.nombre_negocio),
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Invitaciones por link (Fase 6)                                             */
/* -------------------------------------------------------------------------- */

export interface ResultadoAceptarInvitacion {
  ok: boolean;
  motivo?: string;
  error?: string;
  negocioId?: string | null;
  nombreNegocio?: string | null;
  rol?: RolMiembro | null;
  email?: string | null;
  /** `true` si la cuenta ya era miembro y solo se marcó la invitación usada. */
  yaMiembro?: boolean;
}

/**
 * Acepta una invitación.
 *
 * - Con `token`: valida el link y que el correo de la sesión coincida.
 * - Sin token: busca la invitación pendiente del correo logueado. Es el modo
 *   que usa `AccesoProvider` para vincular automáticamente al entrar.
 */
export async function aceptarInvitacion(
  token?: string | null,
): Promise<ResultadoAceptarInvitacion> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  const limpio = token?.trim() || null;

  try {
    const { data, error } = await cliente.rpc("aceptar_invitacion", {
      p_token: limpio,
    });

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "La base no devolvió datos." };
    }

    return {
      ok: booleano(cuerpo.ok),
      motivo: texto(cuerpo.motivo) ?? undefined,
      error: texto(cuerpo.detalle) ?? undefined,
      negocioId: texto(cuerpo.negocio_id),
      nombreNegocio: texto(cuerpo.nombre_negocio),
      rol: (texto(cuerpo.rol) as RolMiembro | null) ?? null,
      email: texto(cuerpo.email),
      yaMiembro: booleano(cuerpo.ya_miembro),
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/** Vincula automáticamente la invitación pendiente del correo logueado. */
export function reclamarInvitacionPendiente(): Promise<ResultadoAceptarInvitacion> {
  return aceptarInvitacion(null);
}

export interface InvitacionPendiente {
  id: string;
  email: string;
  rol: RolMiembro;
  token: string;
  linkInvitacion: string | null;
  creadoEn: string | null;
}

export interface ResultadoInvitacionesPendientes {
  ok: boolean;
  invitaciones: InvitacionPendiente[];
  motivo?: string;
  error?: string;
}

/** Lista las invitaciones por link sin usar del negocio (solo admin). */
export async function listarInvitacionesPendientes(): Promise<ResultadoInvitacionesPendientes> {
  const vacio: ResultadoInvitacionesPendientes = { ok: false, invitaciones: [] };
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ...vacio, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("invitaciones_negocio", {
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("invitaciones_negocio");
    if (error) {
      return {
        ...vacio,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    const lista = Array.isArray(cuerpo?.invitaciones) ? cuerpo?.invitaciones : [];

    return {
      ok: booleano(cuerpo?.ok),
      motivo: texto(cuerpo?.motivo) ?? undefined,
      error: texto(cuerpo?.detalle) ?? undefined,
      invitaciones: lista
        .map((item) => {
          const fila = comoObjeto(item);
          if (!fila) return null;
          const rol = texto(fila.rol);
          const token = texto(fila.token);
          if (
            !token ||
            (rol !== "empleado" &&
              rol !== "revendedor" &&
              rol !== "gestor_catalogo")
          ) {
            return null;
          }
          return {
            id: texto(fila.id) ?? token,
            email: texto(fila.email) ?? "",
            rol: rol as RolMiembro,
            token,
            linkInvitacion: texto(fila.link_invitacion),
            creadoEn: texto(fila.creado_en),
          } satisfies InvitacionPendiente;
        })
        .filter((item): item is InvitacionPendiente => item !== null),
    };
  } catch (fallo) {
    return {
      ...vacio,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/** Lista el equipo del negocio del admin logueado. */
export async function listarEquipo(): Promise<ResultadoEquipo> {
  const vacio: ResultadoEquipo = { ok: false, miembros: [] };
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ...vacio, motivo: "sin_sql", error: "Supabase no configurado." };
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("equipo_negocio", { p_negocio_id: negocioId })
      : await cliente.rpc("equipo_negocio");

    if (error) {
      return {
        ...vacio,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ...vacio, motivo: "error", error: "La base no devolvió datos." };
    }

    const miembros = Array.isArray(cuerpo.miembros)
      ? cuerpo.miembros
          .map((fila) => parseMiembro(fila))
          .filter((fila): fila is MiembroEquipo => fila !== null)
      : [];

    return {
      ok: booleano(cuerpo.ok),
      negocioId: texto(cuerpo.negocio_id) ?? undefined,
      nombreNegocio: texto(cuerpo.nombre_negocio),
      duenoId: texto(cuerpo.dueno_id),
      motivo: texto(cuerpo.motivo) ?? undefined,
      miembros,
      error: texto(cuerpo.detalle) ?? undefined,
    };
  } catch (fallo) {
    return {
      ...vacio,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/** Activa o desactiva el acceso de un miembro (no borra historial). */
export async function cambiarEstadoMiembro(
  usuarioId: string,
  activo: boolean,
): Promise<ResultadoAccionEquipo> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }
  if (!usuarioId) {
    return { ok: false, motivo: "no_miembro", error: "Falta la persona." };
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("cambiar_estado_miembro", {
          p_usuario_id: usuarioId,
          p_activo: activo,
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("cambiar_estado_miembro", {
          p_usuario_id: usuarioId,
          p_activo: activo,
        });

    if (error) {
      return {
        ok: false,
        motivo: esFuncionInexistente(error) ? "sin_sql" : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "La base no devolvió datos." };
    }

    return {
      ok: booleano(cuerpo.ok),
      motivo: texto(cuerpo.motivo) ?? undefined,
      usuarioId,
      error: texto(cuerpo.detalle) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/**
 * Fase 175: la dueña habilita/revoca que un gestor_catalogo LEA `precio_costo`.
 * La RPC valida en servidor que quien llama sea el dueño del negocio; acá sólo
 * enviamos el negocio activo para respetar el multi-negocio.
 */
export async function otorgarPrecioCostoGestor(
  usuarioId: string,
  habilitar: boolean,
): Promise<ResultadoAccionEquipo> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no configurado." };
  }
  if (!usuarioId) {
    return { ok: false, motivo: "no_miembro", error: "Falta la persona." };
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("otorgar_precio_costo_gestor", {
          p_usuario_id: usuarioId,
          p_habilitar: habilitar,
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("otorgar_precio_costo_gestor", {
          p_usuario_id: usuarioId,
          p_habilitar: habilitar,
        });

    if (error) {
      const prohibido = (error.message ?? "").includes(
        "solo_dueno_puede_otorgar_precio_costo",
      );
      return {
        ok: false,
        motivo: prohibido
          ? "no_dueno"
          : esFuncionInexistente(error)
            ? "sin_sql"
            : "error",
        error: error.message,
      };
    }

    const cuerpo = comoObjeto(data);
    if (!cuerpo) {
      return { ok: false, motivo: "error", error: "La base no devolvió datos." };
    }

    return {
      ok: booleano(cuerpo.ok),
      motivo: texto(cuerpo.motivo) ?? undefined,
      usuarioId,
      verPrecioCosto: booleano(cuerpo.ver_precio_costo),
      error: texto(cuerpo.detalle) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Identidad del negocio (Fase 5)                                             */
/* -------------------------------------------------------------------------- */

export interface DatosNegocio {
  nombre: string;
  telefono?: string | null;
  logoUrl?: string | null;
  /** Fase 18: tema forzado del catálogo público. */
  temaCatalogo?: TemaCatalogo;
  /** Fase 70: modo día/noche por defecto del catálogo. */
  modoCatalogo?: ModoCatalogo;
  /** Fase 34: Instagram del catálogo público. */
  instagramUrl?: string | null;
  /** Fase 52: texto de envíos del catálogo (default si está vacío). */
  enviosTexto?: string | null;
}

export interface ResultadoActualizarNegocio {
  ok: boolean;
  motivo?: "sin_sql" | "sin_sesion" | "sin_permiso" | "sin_negocio" | "error";
  error?: string;
}

/**
 * Actualiza la identidad del negocio (nombre, teléfono y logo).
 *
 * Solo funciona para un admin: RLS (`mt_negocios_update_admin`) permite el
 * UPDATE al dueño/miembro admin y devuelve 0 filas para empleadas y
 * revendedoras. Acá se traduce ese caso a `motivo: "sin_permiso"`.
 *
 * El logo se guarda como data URL comprimida (o URL de Storage) en
 * `negocios.logo_url`; si la Fase 5 todavía no está aplicada, se guarda el
 * resto sin romper (degradado).
 */
export async function actualizarNegocio(
  datos: DatosNegocio,
): Promise<ResultadoActualizarNegocio> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no está configurado." };
  }

  const sesion = await getSupabaseSessionConTiempo(6000);
  if (!sesion?.user?.id) {
    return { ok: false, motivo: "sin_sesion", error: "Volvé a iniciar sesión." };
  }

  const acceso = getAccesoActual();
  if (!acceso?.negocioId) {
    return {
      ok: false,
      motivo: "sin_negocio",
      error: "Esta cuenta no tiene un negocio para editar.",
    };
  }

  // Defensa en profundidad: la identidad del negocio es de la dueña. La UI ya
  // oculta el bloque para empleado/revendedor, pero el guard vive acá para que
  // ninguna llamada (consola, reintento, bug de render) pueda alterarla.
  if (acceso.rol !== "admin") {
    return {
      ok: false,
      motivo: "sin_permiso",
      error: "Solo la dueña puede cambiar la identidad del negocio.",
    };
  }

  const nombre = (datos.nombre ?? "").trim();
  if (!nombre) {
    return { ok: false, motivo: "error", error: "Poné el nombre del negocio." };
  }

  const parche: Record<string, unknown> = {
    nombre_negocio: nombre,
    actualizado_en: new Date().toISOString(),
  };
  if (datos.telefono !== undefined) {
    parche.telefono = (datos.telefono ?? "").trim() || null;
  }
  if (datos.logoUrl !== undefined) {
    parche.logo_url = (datos.logoUrl ?? "").trim() || null;
  }
  if (datos.temaCatalogo !== undefined) {
    parche.tema_catalogo = datos.temaCatalogo;
  }
  if (datos.modoCatalogo !== undefined) {
    parche.modo_catalogo = datos.modoCatalogo;
  }
  if (datos.instagramUrl !== undefined) {
    parche.instagram_url = (datos.instagramUrl ?? "").trim() || null;
  }
  if (datos.enviosTexto !== undefined) {
    // Mismo saneo que la ficha: sin control/HTML, espacios colapsados, ≤ 120.
    parche.envios_texto =
      String(datos.enviosTexto ?? "")
        .replace(/[\u0000-\u001f\u007f<>]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120) || null;
  }

  const guardar = (cambios: Record<string, unknown>) =>
    cliente
      .from("negocios")
      .update(cambios)
      .eq("id", acceso.negocioId)
      .select("id")
      .maybeSingle();

  let resultado = await guardar(parche);

  // Base sin Fase 5 (sin logo_url): guardamos lo que sí existe.
  if (resultado.error && esColumnaInexistente(resultado.error)) {
    const sinLogo = { ...parche };
    delete sinLogo.logo_url;
    delete sinLogo.tema_catalogo;
    delete sinLogo.modo_catalogo;
    delete sinLogo.instagram_url;
    delete sinLogo.envios_texto;
    resultado = await guardar(sinLogo);
  }

  // Base sin Fase 2.1 (sin telefono): último intento solo con el nombre.
  if (resultado.error && esColumnaInexistente(resultado.error)) {
    resultado = await guardar({ nombre_negocio: nombre });
  }

  const { data, error } = resultado;

  if (error) {
    // Fase 93: si la base todavía tiene el CHECK viejo (5 paletas), una paleta
    // nueva rebota con un error técnico. Se traduce a algo accionable.
    const faltaFase93 =
      /tema_catalogo/i.test(error.message) &&
      /check constraint|violates/i.test(error.message);

    return {
      ok: false,
      motivo: esTablaInexistente(error) || faltaFase93 ? "sin_sql" : "error",
      error: faltaFase93
        ? "Falta aplicar la Fase 93 en Supabase (paletas del catálogo). Mientras tanto, el catálogo usa una de las 5 paletas anteriores."
        : error.message,
    };
  }

  // UPDATE sin filas = RLS lo bloqueó (empleada/revendedora).
  if (!data) {
    return {
      ok: false,
      motivo: "sin_permiso",
      error: "Solo la dueña puede editar los datos del negocio.",
    };
  }

  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Fase 85: moneda de trabajo del negocio                                     */
/* -------------------------------------------------------------------------- */

export interface ResultadoCambiarMoneda {
  ok: boolean;
  motivo?:
    | "sin_sql"
    | "sin_sesion"
    | "sin_permiso"
    | "sin_negocio"
    | "con_ventas"
    | "error";
  error?: string;
}

/**
 * Cambia la moneda de trabajo del negocio (sólo admin).
 *
 * La moneda es **sólo formato**: no convierte importes. Para no etiquetar
 * ventas históricas con otra moneda, se bloquea si el negocio ya tiene ventas.
 * El chequeo es una sola consulta de existencia (`limit 1`), sólo al cambiar.
 */
export async function cambiarMonedaNegocio(
  moneda: Moneda,
): Promise<ResultadoCambiarMoneda> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no está configurado." };
  }

  const sesion = await getSupabaseSessionConTiempo(6000);
  if (!sesion?.user?.id) {
    return { ok: false, motivo: "sin_sesion", error: "Volvé a iniciar sesión." };
  }

  const acceso = getAccesoActual();
  if (!acceso?.negocioId) {
    return {
      ok: false,
      motivo: "sin_negocio",
      error: "Esta cuenta no tiene un negocio para editar.",
    };
  }
  if (acceso.rol !== "admin") {
    return {
      ok: false,
      motivo: "sin_permiso",
      error: "Solo la dueña puede cambiar la moneda del negocio.",
    };
  }

  try {
    const { data: ventas, error: errorVentas } = await cliente
      .from("ventas")
      .select("id")
      .eq("negocio_id", acceso.negocioId)
      .limit(1);

    if (errorVentas) {
      return { ok: false, motivo: "error", error: errorVentas.message };
    }
    if (Array.isArray(ventas) && ventas.length > 0) {
      return {
        ok: false,
        motivo: "con_ventas",
        error:
          "Ya hay ventas cargadas: la moneda no se puede cambiar para no mezclar importes.",
      };
    }

    // Fase 87: elegir la moneda también cuenta como confirmación. Si la
    // columna todavía no existe, se guarda igual (degradado) y el paso de
    // primeros pasos no se muestra porque `monedaConfirmadaEn` viene undefined.
    const ahora = new Date().toISOString();
    const parche = {
      moneda,
      moneda_confirmada_en: ahora,
      actualizado_en: ahora,
    };
    let { error } = await cliente
      .from("negocios")
      .update(parche)
      .eq("id", acceso.negocioId);

    if (error && error.code === "42703" && /moneda_confirmada_en/i.test(error.message)) {
      ({ error } = await cliente
        .from("negocios")
        .update({ moneda, actualizado_en: ahora })
        .eq("id", acceso.negocioId));
    }

    if (error) {
      const sinColumna =
        error.code === "42703" || /moneda/i.test(error.message);
      return {
        ok: false,
        motivo: sinColumna ? "sin_sql" : "error",
        error: sinColumna
          ? "Falta aplicar la Fase 85 (moneda del negocio) en la base."
          : error.message,
      };
    }

    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

/**
 * Confirma la moneda en los primeros pasos (Fase 87).
 *
 * - Si la moneda cambia, reusa el bloqueo por ventas de `cambiarMonedaNegocio`.
 * - Si es la misma (por ejemplo ARS default), sólo marca la confirmación.
 * - Un solo UPDATE; sin chequeo de ventas cuando la moneda no cambia.
 */
export async function confirmarMonedaNegocio(
  moneda: Moneda,
): Promise<ResultadoCambiarMoneda> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", error: "Supabase no está configurado." };
  }

  const sesion = await getSupabaseSessionConTiempo(6000);
  if (!sesion?.user?.id) {
    return { ok: false, motivo: "sin_sesion", error: "Volvé a iniciar sesión." };
  }

  const acceso = getAccesoActual();
  if (!acceso?.negocioId) {
    return {
      ok: false,
      motivo: "sin_negocio",
      error: "Esta cuenta no tiene un negocio para configurar.",
    };
  }
  if (acceso.rol !== "admin") {
    return {
      ok: false,
      motivo: "sin_permiso",
      error: "Solo la dueña puede confirmar la moneda del negocio.",
    };
  }

  try {
    const cambia = moneda !== normalizarMoneda(acceso.moneda);

    if (cambia) {
      const { data: ventas, error: errorVentas } = await cliente
        .from("ventas")
        .select("id")
        .eq("negocio_id", acceso.negocioId)
        .limit(1);

      if (errorVentas) {
        return { ok: false, motivo: "error", error: errorVentas.message };
      }
      if (Array.isArray(ventas) && ventas.length > 0) {
        return {
          ok: false,
          motivo: "con_ventas",
          error:
            "Ya hay ventas cargadas: la moneda no se puede cambiar para no mezclar importes.",
        };
      }
    }

    const ahora = new Date().toISOString();
    const { error } = await cliente
      .from("negocios")
      .update({
        moneda,
        moneda_confirmada_en: ahora,
        actualizado_en: ahora,
      })
      .eq("id", acceso.negocioId);

    if (error) {
      const sinColumna =
        error.code === "42703" || /moneda/i.test(error.message);
      return {
        ok: false,
        motivo: sinColumna ? "sin_sql" : "error",
        error: sinColumna
          ? "Falta aplicar la Fase 87 (moneda en primeros pasos) en la base."
          : error.message,
      };
    }

    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : "Error inesperado.",
    };
  }
}

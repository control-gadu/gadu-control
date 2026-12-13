import { getSupabaseClient } from "@/lib/supabase/client";

/**
 * Invitaciones Founder (Fase 144).
 *
 * - Crear/reenviar devuelven el token y el link una sola vez.
 * - El email es best-effort: si el proveedor no está configurado, el SuperAdmin
 *   conserva el link para copiarlo/pegarlo.
 * - La aceptación exige sesión y email coincidente; si la cuenta todavía no
 *   tiene negocio, queda pendiente y se aplica después del onboarding.
 */

export type NivelFounder = "6m" | "1y" | "lifetime";

export type EstadoFounder =
  | "pendiente"
  | "pendiente_negocio"
  | "aceptada"
  | "revocada"
  | "vencida";

export interface FounderInvitacion {
  id: string;
  email: string;
  nivel: NivelFounder;
  estado: EstadoFounder;
  negocioId: string | null;
  negocioNombre: string | null;
  creadaEn: string | null;
  expiraEn: string | null;
  aceptadaEn: string | null;
  revocadaEn: string | null;
  motivo: string | null;
}

export interface CrearFounderInvitacionResultado {
  ok: boolean;
  id?: string;
  email?: string;
  nivel?: NivelFounder;
  token?: string;
  link?: string;
  expiraEn?: string;
  motivo?: string;
  error?: string;
}

export interface ListarFounderInvitacionesResultado {
  ok: boolean;
  invitaciones: FounderInvitacion[];
  motivo?: string;
  error?: string;
}

export interface AccionFounderResultado {
  ok: boolean;
  link?: string;
  token?: string;
  expiraEn?: string;
  motivo?: string;
  error?: string;
}

export interface AceptarFounderResultado {
  ok: boolean;
  pendienteNegocio?: boolean;
  negocioId?: string;
  nivel?: NivelFounder;
  founderTipo?: "lifetime" | "temporal";
  founderHasta?: string | null;
  motivo?: string;
  error?: string;
}

export interface EnviarEmailFounderResultado {
  ok: boolean;
  motivo?: "sin_proveedor" | "error";
  error?: string;
}

const texto = (valor: unknown): string | null =>
  typeof valor === "string" && valor.trim() ? valor.trim() : null;

const booleano = (valor: unknown): boolean => valor === true;

const nivelValido = (valor: unknown): NivelFounder =>
  valor === "1y" || valor === "lifetime" ? valor : "6m";

const estadoValido = (valor: unknown): EstadoFounder => {
  switch (valor) {
    case "pendiente_negocio":
    case "aceptada":
    case "revocada":
    case "vencida":
      return valor;
    default:
      return "pendiente";
  }
};

function parseInvitacion(fila: unknown): FounderInvitacion | null {
  if (!fila || typeof fila !== "object") return null;
  const f = fila as Record<string, unknown>;
  const id = texto(f.id);
  const email = texto(f.email);
  if (!id || !email) return null;
  return {
    id,
    email,
    nivel: nivelValido(f.nivel),
    estado: estadoValido(f.estado),
    negocioId: texto(f.negocio_id),
    negocioNombre: texto(f.negocio_nombre),
    creadaEn: texto(f.creada_en),
    expiraEn: texto(f.expira_en),
    aceptadaEn: texto(f.aceptada_en),
    revocadaEn: texto(f.revocada_en),
    motivo: texto(f.motivo),
  };
}

export function etiquetaNivelFounder(nivel: NivelFounder): string {
  if (nivel === "lifetime") return "Vitalicio";
  if (nivel === "1y") return "1 año";
  return "6 meses";
}

export function etiquetaEstadoFounder(estado: EstadoFounder): string {
  switch (estado) {
    case "aceptada":
      return "Aceptada";
    case "revocada":
      return "Revocada";
    case "vencida":
      return "Vencida";
    case "pendiente_negocio":
      return "Esperando negocio";
    default:
      return "Pendiente";
  }
}

export function mensajeErrorFounder(motivo: string | null | undefined): string {
  switch (motivo) {
    case "no_superadmin":
      return "Solo el superadmin puede gestionar invitaciones Founder.";
    case "email_invalido":
      return "Ingresá un correo válido.";
    case "nivel_invalido":
      return "Elegí 6 meses, 1 año o vitalicio.";
    case "ya_invitada":
      return "Ese correo ya tiene una invitación activa.";
    case "ya_founder":
      return "Ese negocio ya es Founder.";
    case "email_no_coincide_negocio":
      return "El correo no coincide con la dueña del negocio elegido.";
    case "negocio_no_existe":
      return "El negocio elegido no existe.";
    case "no_existe":
      return "No encontramos la invitación.";
    case "ya_cerrada":
      return "La invitación ya fue cerrada. Podés crear una nueva.";
    case "token_invalido":
      return "El link de invitación no es válido.";
    case "revocada":
      return "Esta invitación fue revocada.";
    case "ya_usada":
      return "Esta invitación ya fue usada.";
    case "invitacion_vencida":
      return "La invitación venció. Pedí una nueva al equipo de GADU.";
    case "email_no_coincide":
      return "La invitación es para otro correo. Iniciá sesión con la cuenta invitada.";
    case "sin_sesion":
      return "Iniciá sesión para aceptar la invitación.";
    case "sin_negocio":
      return "Todavía no tenés un negocio. Creálo y volvé a entrar.";
    case "negocio_no_autorizado":
      return "La invitación no corresponde a tu negocio.";
    case "sin_sql":
      return "Falta aplicar la Fase 144 en Supabase.";
    default:
      return "No pudimos completar la operación. Probá de nuevo.";
  }
}

export async function crearFounderInvitacion(
  email: string,
  nivel: NivelFounder,
  negocioId?: string | null,
): Promise<CrearFounderInvitacionResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql" };
  }

  try {
    const { data, error } = await cliente.rpc("admin_crear_invitacion_founder", {
      p_email: email.trim(),
      p_nivel: nivel,
      p_negocio_id: negocioId ?? null,
      p_motivo: null,
    });
    if (error) {
      return { ok: false, motivo: "error", error: error.message };
    }

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    if (!booleano(cuerpo.ok)) {
      return {
        ok: false,
        motivo: texto(cuerpo.motivo) ?? "error",
        error: texto(cuerpo.detalle) ?? undefined,
      };
    }

    return {
      ok: true,
      id: texto(cuerpo.id) ?? undefined,
      email: texto(cuerpo.email) ?? undefined,
      nivel: nivelValido(cuerpo.nivel),
      token: texto(cuerpo.token) ?? undefined,
      link: texto(cuerpo.link) ?? undefined,
      expiraEn: texto(cuerpo.expira_en) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function listarFounderInvitaciones(): Promise<ListarFounderInvitacionesResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, invitaciones: [], motivo: "sin_sql" };
  }

  try {
    const { data, error } = await cliente.rpc("admin_founder_invitaciones", {
      p_limit: 100,
    });
    if (error) {
      return { ok: false, invitaciones: [], motivo: "error", error: error.message };
    }

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    if (!booleano(cuerpo.ok)) {
      return {
        ok: false,
        invitaciones: [],
        motivo: texto(cuerpo.motivo) ?? "error",
      };
    }

    const filas = Array.isArray(cuerpo.invitaciones) ? cuerpo.invitaciones : [];
    return {
      ok: true,
      invitaciones: filas
        .map((fila) => parseInvitacion(fila))
        .filter((fila): fila is FounderInvitacion => fila !== null),
    };
  } catch (fallo) {
    return {
      ok: false,
      invitaciones: [],
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function revocarFounderInvitacion(
  id: string,
  motivo?: string,
): Promise<AccionFounderResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("admin_revocar_invitacion_founder", {
      p_id: id,
      p_motivo: motivo ?? null,
    });
    if (error) return { ok: false, motivo: "error", error: error.message };

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    return {
      ok: booleano(cuerpo.ok),
      motivo: texto(cuerpo.motivo) ?? undefined,
      error: texto(cuerpo.detalle) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function reenviarFounderInvitacion(
  id: string,
): Promise<AccionFounderResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("admin_reenviar_invitacion_founder", {
      p_id: id,
    });
    if (error) return { ok: false, motivo: "error", error: error.message };

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    if (!booleano(cuerpo.ok)) {
      return {
        ok: false,
        motivo: texto(cuerpo.motivo) ?? "error",
        error: texto(cuerpo.detalle) ?? undefined,
      };
    }

    return {
      ok: true,
      token: texto(cuerpo.token) ?? undefined,
      link: texto(cuerpo.link) ?? undefined,
      expiraEn: texto(cuerpo.expira_en) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function aceptarFounderInvitacion(
  token: string,
): Promise<AceptarFounderResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("aceptar_invitacion_founder", {
      p_token: token,
    });
    if (error) return { ok: false, motivo: "error", error: error.message };

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    return {
      ok: booleano(cuerpo.ok),
      pendienteNegocio: booleano(cuerpo.pendiente_negocio),
      negocioId: texto(cuerpo.negocio_id) ?? undefined,
      nivel: cuerpo.nivel ? nivelValido(cuerpo.nivel) : undefined,
      founderTipo:
        cuerpo.founder_tipo === "lifetime" || cuerpo.founder_tipo === "temporal"
          ? cuerpo.founder_tipo
          : undefined,
      founderHasta: texto(cuerpo.founder_hasta),
      motivo: texto(cuerpo.motivo) ?? undefined,
      error: texto(cuerpo.detalle) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function aplicarFounderPendiente(): Promise<AceptarFounderResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("aplicar_founder_pendiente");
    if (error) return { ok: false, motivo: "error", error: error.message };

    const cuerpo = (data ?? {}) as Record<string, unknown>;
    return {
      ok: booleano(cuerpo.ok),
      negocioId: texto(cuerpo.negocio_id) ?? undefined,
      nivel: cuerpo.nivel ? nivelValido(cuerpo.nivel) : undefined,
      founderTipo:
        cuerpo.founder_tipo === "lifetime" || cuerpo.founder_tipo === "temporal"
          ? cuerpo.founder_tipo
          : undefined,
      founderHasta: texto(cuerpo.founder_hasta),
      motivo: texto(cuerpo.motivo) ?? undefined,
      error: texto(cuerpo.detalle) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function enviarEmailFounderInvitacion(input: {
  email: string;
  nivel: NivelFounder;
  link: string;
}): Promise<EnviarEmailFounderResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_proveedor" };

  try {
    const { data, error } = await cliente.functions.invoke(
      "enviar-invitacion-founder",
      { body: input },
    );
    if (error) {
      return { ok: false, motivo: "sin_proveedor", error: error.message };
    }
    const cuerpo = (data ?? {}) as Record<string, unknown>;
    if (!booleano(cuerpo.ok)) {
      return {
        ok: false,
        motivo: cuerpo.motivo === "sin_proveedor" ? "sin_proveedor" : "error",
        error: texto(cuerpo.error) ?? undefined,
      };
    }
    return { ok: true };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "sin_proveedor",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

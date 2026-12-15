import { getAccesoActual } from "@/lib/accesoActual";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  cantidadParaRpc,
  mensajeErrorTicket,
  validarSolicitudCatalogo,
  type ErroresSolicitudCatalogo,
  type SolicitudCatalogoForm,
  type SolicitudCatalogoNormalizada,
} from "@/lib/tickets";

/** Llamadas a las RPCs de tickets de la Fase 149. Sin service_role. */

export interface ResultadoAccionTicket {
  ok: boolean;
  id?: string;
  motivo?: string;
  error?: string;
  errores?: ErroresSolicitudCatalogo;
  mensaje?: string;
}

export interface MisTicketsResultado {
  ok: boolean;
  tickets: Array<{
    id: string;
    tipo: string;
    asunto: string;
    estado: string;
    creadoEn: string | null;
    actualizadoEn: string | null;
  }>;
  motivo?: string;
  error?: string;
}

export interface TicketMensaje {
  id: string;
  autorTipo: "negocio" | "superadmin" | "sistema";
  mensaje: string;
  creadoEn: string | null;
}

export interface MiTicketDetalle {
  ok: boolean;
  ticket?: {
    id: string;
    tipo: string;
    asunto: string;
    descripcion: string;
    estado: string;
    metadata: Record<string, unknown>;
    creadoEn: string | null;
  };
  mensajes: TicketMensaje[];
  motivo?: string;
  error?: string;
}

export interface AdminTicket {
  id: string;
  negocioId: string | null;
  negocioNombre: string | null;
  tipo: string;
  asunto: string;
  estado: string;
  contactoNombre: string | null;
  contactoEmail: string | null;
  contactoWhatsapp: string | null;
  telefonoNegocio: string | null;
  origen: string;
  creadoEn: string | null;
  actualizadoEn: string | null;
}

export interface AdminTicketsResultado {
  ok: boolean;
  tickets: AdminTicket[];
  motivo?: string;
  error?: string;
}

export interface AdminTicketDetalle {
  ok: boolean;
  ticket?: AdminTicket & {
    descripcion: string;
    metadata: Record<string, unknown>;
  };
  mensajes: TicketMensaje[];
  motivo?: string;
  error?: string;
}

function objeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === "object"
    ? (valor as Record<string, unknown>)
    : {};
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

/**
 * Crea una solicitud pública de carga de catálogo.
 * Valida en cliente; la RPC vuelve a validar y aplica rate limit.
 */
export async function crearSolicitudCatalogo(
  datos: SolicitudCatalogoForm,
): Promise<ResultadoAccionTicket> {
  const validado = validarSolicitudCatalogo(datos);
  if (!validado.ok) {
    return { ok: false, motivo: "validacion", errores: validado.errores };
  }

  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, motivo: "sin_sql", mensaje: mensajeErrorTicket("sin_sql") };
  }

  return enviarSolicitudCatalogo(cliente, validado.datos);
}

async function enviarSolicitudCatalogo(
  cliente: NonNullable<ReturnType<typeof getSupabaseClient>>,
  datos: SolicitudCatalogoNormalizada,
): Promise<ResultadoAccionTicket> {
  try {
    const { data, error } = await cliente.rpc(
      "crear_ticket_publico_catalogo",
      {
        p_nombre: datos.nombre,
        p_email: datos.email ?? "",
        p_whatsapp: datos.whatsapp ?? "",
        p_modalidad: datos.modalidad,
        p_cantidad: cantidadParaRpc(datos.cantidad),
        p_comentario: datos.comentario ?? "",
        p_honeypot: datos.honeypot,
      },
    );

    if (error) {
      return {
        ok: false,
        motivo: "error",
        error: error.message,
        mensaje: mensajeErrorTicket("error"),
      };
    }

    const cuerpo = objeto(data);
    if (cuerpo.ok !== true) {
      const motivo = texto(cuerpo.motivo) ?? "error";
      return {
        ok: false,
        motivo,
        mensaje: mensajeErrorTicket(motivo),
      };
    }

    return { ok: true, id: texto(cuerpo.id) ?? undefined };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
      mensaje: mensajeErrorTicket("error"),
    };
  }
}

export async function crearTicket(input: {
  tipo: string;
  asunto: string;
  descripcion: string;
  metadata?: Record<string, unknown>;
}): Promise<ResultadoAccionTicket> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("crear_ticket", {
          p_tipo: input.tipo,
          p_asunto: input.asunto,
          p_descripcion: input.descripcion,
          p_metadata: input.metadata ?? {},
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("crear_ticket", {
          p_tipo: input.tipo,
          p_asunto: input.asunto,
          p_descripcion: input.descripcion,
          p_metadata: input.metadata ?? {},
        });
    if (error) return { ok: false, motivo: "error", error: error.message };
    const cuerpo = objeto(data);
    return {
      ok: cuerpo.ok === true,
      id: texto(cuerpo.id) ?? undefined,
      motivo: texto(cuerpo.motivo) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function consultarMisTickets(): Promise<MisTicketsResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, tickets: [], motivo: "sin_sql" };

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("mis_tickets", { p_limit: 50, p_negocio_id: negocioId })
      : await cliente.rpc("mis_tickets", { p_limit: 50 });
    if (error) return { ok: false, tickets: [], motivo: "error", error: error.message };
    const cuerpo = objeto(data);
    if (cuerpo.ok !== true) {
      return {
        ok: false,
        tickets: [],
        motivo: texto(cuerpo.motivo) ?? "error",
      };
    }
    const filas = Array.isArray(cuerpo.tickets) ? cuerpo.tickets : [];
    return {
      ok: true,
      tickets: filas.map((fila) => {
        const f = objeto(fila);
        return {
          id: texto(f.id) ?? "",
          tipo: texto(f.tipo) ?? "duda",
          asunto: texto(f.asunto) ?? "Ticket",
          estado: texto(f.estado) ?? "abierto",
          creadoEn: texto(f.creado_en),
          actualizadoEn: texto(f.actualizado_en),
        };
      }),
    };
  } catch (fallo) {
    return {
      ok: false,
      tickets: [],
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function consultarMiTicket(
  id: string,
): Promise<MiTicketDetalle> {
  const cliente = getSupabaseClient();
  if (!cliente) {
    return { ok: false, mensajes: [], motivo: "sin_sql" };
  }

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("mi_ticket", { p_id: id, p_negocio_id: negocioId })
      : await cliente.rpc("mi_ticket", { p_id: id });
    if (error) {
      return { ok: false, mensajes: [], motivo: "error", error: error.message };
    }

    const cuerpo = objeto(data);
    if (cuerpo.ok !== true) {
      return {
        ok: false,
        mensajes: [],
        motivo: texto(cuerpo.motivo) ?? "error",
      };
    }

    const t = objeto(cuerpo.ticket);
    const filas = Array.isArray(cuerpo.mensajes) ? cuerpo.mensajes : [];
    return {
      ok: true,
      ticket: {
        id: texto(t.id) ?? id,
        tipo: texto(t.tipo) ?? "duda",
        asunto: texto(t.asunto) ?? "Ticket",
        descripcion: texto(t.descripcion) ?? "",
        estado: texto(t.estado) ?? "abierto",
        metadata: objeto(t.metadata),
        creadoEn: texto(t.creado_en),
      },
      mensajes: filas
        .map((fila) => {
          const m = objeto(fila);
          const autor =
            m.autor_tipo === "superadmin" || m.autor_tipo === "sistema"
              ? m.autor_tipo
              : "negocio";
          return {
            id: texto(m.id) ?? "",
            autorTipo: autor,
            mensaje: texto(m.mensaje) ?? "",
            creadoEn: texto(m.creado_en),
          } as TicketMensaje;
        })
        .filter((m) => m.id && m.mensaje),
    };
  } catch (fallo) {
    return {
      ok: false,
      mensajes: [],
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function responderTicket(
  id: string,
  mensaje: string,
): Promise<ResultadoAccionTicket> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("responder_ticket", {
          p_id: id,
          p_mensaje: mensaje,
          p_negocio_id: negocioId,
        })
      : await cliente.rpc("responder_ticket", {
          p_id: id,
          p_mensaje: mensaje,
        });
    if (error) return { ok: false, motivo: "error", error: error.message };
    const cuerpo = objeto(data);
    return {
      ok: cuerpo.ok === true,
      id,
      motivo: texto(cuerpo.motivo) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function cerrarTicket(
  id: string,
): Promise<ResultadoAccionTicket> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const negocioId = getAccesoActual()?.negocioId ?? null;
    const { data, error } = negocioId
      ? await cliente.rpc("cerrar_ticket", { p_id: id, p_negocio_id: negocioId })
      : await cliente.rpc("cerrar_ticket", { p_id: id });
    if (error) return { ok: false, motivo: "error", error: error.message };
    const cuerpo = objeto(data);
    return {
      ok: cuerpo.ok === true,
      id,
      motivo: texto(cuerpo.motivo) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

function parseAdminTicket(valor: unknown): AdminTicket | null {
  const f = objeto(valor);
  const id = texto(f.id);
  if (!id) return null;
  return {
    id,
    negocioId: texto(f.negocio_id),
    negocioNombre: texto(f.negocio_nombre),
    tipo: texto(f.tipo) ?? "duda",
    asunto: texto(f.asunto) ?? "Ticket",
    estado: texto(f.estado) ?? "abierto",
    contactoNombre: texto(f.contacto_nombre),
    contactoEmail: texto(f.contacto_email),
    contactoWhatsapp: texto(f.contacto_whatsapp),
    telefonoNegocio: texto(f.telefono_negocio),
    origen: texto(f.origen) ?? "app",
    creadoEn: texto(f.creado_en),
    actualizadoEn: texto(f.actualizado_en),
  };
}

function parseMensajes(valor: unknown): TicketMensaje[] {
  const filas = Array.isArray(valor) ? valor : [];
  return filas
    .map((fila) => {
      const m = objeto(fila);
      const autor =
        m.autor_tipo === "superadmin" || m.autor_tipo === "sistema"
          ? m.autor_tipo
          : "negocio";
      return {
        id: texto(m.id) ?? "",
        autorTipo: autor,
        mensaje: texto(m.mensaje) ?? "",
        creadoEn: texto(m.creado_en),
      } as TicketMensaje;
    })
    .filter((m) => m.id && m.mensaje);
}

export async function consultarTicketsAdmin(
  estado?: string | null,
): Promise<AdminTicketsResultado> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, tickets: [], motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("admin_tickets", {
      p_estado: estado ?? null,
      p_limit: 200,
    });
    if (error) {
      return { ok: false, tickets: [], motivo: "error", error: error.message };
    }
    const cuerpo = objeto(data);
    if (cuerpo.ok !== true) {
      return {
        ok: false,
        tickets: [],
        motivo: texto(cuerpo.motivo) ?? "error",
      };
    }
    const filas = Array.isArray(cuerpo.tickets) ? cuerpo.tickets : [];
    return {
      ok: true,
      tickets: filas
        .map((fila) => parseAdminTicket(fila))
        .filter((fila): fila is AdminTicket => fila !== null),
    };
  } catch (fallo) {
    return {
      ok: false,
      tickets: [],
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function consultarTicketAdmin(
  id: string,
): Promise<AdminTicketDetalle> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, mensajes: [], motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("admin_ticket", { p_id: id });
    if (error) {
      return { ok: false, mensajes: [], motivo: "error", error: error.message };
    }
    const cuerpo = objeto(data);
    if (cuerpo.ok !== true) {
      return {
        ok: false,
        mensajes: [],
        motivo: texto(cuerpo.motivo) ?? "error",
      };
    }
    const t = objeto(cuerpo.ticket);
    const base = parseAdminTicket(t);
    if (!base) {
      return { ok: false, mensajes: [], motivo: "error" };
    }
    return {
      ok: true,
      ticket: {
        ...base,
        descripcion: texto(t.descripcion) ?? "",
        metadata: objeto(t.metadata),
      },
      mensajes: parseMensajes(cuerpo.mensajes),
    };
  } catch (fallo) {
    return {
      ok: false,
      mensajes: [],
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

export async function responderTicketAdmin(
  id: string,
  mensaje: string,
  estado?: string | null,
): Promise<ResultadoAccionTicket> {
  const cliente = getSupabaseClient();
  if (!cliente) return { ok: false, motivo: "sin_sql" };

  try {
    const { data, error } = await cliente.rpc("admin_responder_ticket", {
      p_id: id,
      p_mensaje: mensaje,
      p_estado: estado ?? null,
    });
    if (error) return { ok: false, motivo: "error", error: error.message };
    const cuerpo = objeto(data);
    return {
      ok: cuerpo.ok === true,
      id,
      motivo: texto(cuerpo.motivo) ?? undefined,
    };
  } catch (fallo) {
    return {
      ok: false,
      motivo: "error",
      error: fallo instanceof Error ? fallo.message : undefined,
    };
  }
}

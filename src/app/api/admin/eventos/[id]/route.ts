import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

import {
  CABECERAS_PRIVADAS,
  camposEditablesEvento,
  filtrarProductosDelEvento,
  productosDeBody,
  productosPertenecenAlNegocio,
} from "@/lib/apiEventos";

const PLACEHOLDER =
  /placeholder|tu[-_]?proyecto|your[-_]?project|example|changeme|xxx+/i;

interface ConfigSupabase {
  url: string;
  anonKey: string;
  serviceKey: string;
  userId: string | null;
}

async function leerConfiguracionConAuth(request: NextRequest): Promise<ConfigSupabase | null> {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  if (!url || !anonKey || !serviceKey) return null;
  if (PLACEHOLDER.test(url) || PLACEHOLDER.test(anonKey) || PLACEHOLDER.test(serviceKey))
    return null;
  if (anonKey.length < 20 || serviceKey.length < 20) return null;

  try {
    const parseada = new URL(url);
    if (parseada.protocol !== "https:" && parseada.protocol !== "http:")
      return null;
  } catch {
    return null;
  }

  // Validar JWT del usuario
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.split(" ")[1];
  
  const adminClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  
  const { data: { user } } = await adminClient.auth.getUser(token);
  if (!user) {
    return null;
  }

  return { url, anonKey, serviceKey, userId: user.id };
}

async function crearSupabaseAdmin(request: NextRequest): Promise<{ cliente: SupabaseClient<any, any, any>; userId: string | null } | null> {
  const config = await leerConfiguracionConAuth(request);
  if (!config) return null;

  const cliente = createClient(config.url, config.serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return { cliente, userId: config.userId };
}

/** Verificar que el usuario tenga rol dentro del negocio */
async function validarPermisos(cliente: SupabaseClient<any, any, any>, userId: string | null, negocioId: string): Promise<boolean> {
  if (!userId) return false;
  
  const { data: miembro, error } = await cliente
    .from("miembros_negocio")
    .select("rol, negocio_id")
    .eq("usuario_id", userId)
    .eq("negocio_id", negocioId)
    .eq("activo", true)
    .single();
  
  if (error || !miembro) {
    console.error("[auth] Miembro no encontrado:", error?.message);
    return false;
  }
  const rol = miembro.rol as string;
  return rol === "admin" || rol === "empleado" || rol === "gestor_catalogo";
}

/** Verificar que el usuario tenga rol admin (dueña) para cambiar estado */
async function validarEstado(cliente: SupabaseClient<any, any, any>, userId: string | null, negocioId: string): Promise<boolean> {
  if (!userId) return false;
  
  const { data: miembro, error } = await cliente
    .from("miembros_negocio")
    .select("rol")
    .eq("usuario_id", userId)
    .eq("negocio_id", negocioId)
    .eq("activo", true)
    .single();
  
  if (error || !miembro) return false;
  return (miembro.rol as string) === "admin";
}

/**
 * GET /api/admin/eventos/[id]?negocioId=xxx
 * Obtiene un evento específico con sus productos
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const url = new URL(request.url);
  const negocioId = url.searchParams.get("negocioId");

  if (!negocioId) {
    return NextResponse.json({ ok: false, error: "negocioId requerido" }, { status: 400 });
  }

  const supabase = await crearSupabaseAdmin(request);
  if (!supabase || !supabase.userId) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }

  // Validar permisos
  const tienePermisos = await validarPermisos(supabase.cliente, supabase.userId, negocioId);
  if (!tienePermisos) {
    return NextResponse.json({ ok: false, error: "No tenés permiso para este negocio" }, { status: 403 });
  }

  try {
    const { data, error } = await supabase.cliente
      .from("eventos_promocionales")
      .select(`
        *,
        evento_productos (
          id,
          producto_id,
          precio_promocional,
          productos:productos (id, nombre, categoria, precio_venta, imagen_url, stock_actual, negocio_id)
        )
      `)
      .eq("id", id)
      .eq("negocio_id", negocioId)
      .single();

    if (error) {
      if (error.code === "PGRST116") {
        return NextResponse.json(
          { ok: false, error: "Evento no encontrado" },
          { status: 404 },
        );
      }
      console.error("[api/admin/eventos/[id]] Error:", error);
      return NextResponse.json(
        { ok: false, error: "No pudimos cargar el evento." },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        evento:
          data && typeof data === "object"
            ? filtrarProductosDelEvento(
                data as Record<string, unknown>,
                negocioId,
              )
            : data,
      },
      { headers: CABECERAS_PRIVADAS },
    );
  } catch (error) {
    console.error("[api/admin/eventos/[id]] Error inesperado:", error);
    return NextResponse.json({ ok: false, error: "Error de servidor" }, { status: 500 });
  }
}

/**
 * PUT /api/admin/eventos/[id]?negocioId=xxx
 * Actualiza un evento (permite aprobar/activar, editar productos, etc.)
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const url = new URL(request.url);
  const negocioId = url.searchParams.get("negocioId");

  if (!negocioId) {
    return NextResponse.json({ ok: false, error: "negocioId requerido" }, { status: 400 });
  }

  const supabase = await crearSupabaseAdmin(request);
  if (!supabase || !supabase.userId) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }

  // Validar permisos
  const tienePermisos = await validarPermisos(supabase.cliente, supabase.userId, negocioId);
  if (!tienePermisos) {
    return NextResponse.json({ ok: false, error: "No tenés permiso para este negocio" }, { status: 403 });
  }

  try {
    const crudo: unknown = await request.json();
    if (!crudo || typeof crudo !== "object" || Array.isArray(crudo)) {
      return NextResponse.json(
        { ok: false, error: "Datos inválidos." },
        { status: 400 },
      );
    }

    const body = crudo as Record<string, unknown>;
    const productosEnviados = body.productos !== undefined;
    const productos = productosDeBody(body.productos);
    if (productos === null) {
      return NextResponse.json(
        { ok: false, error: "Hay productos inválidos en el evento." },
        { status: 400 },
      );
    }

    if (
      productosEnviados &&
      !(await productosPertenecenAlNegocio(
        supabase.cliente,
        negocioId,
        productos,
      ))
    ) {
      return NextResponse.json(
        { ok: false, error: "Hay productos que no pertenecen a este negocio." },
        { status: 400 },
      );
    }

    const eventoData = camposEditablesEvento(body);

    const porcentaje = eventoData.porcentaje_descuento;
    if (
      porcentaje !== undefined &&
      porcentaje !== null &&
      (typeof porcentaje !== "number" ||
        !Number.isFinite(porcentaje) ||
        porcentaje < 0 ||
        porcentaje > 100)
    ) {
      return NextResponse.json(
        { ok: false, error: "El porcentaje debe estar entre 0 y 100." },
        { status: 400 },
      );
    }

    const aprobado = body.aprobado;
    const activo = body.activo;
    if (
      (activo !== undefined && typeof activo !== "boolean") ||
      (aprobado !== undefined && typeof aprobado !== "boolean")
    ) {
      return NextResponse.json(
        { ok: false, error: "Estado inválido." },
        { status: 400 },
      );
    }

    const esAdmin = await validarEstado(
      supabase.cliente,
      supabase.userId,
      negocioId,
    );

    // Activar, aprobar o desactivar es una decisión exclusiva de admin.
    if (!esAdmin && (activo !== undefined || aprobado !== undefined)) {
      return NextResponse.json(
        { ok: false, error: "Solo la dueña puede cambiar el estado del evento." },
        { status: 403 },
      );
    }

    const updateData: Record<string, unknown> = { ...eventoData };
    if (activo !== undefined) updateData.activo = activo;
    if (aprobado !== undefined) {
      updateData.aprobado = aprobado;
      updateData.aprobado_por = aprobado ? supabase.userId : null;
      updateData.aprobado_en = aprobado ? new Date().toISOString() : null;
    }

    const consultaBase = supabase.cliente.from("eventos_promocionales");
    const resultado =
      Object.keys(updateData).length > 0
        ? await consultaBase
            .update(updateData)
            .eq("id", id)
            .eq("negocio_id", negocioId)
            .select("*")
            .maybeSingle()
        : await consultaBase
            .select("*")
            .eq("id", id)
            .eq("negocio_id", negocioId)
            .maybeSingle();
    const { data, error } = resultado;

    if (error) {
      console.error("[api/admin/eventos/[id]] Error actualizando:", error);
      return NextResponse.json(
        { ok: false, error: "No pudimos actualizar el evento." },
        { status: 500 },
      );
    }

    if (!data) {
      return NextResponse.json(
        { ok: false, error: "Evento no encontrado" },
        { status: 404 },
      );
    }

    if (productosEnviados) {
      // Primero se validó que todos los IDs pertenecen al negocio.
      const { error: errorEliminar } = await supabase.cliente
        .from("evento_productos")
        .delete()
        .eq("evento_id", id);

      if (errorEliminar) {
        console.error(
          "[api/admin/eventos/[id]] Error limpiando productos:",
          errorEliminar,
        );
        return NextResponse.json(
          { ok: false, error: "No pudimos actualizar el evento." },
          { status: 500 },
        );
      }

      if (productos.length > 0) {
        const productosEvento = productos.map((producto) => ({
          evento_id: id,
          producto_id: producto.producto_id,
          precio_promocional: producto.precio_promocional,
        }));

        const { error: errorProductos } = await supabase.cliente
          .from("evento_productos")
          .insert(productosEvento);

        if (errorProductos) {
          console.error(
            "[api/admin/eventos/[id]] Error actualizando productos:",
            errorProductos,
          );
          return NextResponse.json(
            { ok: false, error: "No pudimos actualizar el evento." },
            { status: 500 },
          );
        }
      }
    }

    return NextResponse.json(
      { ok: true, evento: data },
      { headers: CABECERAS_PRIVADAS },
    );
  } catch (error) {
    console.error("[api/admin/eventos/[id]] Error inesperado:", error);
    return NextResponse.json(
      { ok: false, error: "No pudimos actualizar el evento." },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/admin/eventos/[id]?negocioId=xxx
 * Elimina un evento (y sus productos por cascade)
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const url = new URL(request.url);
  const negocioId = url.searchParams.get("negocioId");

  if (!negocioId) {
    return NextResponse.json({ ok: false, error: "negocioId requerido" }, { status: 400 });
  }

  const supabase = await crearSupabaseAdmin(request);
  if (!supabase || !supabase.userId) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }

  // Validar permisos
  const tienePermisos = await validarPermisos(supabase.cliente, supabase.userId, negocioId);
  if (!tienePermisos) {
    return NextResponse.json({ ok: false, error: "No tenés permiso para este negocio" }, { status: 403 });
  }

  // Eliminar es una decisión exclusiva de admin.
  const esAdmin = await validarEstado(
    supabase.cliente,
    supabase.userId,
    negocioId,
  );
  if (!esAdmin) {
    return NextResponse.json(
      { ok: false, error: "Solo la dueña puede eliminar eventos." },
      { status: 403 },
    );
  }

  try {
    const { error } = await supabase.cliente
      .from("eventos_promocionales")
      .delete()
      .eq("id", id)
      .eq("negocio_id", negocioId);

    if (error) {
      console.error("[api/admin/eventos/[id]] Error eliminando:", error);
      return NextResponse.json(
        { ok: false, error: "No pudimos eliminar el evento." },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[api/admin/eventos/[id]] Error inesperado:", error);
    return NextResponse.json(
      { ok: false, error: "No pudimos eliminar el evento." },
      { status: 500 },
    );
  }
}

/**
 * Permitir OPTIONS para CORS
 */
export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

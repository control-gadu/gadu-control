import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

import {
  CABECERAS_PRIVADAS,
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

/**
 * Helper: validar rol del usuario
 */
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

/**
 * Helper: verificar si el usuario puede cambiar estado (solo admin)
 */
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
 * GET /api/admin/eventos?negocioId=xxx
 * Lista eventos del negocio (para panel admin)
 */
export async function GET(request: NextRequest) {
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
      .eq("negocio_id", negocioId)
      .order("creado_en", { ascending: false });

    if (error) {
      console.error("[api/admin/eventos] Error:", error);
      return NextResponse.json(
        { ok: false, error: "No pudimos cargar los eventos." },
        { status: 500 },
      );
    }

    const eventos = (Array.isArray(data) ? data : []).map((evento) =>
      evento && typeof evento === "object"
        ? filtrarProductosDelEvento(
            evento as Record<string, unknown>,
            negocioId,
          )
        : evento,
    );

    return NextResponse.json(
      { ok: true, eventos },
      { headers: { ...CABECERAS_PRIVADAS, "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("[api/admin/eventos] Error inesperado:", error);
    return NextResponse.json({ ok: false, error: "Error de servidor" }, { status: 500 });
  }
}

/**
 * POST /api/admin/eventos
 * Crea un nuevo evento promocional
 */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const crudo: unknown = await request.json();
    if (!crudo || typeof crudo !== "object" || Array.isArray(crudo)) {
      return NextResponse.json(
        { ok: false, error: "Datos inválidos." },
        { status: 400 },
      );
    }
    body = crudo as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Datos inválidos." },
      { status: 400 },
    );
  }

  const negocioId =
    typeof body.negocioId === "string" ? body.negocioId.trim() : "";
  if (!negocioId) {
    return NextResponse.json(
      { ok: false, error: "negocioId requerido" },
      { status: 400 },
    );
  }

  const supabase = await crearSupabaseAdmin(request);
  if (!supabase || !supabase.userId) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }

  // La membresía debe existir y estar activa.
  const tienePermisos = await validarPermisos(
    supabase.cliente,
    supabase.userId,
    negocioId,
  );
  if (!tienePermisos) {
    return NextResponse.json(
      { ok: false, error: "No tenés permiso para este negocio" },
      { status: 403 },
    );
  }

  const nombre = typeof body.nombre === "string" ? body.nombre.trim() : "";
  const tipo = typeof body.tipo === "string" ? body.tipo.trim() : "";
  const fechaInicio =
    typeof body.fecha_inicio === "string" ? body.fecha_inicio.trim() : "";
  const fechaFin =
    typeof body.fecha_fin === "string" ? body.fecha_fin.trim() : "";
  const mensaje =
    typeof body.mensaje === "string" && body.mensaje.trim()
      ? body.mensaje.trim()
      : null;

  if (!nombre || !tipo || !fechaInicio || !fechaFin) {
    return NextResponse.json(
      { ok: false, error: "Faltan datos obligatorios del evento." },
      { status: 400 },
    );
  }

  const porcentaje = body.porcentaje_descuento;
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

  const productos = productosDeBody(body.productos);
  if (productos === null) {
    return NextResponse.json(
      { ok: false, error: "Hay productos inválidos en el evento." },
      { status: 400 },
    );
  }

  if (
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

  try {
    // Crear el evento (SIEMPRE en borrador)
    const { data: eventoCreado, error: errorEvento } = await supabase.cliente
      .from("eventos_promocionales")
      .insert({
        negocio_id: negocioId,
        nombre,
        slug: nombre
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, ""),
        tipo,
        fecha_inicio: fechaInicio,
        fecha_fin: fechaFin,
        porcentaje_descuento:
          typeof porcentaje === "number" ? porcentaje : null,
        mensaje,
        activo: false,
        aprobado: false,
        creado_por: supabase.userId,
      })
      .select()
      .single();

    if (errorEvento || !eventoCreado) {
      console.error("[api/admin/eventos] Error creando evento:", errorEvento);
      return NextResponse.json(
        { ok: false, error: "No pudimos crear el evento." },
        { status: 500 },
      );
    }

    if (productos.length > 0) {
      const productosEvento = productos.map((producto) => ({
        evento_id: eventoCreado.id,
        producto_id: producto.producto_id,
        precio_promocional: producto.precio_promocional,
      }));

      const { error: errorProductos } = await supabase.cliente
        .from("evento_productos")
        .insert(productosEvento);

      if (errorProductos) {
        console.error(
          "[api/admin/eventos] Error creando productos:",
          errorProductos,
        );
        // Evitamos dejar un evento huérfano si falló su detalle.
        await supabase.cliente
          .from("eventos_promocionales")
          .delete()
          .eq("id", eventoCreado.id)
          .eq("negocio_id", negocioId);
        return NextResponse.json(
          { ok: false, error: "No pudimos crear el evento." },
          { status: 500 },
        );
      }
    }

    return NextResponse.json({ ok: true, evento: eventoCreado });
  } catch (error) {
    console.error("[api/admin/eventos] Error inesperado:", error);
    return NextResponse.json(
      { ok: false, error: "No pudimos crear el evento." },
      { status: 500 },
    );
  }
}

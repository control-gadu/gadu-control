import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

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

async function crearSupabasePublico(): Promise<SupabaseClient<any, any, any> | null> {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  if (!url || !serviceKey) return null;
  if (PLACEHOLDER.test(url) || PLACEHOLDER.test(serviceKey)) return null;
  if (serviceKey.length < 20) return null;

  try {
    const parseada = new URL(url);
    if (parseada.protocol !== "https:" && parseada.protocol !== "http:")
      return null;
  } catch {
    return null;
  }

  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

/** Verificar que el usuario tenga rol superadmin */
async function esSuperadmin(cliente: SupabaseClient<any, any, any>, userId: string | null): Promise<boolean> {
  if (!userId) return false;
  
  const { data: usuario, error } = await cliente
    .from("usuarios")
    .select("rol")
    .eq("user_id", userId)
    .single();
  
  if (error) return false;
  return (usuario?.rol as string) === "superadmin";
}

/** La sesión del superadmin debe tener el segundo factor verificado. */
async function esAal2(
  cliente: SupabaseClient<any, any, any>,
  token: string,
): Promise<boolean> {
  const { data, error } = await cliente.auth.mfa.getAuthenticatorAssuranceLevel(token);
  return !error && data?.currentLevel === "aal2";
}

// GET: Fetch demo catalog (draft mode for Superadmin editing)
// GET with ?public=true: Fetch public demo catalog for /demo
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const isPublic = url.searchParams.get("public") === "true";

  // **RUTA PÚBLICA** - sin autenticación ni tráfico extra:
  // Solo usar RPC pública con caché 60s - protege Egress/Disk IO
  if (isPublic) {
    const supabase = await crearSupabasePublico();
    if (!supabase) {
      return NextResponse.json({}, { status: 200 });
    }

    const { data, error } = await supabase.rpc("demo_catalogo_publico");
    if (error) {
      return NextResponse.json({}, { status: 200 });
    }
    return NextResponse.json(data, {
      headers: {
        // Cache public demo for 60 seconds - protege Egress/Disk IO
        "Cache-Control": "public, max-age=60, s-maxage=60",
      },
    });
  }

  // **RUTA PROTEGIDA** - requiere superadmin:
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  if (!token) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const supabase = await crearSupabaseAdmin(request);
  if (!supabase || !supabase.userId) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  // Verificar que sea superadmin y que tenga 2FA (aal2).
  if (!(await esSuperadmin(supabase.cliente, supabase.userId))) {
    return NextResponse.json({ error: "No tenés permiso de superadmin" }, { status: 403 });
  }
  if (!(await esAal2(supabase.cliente, token))) {
    return NextResponse.json(
      { error: "Necesitás verificar el segundo factor para usar el panel" },
      { status: 403 },
    );
  }

  // Para Superadmin: fetch draft (latest version, not necessarily published)
  const { data, error } = await supabase.cliente
    .from("demo_catalogo")
    .select("*")
    .eq("publicada", false)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: error.message, code: error.code ?? null },
      { status: 500 },
    );
  }

  return NextResponse.json(data ?? {});
}

// PUT: Update demo catalog draft
export async function PUT(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const token = authHeader.split(" ")[1];
  
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  
  const adminClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  
  const { data: { user } } = await adminClient.auth.getUser(token);
  if (!user) {
    return NextResponse.json({ error: "Token inválido" }, { status: 401 });
  }

  const supabase = await crearSupabaseAdmin(request);
  if (!supabase || !supabase.userId) {
    return NextResponse.json({ error: "Supabase no configurado" }, { status: 503 });
  }

  // Verificar que sea superadmin
  if (!(await esSuperadmin(supabase.cliente, supabase.userId))) {
    return NextResponse.json({ error: "No tenés permiso de superadmin" }, { status: 403 });
  }
  if (!(await esAal2(supabase.cliente, token))) {
    return NextResponse.json(
      { error: "Necesitás verificar el segundo factor para editar la demo" },
      { status: 403 },
    );
  }

  const body = await request.json();

  // Validar campos requeridos del catálogo demo
  const {
    negocio,
    vendedora,
    duena,
    promo,
    productos = [],
    ventas = [],
    caja,
  } = body;

  if (!Array.isArray(productos)) {
    return NextResponse.json({ error: "productos debe ser un arreglo" }, { status: 400 });
  }

  const cambios = {
    negocio: negocio || {},
    vendedora: vendedora || {},
    duena: duena || {},
    promo: promo || {},
    productos,
    ventas,
    caja: caja || {},
    actualizada_por: supabase.userId,
    actualizada_en: new Date().toISOString(),
  };

  // Guardamos siempre en el borrador vigente. No usamos un upsert por version
  // porque la tabla histórica no declara una restricción única sobre version.
  const { data: borrador, error: borradorError } = await supabase.cliente
    .from("demo_catalogo")
    .select("id")
    .eq("publicada", false)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (borradorError) {
    return NextResponse.json(
      { error: borradorError.message, code: borradorError.code ?? null },
      { status: 500 },
    );
  }

  if (borrador) {
    const { data, error } = await supabase.cliente
      .from("demo_catalogo")
      .update({ ...cambios, publicada: false })
      .eq("id", borrador.id)
      .eq("publicada", false)
      .select()
      .single();

    if (error) {
      return NextResponse.json(
        { error: error.message, code: error.code ?? null },
        { status: 500 },
      );
    }

    return NextResponse.json(data);
  }

  const { data: ultimaVersion, error: versionError } = await supabase.cliente
    .from("demo_catalogo")
    .select("version")
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (versionError) {
    return NextResponse.json(
      { error: versionError.message, code: versionError.code ?? null },
      { status: 500 },
    );
  }

  const nuevaVersion =
    (Number.isFinite(Number(ultimaVersion?.version))
      ? Number(ultimaVersion?.version)
      : 0) + 1;

  const { data, error } = await supabase.cliente
    .from("demo_catalogo")
    .insert({
      ...cambios,
      version: nuevaVersion,
      publicada: false,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json(
      { error: error.message, code: error.code ?? null },
      { status: 500 },
    );
  }

  return NextResponse.json(data);
}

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

// POST: Publish the demo catalog (sets publicada=true and increments version)
export async function POST(request: NextRequest) {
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
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  // Verificar que sea superadmin
  if (!(await esSuperadmin(supabase.cliente, supabase.userId))) {
    return NextResponse.json({ error: "No tenés permiso de superadmin" }, { status: 403 });
  }
  if (!(await esAal2(supabase.cliente, token))) {
    return NextResponse.json(
      { error: "Necesitás verificar el segundo factor para publicar la demo" },
      { status: 403 },
    );
  }

  // Get the latest draft version
  const { data: latestDraft, error: fetchError } = await supabase.cliente
    .from("demo_catalogo")
    .select("*")
    .eq("publicada", false)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json(
      { error: fetchError.message, code: fetchError.code ?? null },
      { status: 500 },
    );
  }

  if (!latestDraft) {
    // Publicar sin borrador despublicaba la versión vigente antes de saber si
    // podía crear la nueva. Preferimos no tocar nada y pedir un guardado.
    return NextResponse.json(
      {
        error: "Guardá un borrador antes de publicar la demo.",
        motivo: "sin_borrador",
      },
      { status: 409 },
    );
  }

  // Insertamos primero la nueva versión pública. Si falla, la versión anterior
  // sigue publicada. Recién después desactivamos las anteriores.
  const newVersion = latestDraft.version + 1;

  const { data, error } = await supabase.cliente
    .from("demo_catalogo")
    .insert({
      version: newVersion,
      publicada: true,
      negocio: latestDraft.negocio || {},
      vendedora: latestDraft.vendedora || {},
      duena: latestDraft.duena || {},
      promo: latestDraft.promo || {},
      productos: latestDraft.productos || [],
      ventas: latestDraft.ventas || [],
      caja: latestDraft.caja || {},
    })
    .select()
    .single();

  if (error || !data) {
    return NextResponse.json(
      {
        error: error?.message ?? "La base no devolvió la versión publicada.",
        code: error?.code ?? null,
      },
      { status: 500 },
    );
  }

  const { error: deactivateError } = await supabase.cliente
    .from("demo_catalogo")
    .update({ publicada: false })
    .eq("publicada", true)
    .neq("id", data.id);

  if (deactivateError) {
    return NextResponse.json(
      {
        error: deactivateError.message,
        code: deactivateError.code ?? null,
        nuevaVersionId: data.id,
      },
      { status: 500 },
    );
  }

  return NextResponse.json(data);
}

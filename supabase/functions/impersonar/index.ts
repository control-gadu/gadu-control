// Supabase Edge Function: impersonar
//
// Entrar como otra cuenta durante 15 minutos (soporte real).
//
// Seguridad:
//   - Valida el JWT del llamador con la anon key.
//   - Usa la service role SOLO del lado servidor para consultar el rol y
//     generar el magic link.
//   - Nunca acepta un rol enviado por el navegador.
//   - Deja registro en `impersonaciones` y `audit_log`.
//
// Desplegar:
//   supabase functions deploy impersonar --project-ref <PROJECT_REF> --no-verify-jwt
//
// `--no-verify-jwt` es necesario porque validamos el JWT a mano y queremos
// devolver JSON incluso cuando falta o es inválido. La función igual verifica
// la sesión con auth.getUser().
//
// Secrets necesarios:
//   SUPABASE_URL
//   SUPABASE_ANON_KEY
//   SUPABASE_SERVICE_ROLE_KEY
//   SITE_URL (recomendado; URL pública de la app)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-api-version, accept, origin",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

const MINUTOS = 15;
const MOTIVO_MINIMO = 3;

function json(cuerpo: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : "";
}

/** Extrae `session_id` del JWT ya validado por `auth.getUser()`. */
function sessionIdDelJwt(jwt: string): string | null {
  try {
    const parte = jwt.split(".")[1];
    if (!parte) return null;
    const base64 = parte.replace(/-/g, "+").replace(/_/g, "/");
    const relleno = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(relleno)) as { session_id?: unknown };
    return typeof payload.session_id === "string" && payload.session_id.trim()
      ? payload.session_id.trim()
      : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  // El preflight NUNCA debe pasar por la validación de sesión.
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return json({ error: "Método no permitido" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: "Faltan variables de entorno de Supabase" }, 500);
  }

  // 1. Validar la sesión del que llama.
  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return json({ error: "Falta la sesión" }, 401);

  const comoUsuario = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authError } = await comoUsuario.auth.getUser();
  const actor = authData?.user;
  if (authError || !actor) return json({ error: "Sesión inválida" }, 401);

  // 2. Cliente administrador: salta RLS a propósito y nunca llega al navegador.
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const cuerpo = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const accion = texto(cuerpo.accion) || "iniciar";

  // Finalizar una impersonación existente.
  //
  // El target puede cerrar su propia sesión asistida sin el JWT del
  // superadmin: para eso no hace falta AAL2 ni el rol. El actor original
  // (superadmin) sigue necesitando AAL2 para finalizarla desde su panel.
  if (accion === "finalizar") {
    const impersonacionId = texto(cuerpo.impersonacion_id);
    if (!impersonacionId) {
      return json({ error: "Falta impersonacion_id" }, 400);
    }

    const { data: fila, error: filaError } = await admin
      .from("impersonaciones")
      .select(
        "id, actor_user_id, actor_email, target_user_id, target_email, estado",
      )
      .eq("id", impersonacionId)
      .maybeSingle();

    if (filaError) return json({ error: filaError.message }, 500);
    if (!fila) return json({ error: "No encontramos esa impersonación" }, 404);

    const esTarget = fila.target_user_id === actor.id;
    const esActor = fila.actor_user_id === actor.id;
    if (!esTarget && !esActor) {
      return json({ error: "Esa impersonación no es tuya" }, 403);
    }

    // Si cierra el superadmin original, conservamos la exigencia de AAL2.
    if (esActor) {
      const { data: perfilFinal, error: perfilFinalError } = await admin
        .from("usuarios")
        .select("rol")
        .eq("user_id", actor.id)
        .maybeSingle();

      if (perfilFinalError) {
        return json(
          { error: `No pudimos leer tu rol: ${perfilFinalError.message}` },
          500,
        );
      }
      if (!perfilFinal || perfilFinal.rol !== "superadmin") {
        return json({ error: "Solo un superadmin puede cerrar el soporte" }, 403);
      }

      const { data: aalFinal, error: aalFinalError } =
        await comoUsuario.auth.mfa.getAuthenticatorAssuranceLevel(jwt);
      if (aalFinalError || aalFinal?.currentLevel !== "aal2") {
        return json(
          { error: "Necesitás verificar el segundo factor para cerrar el soporte" },
          403,
        );
      }
    }

    if (fila.estado !== "activa") return json({ ok: true, ya_finalizada: true });

    const { error: updateError } = await admin
      .from("impersonaciones")
      .update({
        estado: "finalizada",
        finalizada_en: new Date().toISOString(),
      })
      .eq("id", impersonacionId);

    if (updateError) return json({ error: updateError.message }, 500);

    const cerroTarget = esTarget && !esActor;
    await admin.from("audit_log").insert({
      // El evento sigue atribuido al superadmin que abrió la sesión; el
      // detalle deja claro si el cierre lo pidió la cuenta asistida.
      actor_user_id: cerroTarget ? fila.actor_user_id : actor.id,
      actor_email: cerroTarget
        ? (fila.actor_email ?? null)
        : (actor.email ?? null),
      accion: "impersonacion_fin",
      entidad: "usuarios",
      entidad_id: impersonacionId,
      entidad_email: fila.target_email ?? null,
      detalle: {
        impersonacion_id: impersonacionId,
        finalizada_por: cerroTarget ? "target" : "superadmin",
        finalizada_por_user_id: actor.id,
        finalizada_por_email: actor.email ?? null,
      },
    });

    return json({ ok: true, finalizada_por: cerroTarget ? "target" : "superadmin" });
  }

  // Vincular la sesión de Supabase recién creada con la impersonación.
  // Se llama desde el navegador inmediatamente después de verifyOtp/setSession.
  // Sin este vínculo, el middleware no puede distinguir la sesión asistida de
  // las sesiones normales del dueño.
  if (accion === "vincular_sesion") {
    const impersonacionId = texto(cuerpo.impersonacion_id);
    if (!impersonacionId) return json({ error: "Falta impersonacion_id" }, 400);

    const sessionId = sessionIdDelJwt(jwt);
    if (!sessionId) {
      return json(
        { error: "La sesión de soporte no trae un session_id válido" },
        400,
      );
    }

    const { data: fila, error: filaError } = await admin
      .from("impersonaciones")
      .select("id, target_user_id, estado, expira_en, session_id")
      .eq("id", impersonacionId)
      .maybeSingle();

    if (filaError) return json({ error: filaError.message }, 500);
    if (!fila) return json({ error: "No encontramos esa impersonación" }, 404);
    if (fila.target_user_id !== actor.id) {
      return json({ error: "Esa impersonación no es tuya" }, 403);
    }
    if (
      fila.estado !== "activa" ||
      !fila.expira_en ||
      new Date(fila.expira_en).getTime() <= Date.now()
    ) {
      return json({ error: "La sesión de soporte ya venció" }, 410);
    }
    if (fila.session_id && fila.session_id !== sessionId) {
      return json(
        { error: "La impersonación ya está vinculada a otra sesión" },
        409,
      );
    }

    if (!fila.session_id) {
      const { error: updateError } = await admin
        .from("impersonaciones")
        .update({ session_id: sessionId })
        .eq("id", impersonacionId)
        .is("session_id", null);
      if (updateError) return json({ error: updateError.message }, 500);
    }

    return json({ ok: true });
  }

  const { data: perfil, error: perfilError } = await admin
    .from("usuarios")
    .select("rol")
    .eq("user_id", actor.id)
    .maybeSingle();

  if (perfilError) {
    return json({ error: `No pudimos leer tu rol: ${perfilError.message}` }, 500);
  }
  if (!perfil || perfil.rol !== "superadmin") {
    return json({ error: "Solo un superadmin puede impersonar" }, 403);
  }

  // 2FA: además del rol, la sesión tiene que estar en aal2.
  const { data: aal, error: aalError } =
    await comoUsuario.auth.mfa.getAuthenticatorAssuranceLevel(jwt);
  if (aalError || aal?.currentLevel !== "aal2") {
    return json(
      { error: "Necesitás verificar el segundo factor para impersonar" },
      403,
    );
  }

  // 4. Consentimiento obligatorio: solicitud aprobada + código de 6 dígitos.
  const solicitudId = texto(cuerpo.solicitud_id);
  const codigo = texto(cuerpo.codigo);

  if (!solicitudId || !codigo) {
    return json(
      {
        error:
          "Hace falta una solicitud de soporte aprobada y el código de 6 dígitos de la dueña.",
      },
      403,
    );
  }

  const { data: solicitud, error: solicitudError } = await admin
    .from("solicitudes_soporte")
    .select(
      "id, negocio_id, superadmin_id, motivo, codigo_6_digitos, tipo_acceso, estado, expira_en, usado_en, intentos_soporte",
    )
    .eq("id", solicitudId)
    .maybeSingle();

  if (solicitudError) return json({ error: solicitudError.message }, 500);
  if (!solicitud) return json({ error: "No encontramos la solicitud de soporte" }, 404);
  if (solicitud.superadmin_id !== actor.id) {
    return json({ error: "Esa solicitud no pertenece a tu usuario" }, 403);
  }
  if (Number(solicitud.intentos_soporte ?? 0) >= 5) {
    return json(
      {
        error:
          "Demasiados intentos con este código. Pedile a la dueña que genere uno nuevo.",
      },
      429,
    );
  }
  if (solicitud.estado !== "aprobado") {
    return json({ error: "La dueña todavía no aprobó esta solicitud" }, 403);
  }
  if (solicitud.usado_en) {
    return json({ error: "Ese código ya fue utilizado" }, 409);
  }
  if (!solicitud.expira_en || new Date(solicitud.expira_en).getTime() <= Date.now()) {
    return json({ error: "El código venció. Pedí uno nuevo a la dueña." }, 410);
  }

  // El magic link de Supabase hereda la sesión completa de la dueña. Hasta
  // implementar un proxy/claim de solo lectura, no prometemos un modo que no
  // podemos imponer. Rechazamos antes de consumir el código.
  if (solicitud.tipo_acceso === "lectura") {
    return json(
      {
        error:
          "El modo de solo lectura todavía no está disponible. Pedile a la dueña que autorice soporte técnico con escritura.",
      },
      409,
    );
  }
  if (solicitud.tipo_acceso !== "escritura") {
    return json({ error: "La solicitud no tiene un modo de acceso válido" }, 409);
  }

  const codigoLimpio = codigo.trim();
  if (!/^[0-9]{6}$/.test(codigoLimpio)) {
    return json({ error: "El código debe tener 6 dígitos" }, 400);
  }
  if (codigoLimpio !== String(solicitud.codigo_6_digitos ?? "").trim()) {
    const { data: intento, error: intentoError } = await admin.rpc(
      "registrar_intento_soporte",
      { p_solicitud_id: solicitudId },
    );
    if (intentoError) {
      return json(
        { error: `No pudimos registrar el intento: ${intentoError.message}` },
        500,
      );
    }

    const datosIntento = (intento ?? {}) as {
      bloqueado?: boolean;
      restantes?: number;
    };
    const bloqueado = datosIntento.bloqueado === true;
    return json(
      {
        error: bloqueado
          ? "Demasiados intentos con este código. Pedile a la dueña que genere uno nuevo."
          : "Código de soporte incorrecto",
        intentos_restantes: datosIntento.restantes ?? null,
      },
      bloqueado ? 429 : 403,
    );
  }

  // Consumir el código UNA sola vez y de forma atómica antes de generar el
  // link. Si dos pedidos llegan juntos, sólo uno obtiene la fila.
  const { data: consumida, error: consumoError } = await admin
    .from("solicitudes_soporte")
    .update({ usado_en: new Date().toISOString() })
    .eq("id", solicitudId)
    .is("usado_en", null)
    .select("id")
    .maybeSingle();

  if (consumoError) return json({ error: consumoError.message }, 500);
  if (!consumida) {
    return json({ error: "Ese código ya fue utilizado" }, 409);
  }

  const { data: negocio, error: negocioError } = await admin
    .from("negocios")
    .select("id, dueno_id, nombre_negocio")
    .eq("id", solicitud.negocio_id)
    .maybeSingle();

  if (negocioError) return json({ error: negocioError.message }, 500);
  if (!negocio?.dueno_id) return json({ error: "No encontramos al dueño del negocio" }, 404);

  const { data: targetData, error: targetError } =
    await admin.auth.admin.getUserById(negocio.dueno_id);

  const target = targetData?.user;
  if (targetError || !target?.email) {
    return json(
      { error: "No pudimos resolver el email del dueño para crear la sesión" },
      409,
    );
  }

  const targetId = String(target.id);
  const targetEmail = texto(target.email).toLowerCase();
  const motivo = texto(solicitud.motivo);
  const tipoAcceso = solicitud.tipo_acceso;

  if (targetId === actor.id) {
    return json({ error: "No podés impersonarte a vos mismo" }, 400);
  }

  // No acumular sesiones de soporte abiertas del mismo actor.
  const ahora = new Date().toISOString();
  const { data: abiertas, error: abiertasError } = await admin
    .from("impersonaciones")
    .select("id, expira_en")
    .eq("actor_user_id", actor.id)
    .eq("estado", "activa");

  if (abiertasError) return json({ error: abiertasError.message }, 500);

  const activas = (abiertas ?? []).filter(
    (fila) => String(fila.expira_en) > ahora,
  );
  if (activas.length > 0) {
    return json(
      {
        error:
          "Ya tenés una impersonación activa. Salí de esa sesión antes de abrir otra.",
        impersonacion_activa: activas[0].id,
      },
      409,
    );
  }

  const expiraEn = new Date(Date.now() + MINUTOS * 60_000).toISOString();

  const { data: creada, error: crearError } = await admin
    .from("impersonaciones")
    .insert({
      actor_user_id: actor.id,
      actor_email: actor.email ?? null,
      target_user_id: targetId,
      target_email: targetEmail,
      motivo,
      expira_en: expiraEn,
      solicitud_id: solicitud.id,
      tipo_acceso: tipoAcceso,
    })
    .select("id")
    .single();

  if (crearError || !creada) {
    return json(
      { error: crearError?.message ?? "No pudimos registrar la impersonación" },
      500,
    );
  }

  // 5. Magic link. El navegador puede consumir hashed_token con verifyOtp o,
  // como fallback, abrir action_link.
  const siteUrl = (Deno.env.get("SITE_URL") ?? "").replace(/\/$/, "");
  const redirectTo = siteUrl ? `${siteUrl}/auth/impersonar` : undefined;

  const { data: enlace, error: enlaceError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: targetEmail,
    options: redirectTo ? { redirectTo } : undefined,
  });

  const actionLink = enlace?.properties?.action_link ?? null;
  const hashedToken = enlace?.properties?.hashed_token ?? null;

  if (enlaceError || (!actionLink && !hashedToken)) {
    await admin
      .from("impersonaciones")
      .update({ estado: "expirada", finalizada_en: ahora })
      .eq("id", creada.id);

    return json(
      {
        error:
          enlaceError?.message ??
          "Supabase no devolvió un token de acceso. Revisá que el correo esté confirmado.",
      },
      500,
    );
  }

  await admin.from("audit_log").insert({
    actor_user_id: actor.id,
    actor_email: actor.email ?? null,
    accion: "impersonacion_inicio",
    entidad: "usuarios",
    entidad_id: targetId,
    entidad_email: targetEmail,
    detalle: {
      motivo,
      impersonacion_id: creada.id,
      expira_en: expiraEn,
      minutos: MINUTOS,
      tipo_acceso: tipoAcceso,
      solicitud_id: solicitudId,
    },
  });

  return json({
    ok: true,
    impersonacion_id: creada.id,
    expira_en: expiraEn,
    target_email: targetEmail,
    target_user_id: targetId,
    tipo_acceso: tipoAcceso,
    solicitud_id: solicitudId,
    hashed_token: hashedToken,
    action_link: actionLink,
    minutos: MINUTOS,
  });
});

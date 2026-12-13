// Edge Function: envía la invitación Founder por email.
// No crea usuarios Auth ni usa la invitación nativa de Supabase Auth.
//
// Variables de entorno:
//   SUPABASE_URL, SUPABASE_ANON_KEY
//   RESEND_API_KEY        (si falta, responde sin_proveedor y la UI cae al link)
//   FOUNDER_EMAIL_FROM    (remitente verificado, ej. GADU <founder@gaducontrol.com>)
//
// La autorización real es la sesión del SuperAdmin AAL2. El token de la
// invitación no se loguea.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
}

function nivelLabel(nivel: string): string {
  if (nivel === "lifetime") return "vitalicio";
  if (nivel === "1y") return "1 año";
  return "6 meses";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, motivo: "metodo_invalido" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) {
    return json({ ok: false, motivo: "sin_sesion" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!supabaseUrl || !anonKey) {
    return json({ ok: false, motivo: "error", error: "Supabase no configurado" }, 500);
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: auth } },
  });

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return json({ ok: false, motivo: "sin_sesion" }, 401);
  }

  const { data: esSuperadmin, error: adminError } = await supabase.rpc(
    "es_superadmin_aal2",
  );
  if (adminError || esSuperadmin !== true) {
    return json({ ok: false, motivo: "no_superadmin" }, 403);
  }

  let body: { email?: unknown; nivel?: unknown; link?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, motivo: "datos_invalidos" }, 400);
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const nivel = String(body.nivel ?? "");
  const link = String(body.link ?? "").trim();

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 320) {
    return json({ ok: false, motivo: "email_invalido" }, 400);
  }
  if (!["6m", "1y", "lifetime"].includes(nivel)) {
    return json({ ok: false, motivo: "nivel_invalido" }, 400);
  }
  if (!/^https?:\/\/[^\s]+\/founder\/[0-9a-f-]{36}$/i.test(link)) {
    return json({ ok: false, motivo: "link_invalido" }, 400);
  }

  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("FOUNDER_EMAIL_FROM");
  if (!apiKey || !from) {
    return json({ ok: false, motivo: "sin_proveedor" });
  }

  const etiqueta = nivelLabel(nivel);
  const subject = "Tu invitación Founder a GADU Control";
  const texto = [
    "Hola,",
    "",
    `Recibiste una invitación Founder ${etiqueta} para GADU Control.`,
    "Aceptala con la misma cuenta de Google del correo invitado:",
    "",
    link,
    "",
    "La invitación vence a los 14 días. La duración empieza al aceptar.",
    "",
    "GADU Control",
  ].join("\n");
  const html = `
    <div style="font-family:system-ui,sans-serif;line-height:1.55;color:#1f2937;max-width:520px">
      <h1 style="font-size:22px;margin:0 0 12px">Tu invitación Founder</h1>
      <p>Recibiste una invitación <strong>${etiqueta}</strong> para GADU Control.</p>
      <p>Aceptala con la misma cuenta de Google del correo invitado.</p>
      <p style="margin:24px 0">
        <a href="${link}" style="background:#0f766e;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:600">
          Aceptar invitación
        </a>
      </p>
      <p style="font-size:13px;color:#6b7280">La invitación vence a los 14 días. La duración empieza al aceptar.</p>
      <p style="font-size:13px;color:#6b7280">Si no esperabas este correo, podés ignorarlo.</p>
    </div>`;

  const respuesta = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject,
      text: texto,
      html,
    }),
  });

  if (!respuesta.ok) {
    return json(
      { ok: false, motivo: "error", error: "El proveedor de email rechazó el envío." },
      502,
    );
  }

  return json({ ok: true });
});

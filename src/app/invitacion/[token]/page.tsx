"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  LoaderCircle,
  LogIn,
  RefreshCw,
} from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  aceptarInvitacion,
  type ResultadoAceptarInvitacion,
} from "@/lib/negocioNube";
import {
  etiquetaRolInvitacion,
  mensajeErrorInvitacion,
  normalizarToken,
} from "@/lib/invitaciones";
import { cerrarSesionCompleta } from "@/lib/sesionSalida";
import { getSupabaseSessionConTiempo } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Página pública de una invitación por link (Fase 6).
 *
 * La abre alguien que recibió el link por WhatsApp. Si no tiene sesión, la
 * mandamos al login con `?next=/invitacion/<token>`; al volver, con sesión,
 * aceptamos la invitación UNA sola vez y recargamos en la libreta.
 *
 * Es pública a propósito (ver `authRoutes`): no exige cuenta para ver el link,
 * aunque sí para aceptarlo. No muestra datos del negocio más allá del nombre
 * que devuelve la RPC al aceptar.
 */

type Fase = "revisando" | "sin-sesion" | "aceptando" | "ok" | "error";

const ARCHIVO_SQL = "supabase/sql/fase6-invitaciones-link.sql";

function MarcoInvitacion({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-[62vh] items-center justify-center py-6 sm:py-10">
      <Card className="w-full max-w-md">
        <div className="space-y-4 p-5 text-center sm:p-6">
          <div className="flex items-center justify-center gap-2 text-accent">
            <LogoGadu alt="" className="h-8 w-auto" />
            <span className="font-display text-[1.0625rem] font-semibold tracking-tight text-ink">
              GADU Control
            </span>
          </div>
          {children}
        </div>
      </Card>
    </div>
  );
}

export default function InvitacionPage() {
  const params = useParams<{ token?: string | string[] }>();
  const tokenCrudo = Array.isArray(params?.token)
    ? params.token[0]
    : params?.token;
  const token = normalizarToken(tokenCrudo ?? null);

  const [fase, setFase] = useState<Fase>("revisando");
  const [resultado, setResultado] =
    useState<ResultadoAceptarInvitacion | null>(null);
  const [emailSesion, setEmailSesion] = useState<string | null>(null);
  const [saliendo, setSaliendo] = useState(false);
  /** Evita aceptar dos veces el mismo token (Strict Mode, re-renders, etc.). */
  const aceptado = useRef<string | null>(null);

  const loginHref = token
    ? `/login?next=${encodeURIComponent(`/invitacion/${token}`)}`
    : "/login";

  // 1. ¿Hay sesión? Sin sesión no tiene sentido llamar a la RPC.
  useEffect(() => {
    if (!token) return;

    let activo = true;

    (async () => {
      try {
        const sesion = await getSupabaseSessionConTiempo(6000);
        if (!activo) return;

        setEmailSesion(sesion?.user?.email ?? null);
        if (sesion?.user) {
          setFase("aceptando");
        } else {
          setFase("sin-sesion");
        }
      } catch {
        if (activo) setFase("sin-sesion");
      }
    })();

    return () => {
      activo = false;
    };
  }, [token]);

  // 2. Con sesión, aceptamos una sola vez por token.
  //
  // OJO con el Strict Mode: el efecto se monta, se limpia y se vuelve a montar.
  // Si canceláramos el resultado del primer intento, el segundo vería el ref y
  // no volvería a llamar, dejando la pantalla colgada en "aceptando". Por eso
  // el guard va en el ref y el resultado se aplica aunque haya cleanup.
  useEffect(() => {
    if (!token || fase !== "aceptando") return;
    if (aceptado.current === token) return;

    aceptado.current = token;

    (async () => {
      try {
        const res = await aceptarInvitacion(token);
        setResultado(res);
        setFase(res.ok ? "ok" : "error");
      } catch {
        setResultado({ ok: false, motivo: "error" });
        setFase("error");
      }
    })();
  }, [token, fase]);

  // 3. Éxito: dejamos leer el mensaje y entramos a la libreta.
  useEffect(() => {
    if (fase !== "ok") return;

    const timer = window.setTimeout(() => {
      window.location.replace("/");
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [fase]);

  async function usarOtraCuenta() {
    if (saliendo) return;
    setSaliendo(true);

    try {
      // Cierra sesión remota + limpia el cache del dispositivo y recarga en
      // /login. Después forzamos el `next` de esta invitación.
      await cerrarSesionCompleta();
    } catch {
      /* si falla, igual llevamos al login */
    } finally {
      if (typeof window !== "undefined") {
        window.location.replace(loginHref);
      }
      setSaliendo(false);
    }
  }

  if (!token) {
    return (
      <MarcoInvitacion>
        <p className="eyebrow">Invitación</p>
        <h1 className="font-display text-title text-ink">Link inválido</h1>
        <p className="text-sm text-ink-2">
          El link está incompleto o no tiene el formato correcto. Pedile a la
          dueña que te comparta uno nuevo.
        </p>
        <Link
          href="/login"
          className={cn(
            buttonVariants({ variant: "outline", size: "lg" }),
            "w-full gap-2",
          )}
        >
          <LogIn aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          Ir a iniciar sesión
        </Link>
      </MarcoInvitacion>
    );
  }

  if (fase === "revisando" || fase === "aceptando") {
    const aceptando = fase === "aceptando";
    return (
      <MarcoInvitacion>
        <p className="eyebrow">Invitación</p>
        <h1 className="font-display text-title text-ink">
          {aceptando ? "Aceptando invitación…" : "Revisando tu sesión…"}
        </h1>
        <div
          role="status"
          className="flex items-center justify-center gap-2 text-sm text-ink-2"
        >
          <LoaderCircle
            aria-hidden="true"
            className="h-4 w-4 animate-spin text-accent"
          />
          {aceptando
            ? "Estamos vinculando tu cuenta al negocio."
            : "Un segundo, estamos comprobando tu cuenta."}
        </div>
      </MarcoInvitacion>
    );
  }

  if (fase === "sin-sesion") {
    return (
      <MarcoInvitacion>
        <p className="eyebrow">Invitación</p>
        <h1 className="font-display text-title text-ink">
          Te invitaron a un negocio
        </h1>
        <p className="text-sm text-ink-2">
          Iniciá sesión con Google para aceptar la invitación.
        </p>
        <Link
          href={loginHref}
          className={cn(
            buttonVariants({ variant: "primary", size: "lg" }),
            "w-full gap-2",
          )}
        >
          <LogIn aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          Continuar con Google
        </Link>
        <p className="text-xs text-ink-3">
          Después de entrar volvés a este link automáticamente.
        </p>
      </MarcoInvitacion>
    );
  }

  if (fase === "ok") {
    const nombre = resultado?.nombreNegocio?.trim() || "tu nuevo negocio";
    return (
      <MarcoInvitacion>
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-md border border-accent/30 bg-accent-soft/60 text-accent">
          <CheckCircle2
            aria-hidden="true"
            className="h-6 w-6"
            strokeWidth={1.75}
          />
        </span>
        <p className="eyebrow">Invitación aceptada</p>
        <h1 className="font-display text-title text-ink">¡Listo!</h1>
        <div role="status" className="space-y-3">
          <p className="text-sm text-ink-2">
            Ya sos parte del equipo de <strong className="text-ink">{nombre}</strong>.
          </p>
          <Badge tone="accent">
            {etiquetaRolInvitacion(resultado?.rol)}
          </Badge>
          <p className="text-xs text-ink-3">
            Te estamos llevando a tu libreta…
          </p>
        </div>
      </MarcoInvitacion>
    );
  }

  const esEmailNoCoincide = resultado?.motivo === "email_no_coincide";
  const esSinSql = resultado?.motivo === "sin_sql";
  const puedeReintentar =
    resultado?.motivo === "error" || resultado?.motivo === "sin_sql";
  const mensaje = mensajeErrorInvitacion(resultado?.motivo);

  return (
    <MarcoInvitacion>
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-md border border-danger/30 bg-danger-soft/50 text-danger">
        <AlertTriangle
          aria-hidden="true"
          className="h-6 w-6"
          strokeWidth={1.75}
        />
      </span>
      <p className="eyebrow">Invitación</p>
      <h1 className="font-display text-title text-ink">
        No pudimos aceptar la invitación
      </h1>

      <div
        role="alert"
        className="space-y-2 rounded-md border border-danger/40 bg-danger-soft/50 px-3 py-2.5 text-left text-sm text-danger"
      >
        <p>{mensaje}</p>
        {emailSesion ? (
          <p className="text-xs text-ink-2">
            Estás con la cuenta <span className="font-semibold">{emailSesion}</span>.
          </p>
        ) : null}
        {esSinSql ? (
          <p className="text-xs text-ink-2">
            Aplicá el SQL{" "}
            <code className="rounded-xs bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
              {ARCHIVO_SQL}
            </code>{" "}
            y volvé a intentar.
          </p>
        ) : null}
      </div>

      {esEmailNoCoincide ? (
        <Button
          type="button"
          size="lg"
          fullWidth
          loading={saliendo}
          onClick={() => void usarOtraCuenta()}
          iconLeft={<LogIn aria-hidden="true" className="h-4 w-4" />}
          className="gap-2"
        >
          Cerrar sesión y usar otra cuenta
        </Button>
      ) : null}

      {puedeReintentar ? (
        <Button
          type="button"
          size="lg"
          variant="outline"
          fullWidth
          onClick={() => window.location.reload()}
          iconLeft={<RefreshCw aria-hidden="true" className="h-4 w-4" />}
          className="gap-2"
        >
          Reintentar
        </Button>
      ) : null}

      <Link
        href={loginHref}
        className="focus-ring mt-1 inline-flex min-h-11 items-center justify-center rounded-md px-3 text-sm font-semibold text-ink-2 hover:text-ink"
      >
        Volver a iniciar sesión
      </Link>
    </MarcoInvitacion>
  );
}

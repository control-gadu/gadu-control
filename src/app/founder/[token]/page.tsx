"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Check, Clock, LoaderCircle, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { LogoGadu } from "@/components/layout/logo-gadu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  aceptarFounderInvitacion,
  mensajeErrorFounder,
  type AceptarFounderResultado,
} from "@/lib/founderInvitacionesNube";

function fecha(valor: string | null | undefined): string {
  if (!valor) return "";
  const d = new Date(valor);
  return Number.isFinite(d.getTime())
    ? d.toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" })
    : "";
}

export default function FounderInvitacionPage() {
  const params = useParams<{ token: string | string[] }>();
  const token = Array.isArray(params.token) ? params.token[0] : params.token;
  const { acceso, cargando } = useAcceso();
  const [aceptando, setAceptando] = useState(false);
  const [resultado, setResultado] = useState<AceptarFounderResultado | null>(null);

  if (cargando) {
    return (
      <div className="mx-auto flex min-h-dvh items-center justify-center p-5">
        <p className="flex items-center gap-2 text-sm text-ink-3">
          <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          Cargando…
        </p>
      </div>
    );
  }

  const loginHref = `/login?next=${encodeURIComponent(`/founder/${token ?? ""}`)}`;

  async function aceptar() {
    if (!token || aceptando) return;
    setAceptando(true);
    const r = await aceptarFounderInvitacion(token);
    setAceptando(false);
    setResultado(r);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-5">
      <Link href="/inicio" className="focus-ring inline-flex items-center gap-2 self-start rounded-md">
        <LogoGadu alt="" className="h-8 w-auto" />
        <span className="font-display text-base font-semibold text-ink">GADU Control</span>
      </Link>

      <Card>
        <div className="space-y-4 p-5 md:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <ShieldCheck aria-hidden="true" className="h-5 w-5" />
            </span>
            <div>
              <p className="eyebrow">Invitación Founder</p>
              <h1 className="mt-1 font-display text-title text-ink">
                Tu lugar en GADU Control
              </h1>
              <p className="mt-1 text-sm text-ink-2">
                Aceptá la invitación con la misma cuenta de Google del correo invitado.
              </p>
            </div>
          </div>

          {!acceso?.userId ? (
            <div className="space-y-3">
              <p className="text-sm text-ink-2">
                Para aceptar necesitás iniciar sesión. Te llevamos de vuelta a esta invitación.
              </p>
              <Link
                href={loginHref}
                className="focus-ring inline-flex min-h-[44px] items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-surface hover:bg-accent-ink"
              >
                Iniciar sesión
              </Link>
            </div>
          ) : resultado?.ok ? (
            <div className="space-y-3">
              <Badge tone="accent">Invitación aceptada</Badge>
              {resultado.pendienteNegocio ? (
                <>
                  <p className="text-sm text-ink-2">
                    Tu Founder queda reservado. Creá tu negocio para activarlo; lo aplicamos
                    automáticamente al terminar el onboarding.
                  </p>
                  <Link
                    href="/"
                    className="focus-ring inline-flex min-h-[44px] items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-surface hover:bg-accent-ink"
                  >
                    Crear mi negocio
                  </Link>
                </>
              ) : (
                <>
                  <p className="flex items-start gap-2 text-sm text-ink-2">
                    <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                    <span>
                      Ya sos Founder{" "}
                      {resultado.founderTipo === "lifetime"
                        ? "vitalicio."
                        : `hasta el ${fecha(resultado.founderHasta)}.`}
                    </span>
                  </p>
                  <Link
                    href="/"
                    className="focus-ring inline-flex min-h-[44px] items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-surface hover:bg-accent-ink"
                  >
                    Ir a GADU Control
                  </Link>
                </>
              )}
            </div>
          ) : resultado && !resultado.ok ? (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-danger">
                {mensajeErrorFounder(resultado.motivo)}
              </p>
              <Link href="/inicio" className="text-sm font-semibold text-accent underline">
                Volver al inicio
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="flex items-start gap-2 text-sm text-ink-2">
                <Clock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
                <span>La invitación vence a los 14 días. La duración de tu Founder empieza al aceptar.</span>
              </p>
              <Button type="button" onClick={() => void aceptar()} loading={aceptando}>
                Aceptar invitación
              </Button>
            </div>
          )}
        </div>
      </Card>
    </main>
  );
}

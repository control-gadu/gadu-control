"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, LayoutDashboard, Sparkles } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import {
  getSupabaseSessionConTiempo,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Accesos del header de `/inicio` según la sesión.
 *
 * La landing es pública y no monta AuthGate. Esta pieza consulta la sesión
 * después del render para no bloquear la página ni los videos, y cambia los
 * CTAs sin sacar a nadie de la landing.
 */
export function InicioAcceso({
  loginHref,
  registroHref,
  suscripcionHref,
}: {
  loginHref: string;
  registroHref: string;
  suscripcionHref: string;
}) {
  const [conSesion, setConSesion] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    let activo = true;
    void getSupabaseSessionConTiempo(4000)
      .then((sesion) => {
        if (activo) setConSesion(Boolean(sesion?.user));
      })
      .catch(() => {
        if (activo) setConSesion(false);
      });

    return () => {
      activo = false;
    };
  }, []);

  if (conSesion) {
    return (
      <>
        <Link
          href={suscripcionHref}
          className="focus-ring inline-flex min-h-[44px] items-center rounded-md px-2.5 text-sm font-semibold text-ink-2 hover:text-ink sm:px-3"
        >
          Mi suscripción
        </Link>
        <Link
          href="/"
          className={cn(
            buttonVariants({ variant: "primary", size: "sm" }),
            "gap-1.5",
          )}
        >
          <LayoutDashboard aria-hidden="true" className="h-4 w-4" />
          Volver al panel
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </Link>
      </>
    );
  }

  return (
    <>
      <Link
        href={loginHref}
        className="focus-ring inline-flex min-h-[44px] items-center rounded-md px-3 text-sm font-semibold text-ink-2 hover:text-ink"
      >
        Iniciar sesión
      </Link>
      <Link
        href={registroHref}
        className={cn(
          buttonVariants({ variant: "primary", size: "sm" }),
          "hidden gap-1.5 sm:inline-flex",
        )}
      >
        <Sparkles aria-hidden="true" className="h-4 w-4" />
        Empezar gratis
      </Link>
    </>
  );
}

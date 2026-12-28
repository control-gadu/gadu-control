"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LayoutDashboard } from "lucide-react";

import {
  getSupabaseSessionConTiempo,
  isSupabaseConfigured,
} from "@/lib/supabase/client";

/**
 * Accesos del header de `/inicio` según la sesión.
 *
 * La landing es pública y no monta AuthGate. Esta pieza consulta la sesión
 * después del render para no bloquear la página y cambia los CTAs sin sacar
 * a nadie de la landing.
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
          className="focus-ring hidden min-h-[44px] items-center rounded-md px-3 text-sm font-semibold text-[#f4f1e9]/65 hover:text-[#f4f1e9] sm:inline-flex"
        >
          Mi suscripción
        </Link>
        <Link
          href="/"
          className="focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[#d8f36a] px-3 py-2 text-[12px] font-bold text-[#191712] shadow-[0_3px_0_#07111c] transition hover:-translate-y-0.5 hover:bg-[#f4f1e9] motion-reduce:transition-none sm:px-4 sm:text-sm"
        >
          <LayoutDashboard aria-hidden="true" className="h-4 w-4" />
          Volver al panel
        </Link>
      </>
    );
  }

  return (
    <>
      <Link
        href={loginHref}
        className="focus-ring hidden min-h-[44px] items-center rounded-md px-3 text-sm font-semibold text-[#f4f1e9]/65 hover:text-[#f4f1e9] sm:inline-flex"
      >
        Iniciar sesión
      </Link>
      <Link
        href={registroHref}
        aria-label="Crear cuenta"
        className="focus-ring hidden min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[#d8f36a] px-3 py-2 text-[12px] font-bold text-[#191712] shadow-[0_3px_0_#07111c] transition hover:-translate-y-0.5 hover:bg-[#f4f1e9] motion-reduce:transition-none sm:inline-flex sm:px-4 sm:text-sm"
      >
        Empezar gratis <span aria-hidden="true">↗</span>
      </Link>
    </>
  );
}

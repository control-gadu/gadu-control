"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { getSupabaseClient } from "@/lib/supabase/client";
import {
  finalizarSesionSoporte,
  leerSesionSoporte,
  limpiarSesionSoporte,
  vincularSesionSoporte,
} from "@/lib/impersonacionNube";

/**
 * Vuelta del link de impersonación.
 *
 * Supabase devuelve los tokens en el hash. Los canjeamos con `setSession`, que
 * deja la sesión de la cuenta impersonada y hace que `SessionGuard` abra su
 * IndexedDB. Después vamos al inicio.
 */
export default function ImpersonarPage() {
  const [estado, setEstado] = useState("Entrando como la cuenta…");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;

    (async () => {
      const cliente = getSupabaseClient();
      if (!cliente) {
        if (activo) setError("Supabase no está configurado en esta instalación.");
        return;
      }

      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const search = new URLSearchParams(window.location.search);

      const fallo =
        search.get("error_description") ??
        hash.get("error_description") ??
        search.get("error");

      if (fallo) {
        if (activo) setError(fallo);
        return;
      }

      const access = hash.get("access_token");
      const refresh = hash.get("refresh_token");

      if (access && refresh) {
        const { error: sesionError } = await cliente.auth.setSession({
          access_token: access,
          refresh_token: refresh,
        });

        if (sesionError) {
          if (activo) setError(sesionError.message);
          return;
        }

        // Sacamos los tokens de la barra de direcciones.
        window.history.replaceState(null, "", window.location.pathname);
      } else {
        // Sin tokens: puede ser la recarga que dispara SessionGuard.
        const { data } = await cliente.auth.getSession();
        if (!data.session) {
          if (activo) {
            setError(
              "El link de soporte venció o ya se usó. Pedí uno nuevo desde el panel.",
            );
          }
          return;
        }
      }

      const soporte = leerSesionSoporte();
      if (soporte) {
        const vinculacion = await vincularSesionSoporte();
        if (!vinculacion.ok) {
          await finalizarSesionSoporte().catch(() => undefined);
          await cliente.auth.signOut().catch(() => undefined);
          limpiarSesionSoporte();
          if (activo) {
            setError(
              `No pudimos vincular la sesión de soporte: ${vinculacion.error ?? "probá de nuevo."}`,
            );
          }
          return;
        }
      }

      if (activo) {
        setEstado(
          soporte?.targetEmail
            ? `Entrando como ${soporte.targetEmail}…`
            : "Entrando como la cuenta…",
        );
      }

      // SessionGuard detecta el cambio de cuenta y arma su base local.
      window.location.replace("/");
    })();

    return () => {
      activo = false;
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
      {error ? (
        <>
          <h1 className="font-display text-title text-ink">
            No pudimos abrir el modo soporte
          </h1>
          <p className="max-w-prose text-sm text-ink-2">{error}</p>
          <Link
            href="/superadmin"
            className="focus-ring rounded-md border border-line-strong px-4 py-2 text-sm font-semibold text-ink"
          >
            Volver al panel
          </Link>
        </>
      ) : (
        <>
          <h1 className="font-display text-title text-ink">Modo soporte</h1>
          <p className="text-sm text-ink-2">{estado}</p>
          <p className="text-sm text-ink-3">
            Al terminar, usá “Salir del modo soporte” para volver a tu cuenta.
          </p>
        </>
      )}
    </main>
  );
}

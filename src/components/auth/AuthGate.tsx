"use client";

import { useEffect, useCallback, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { MarcaApertura } from "@/components/layout/marca-apertura";
import { rutaDeIngreso } from "@/lib/authRoutes";
import { redirigirUnaVez } from "@/lib/ingreso";
import { leerAccesoCache } from "@/lib/accesoNube";
import { tieneAcceso } from "@/lib/accesoActual";
import {
  decidirArranqueOffline,
  esRutaOfflineBloqueada,
  sesionOfflineVigente,
} from "@/lib/offline";
import {
  getSupabaseClient,
  getSupabaseSessionConTiempo,
  getSupabaseUserConEstado,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import { olvidarUsuarioSesion, usuarioSesionDedupe } from "@/lib/usuarioSesion";
import { limpiarSesionSoporte } from "@/lib/impersonacionNube";

type Estado = "revisando" | "adentro" | "afuera";

/**
 * Puerta de la app en el cliente.
 *
 * El middleware ya no sirve pantallas privadas sin sesión, pero esta segunda
 * barrera cubre navegaciones internas, cierres de sesión y el caso de una
 * pestaña vieja. Mientras se comprueba, no se monta ni un dato de la libreta.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const [estado, setEstado] = useState<Estado>("revisando");
  const [offline, setOffline] = useState(false);
  const [revalidando, setRevalidando] = useState(false);

  const mandarAlLogin = useCallback(() => {
    if (typeof window === "undefined") return;
    if (window.location.pathname.startsWith("/login")) return;
    redirigirUnaVez(
      rutaDeIngreso(window.location.pathname, window.location.search),
    );
  }, []);

  /** Vuelve a validar contra Supabase; se usa al recuperar conectividad. */
  const revalidar = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setEstado("adentro");
      return;
    }

    setRevalidando(true);
    const resultado = await getSupabaseUserConEstado(5000);
    setRevalidando(false);

    if (resultado.usuario) {
      setOffline(false);
      setEstado("adentro");
      olvidarUsuarioSesion();
      // La sincronización normal corre después de revalidar; si falla, la
      // cola local conserva el trabajo para el próximo intento.
      void import("@/lib/backgroundSync")
        .then(({ sincronizarUnaVez }) => sincronizarUnaVez())
        .catch(() => undefined);
      return;
    }

    // Si sigue sin red, no expulsamos: seguimos en modo local.
    if (resultado.estado === "red" || resultado.estado === "timeout") {
      return;
    }

    setOffline(false);
    setEstado("afuera");
    mandarAlLogin();
  }, [mandarAlLogin]);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      // Sin Supabase no hay a quién pedirle sesión. En producción el middleware
      // ya mandó a /login con el error de configuración.
      setEstado("adentro");
      return;
    }

    let cancelado = false;

    (async () => {
      // Dedupe: un solo `getUser()` por ventana corta, aunque el componente
      // se vuelva a montar (StrictMode, navegación rápida).
      const resultado = await usuarioSesionDedupe(
        getSupabaseUserConEstado,
        { timeoutMs: 5000 },
      );
      if (cancelado || !resultado) return;

      if (resultado.usuario) {
        setEstado("adentro");
        return;
      }

      // F2: si el fallo es de red/timeout, probamos sesión local + acceso
      // cacheado. Sólo se monta en rutas de lectura/operación local.
      if (resultado.estado === "red" || resultado.estado === "timeout") {
        const sesion = await getSupabaseSessionConTiempo(2500);
        const cache = sesion?.user
          ? await leerAccesoCache().catch(() => null)
          : null;
        if (cancelado) return;

        const cacheDelUsuario =
          Boolean(cache) &&
          cache?.userId === sesion?.user?.id &&
          sesionOfflineVigente(sesion?.expires_at) &&
          tieneAcceso(cache);

        const decision = decidirArranqueOffline({
          haySesionLocal: Boolean(sesion?.user),
          hayAccesoCache: cacheDelUsuario,
          falloRed: true,
          pathname: window.location.pathname,
        });

        if (decision === "offline") {
          setOffline(true);
          setEstado("adentro");
          return;
        }
      }

      setEstado("afuera");
      mandarAlLogin();
    })();

    const alVolverOnline = () => {
      if (!cancelado) void revalidar();
    };
    const alPerderConexion = () => {
      if (!cancelado) setOffline(true);
    };

    window.addEventListener("online", alVolverOnline);
    window.addEventListener("offline", alPerderConexion);

    const cliente = getSupabaseClient();
    const suscripcion = cliente?.auth.onAuthStateChange((evento, sesion) => {
      if (cancelado) return;
      if (evento === "SIGNED_OUT") {
        olvidarUsuarioSesion();
        limpiarSesionSoporte();
        setOffline(false);
        setEstado("afuera");
        mandarAlLogin();
        return;
      }
      if (sesion) {
        setEstado("adentro");
        if (typeof navigator === "undefined" || navigator.onLine) {
          setOffline(false);
        }
      }
    });

    return () => {
      cancelado = true;
      suscripcion?.data.subscription.unsubscribe();
      window.removeEventListener("online", alVolverOnline);
      window.removeEventListener("offline", alPerderConexion);
    };
  }, [mandarAlLogin, revalidar]);

  if (estado === "adentro" && offline && esRutaOfflineBloqueada(pathname)) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper px-4">
        <div className="flex max-w-md flex-col items-center gap-3 rounded-lg border border-line bg-surface px-6 py-8 text-center shadow-paper">
          <ShieldCheck aria-hidden="true" className="h-8 w-8 text-amber" />
          <p className="font-display text-h2 font-semibold text-ink">
            Sin conexión
          </p>
          <p className="text-sm text-ink-2">
            Esta sección necesita conexión para validar la sesión y no está
            disponible en modo local.
          </p>
          <Link
            href="/"
            className="mt-1 inline-flex min-h-[44px] items-center rounded-md border border-line-strong px-4 text-sm font-semibold text-ink hover:bg-surface-2"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  if (estado === "adentro") {
    return (
      <>
        {offline ? (
          <div
            role="status"
            className="sticky top-0 z-[70] flex items-center justify-around gap-2 border-b border-amber/30 bg-amber-soft/95 px-3 py-2 text-xs font-medium text-amber"
          >
            <span>Sin conexión · estás viendo datos locales</span>
            <button
              type="button"
              onClick={() => void revalidar()}
              disabled={revalidando}
              className="focus-ring rounded-sm px-2 py-1 font-semibold underline underline-offset-2 disabled:opacity-60"
            >
              {revalidando ? "Revalidando…" : "Reintentar"}
            </button>
          </div>
        ) : null}
        {children}
      </>
    );
  }

  // Mientras se verifica la sesión, sólo la marca (logo + nombre) centrada.
  if (estado === "revisando") {
    return (
      <div
        role="status"
        aria-label="Verificando tu cuenta"
        className="grid min-h-dvh place-items-center bg-paper px-4"
      >
        <MarcaApertura />
      </div>
    );
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-paper px-4">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <LogoGadu alt="" className="h-16 w-auto" />
        <span className="font-display text-lg font-semibold tracking-tight text-ink">
          GADU Control
        </span>

        <p className="text-sm font-semibold text-ink">
          Necesitás iniciar sesión
        </p>
        <p className="text-sm text-ink-2">
          Para ver la libreta entrá con tu cuenta de Google.
        </p>
        <Link
          href="/login"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-line-strong px-4 text-sm font-semibold text-ink hover:bg-surface-2"
        >
          <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
          Ir a iniciar sesión
        </Link>
      </div>
    </div>
  );
}

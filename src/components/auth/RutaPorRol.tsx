"use client";

import * as React from "react";
import { useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";

import { useAcceso } from "./AccesoProvider";
import { OnboardingNegocio } from "./OnboardingNegocio";
import { SinPermiso } from "./SinPermiso";
import { Button } from "@/components/ui/button";
import {
  esRutaSuperadmin,
  rutaBloqueadaParaRol,
  rutaInicioPara,
  rutaPermitida,
} from "@/lib/navAcceso";
import { leerPuente, limpiarPuenteTodo, guardarPuente } from "@/lib/puenteTurnos";

/**
 * Guard de navegación por rol, montado dentro de `AccesoProvider`.
 *
 * - Cuenta sin negocio: corta el render y muestra el onboarding "Crear mi
 *   negocio" (no monta la pantalla protegida ni dispara sus datos).
 * - Superadmin: solo el panel de soporte (y perfil/legales). Cualquier ruta de
 *   negocio lo devuelve a `/superadmin`.
 * - Cualquier otro rol: el panel de soporte lo devuelve a su inicio.
 *
 * Las rutas que sí existen pero requieren un permiso puntual (por ejemplo
 * `/admin` para una empleada) las resuelve el guard de cada pantalla con
 * `SinPermiso`, para dar un mensaje claro en vez de un redirect silencioso.
 */
export function RutaPorRol({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const {
    acceso,
    cargando,
    estado,
    rol,
    error,
    refrescar,
    reclamandoInvitacion,
    esAdmin,
  } = useAcceso();

  const sinNegocio = estado === "sin-negocio";

  const destinoRedireccion = useMemo(() => {
    // Mientras se resuelve el acceso no redirigimos: la app es offline-first.
    if (cargando || sinNegocio || !rol) return null;

    if (rol === "superadmin") {
      return rutaPermitida(rol, pathname) ? null : rutaInicioPara(rol);
    }

    // Fase 175: el gestor de catálogo no tiene "Hoy"; su inicio es Catálogo.
    if (rol === "gestor_catalogo" && pathname === "/") {
      return rutaInicioPara(rol);
    }

    return esRutaSuperadmin(pathname) ? rutaInicioPara(rol) : null;
  }, [cargando, sinNegocio, rol, pathname]);

  useEffect(() => {
    if (destinoRedireccion) router.replace(destinoRedireccion);
  }, [destinoRedireccion, router]);

  /**
   * Puente con GADU Turnos (Fase 109).
   *
   * Cuando la cuenta ya tiene negocio, el prellenado del onboarding no sirve.
   * - Si es dueña (esAdmin) y quiere landing: conservamos la intención para el
   *   aviso de /mi-pagina y limpiamos el resto (negocio/tel).
   * - Si es staff (no esAdmin) y quiere landing: no tiene acceso a /mi-pagina,
   *   así que limpiamos todo y lo redirigimos a su inicio.
   * - Cualquier otro caso: limpiamos el puente.
   */
  useEffect(() => {
    if (estado !== "listo") return;
    const puente = leerPuente();
    if (!puente) return;

    if (esAdmin && puente.modulo === "landing") {
      // Dueña quiere landing: conservamos solo modulo para el aviso.
      limpiarPuenteTodo();
      guardarPuente({ origen: "turnos", negocio: "", tel: "", modulo: "landing" });
    } else {
      // Staff u otro caso: limpiamos completamente.
      limpiarPuenteTodo();
      // Si es staff y el módulo era landing, redirigir a su inicio.
      if (!esAdmin && puente.modulo === "landing") {
        router.replace(rutaInicioPara(rol));
      }
    }
  }, [estado, esAdmin, rol, router]);

  if (sinNegocio) {
    // Mientras `AccesoProvider` intenta vincular una invitación pendiente no
    // mostramos el onboarding: sería confuso pedirle que cree un negocio a
    // alguien que en realidad ya fue invitada.
    if (reclamandoInvitacion) {
      return (
        <div
          role="status"
          className="mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-lg border border-line bg-surface px-6 py-10 text-center shadow-paper"
        >
          <LoaderCircle
            aria-hidden="true"
            className="h-5 w-5 animate-spin text-accent"
          />
          <h1 className="font-display text-h2 font-semibold text-ink">
            Estamos vinculando tu invitación…
          </h1>
          <p className="text-sm text-ink-2">
            Estamos buscando la invitación de tu correo. En un momento seguimos.
          </p>
        </div>
      );
    }

    // Cuenta logueada sin negocio: es la dueña nueva. Le damos el alta acá
    // mismo en vez de un "sin acceso" sin salida.
    return <OnboardingNegocio />;
  }

  // Sin red y sin acceso cacheado no hay rol: mejor decir la verdad y ofrecer
  // reintentar que mostrar la libreta vacía como si no hubiera datos.
  if (!cargando && !acceso && estado === "error") {
    return (
      <div
        role="alert"
        className="mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-lg border border-line bg-surface px-6 py-10 text-center shadow-paper"
      >
        <h1 className="font-display text-h2 font-semibold text-ink">
          No pudimos verificar tu acceso
        </h1>
        <p className="text-sm text-ink-2">
          {error ??
            "Revisá tu conexión a internet y volvé a intentar. Tus datos siguen guardados en este dispositivo."}
        </p>
        <Button
          type="button"
          onClick={() => void refrescar()}
          className="mt-1"
        >
          Reintentar
        </Button>
      </div>
    );
  }

  if (destinoRedireccion) {
    return (
      <div
        role="status"
        className="flex items-center justify-center gap-2 py-16 text-sm text-ink-2"
      >
        <LoaderCircle
          aria-hidden="true"
          className="h-4 w-4 animate-spin text-accent"
        />
        Te estamos llevando a tu inicio…
      </div>
    );
  }

  // F12: los roles de negocio no deben montar una pantalla que no les
  // corresponde (por ejemplo /mi-pagina o /admin desde un link directo).
  if (rutaBloqueadaParaRol(rol, pathname)) {
    return (
      <SinPermiso
        titulo="Esta sección no es para tu rol"
        motivo="La dueña administra la página web y el balance. Volvé a tu inicio para seguir trabajando."
      />
    );
  }

  return <>{children}</>;
}

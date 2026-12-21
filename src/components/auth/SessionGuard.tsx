"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { sincronizarUnaVez } from "@/lib/backgroundSync";
import {
  ACTIVE_USER_STORAGE_KEY,
  clearActiveUser,
  getActiveUserId,
  getGuestClaimedBy,
  GUEST_USER_ID,
  markGuestClaimed,
  MIGRACION_PENDIENTE_KEY,
  setActiveUserId,
} from "@/lib/session";
import { migrarDatosInvitadoAUsuario } from "@/lib/migracionLocal";
import { finalizarSalida, recargarUnaVez, redirigirUnaVez } from "@/lib/ingreso";
import { limpiarSesionBoveda } from "@/lib/bovedaSesion";
import { limpiarSesionSoporte } from "@/lib/impersonacionNube";
import {
  limpiarAvisoTurnos,
  limpiarPuenteTodo,
} from "@/lib/puenteTurnos";
import {
  getSupabaseClient,
  getSupabaseUserConEstado,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import { asegurarUsuarioNube } from "@/lib/usuariosNube";
import { marcarAsegurado, yaAsegurado } from "@/lib/guardasSesion";
import { usuarioSesionDedupe } from "@/lib/usuarioSesion";

function irAlLogin(): void {
  if (typeof window === "undefined") return;

  const actual = `${window.location.pathname}${window.location.search}`;
  if (actual.startsWith("/login")) return;

  redirigirUnaVez(`/login?next=${encodeURIComponent(actual)}`);
}

function avisarMigracion(migrados: number): void {
  if (migrados <= 0) return;
  try {
    window.localStorage.setItem(
      MIGRACION_PENDIENTE_KEY,
      JSON.stringify({ migrados, cuando: new Date().toISOString() }),
    );
  } catch {
    /* almacenamiento bloqueado */
  }
}

/**
 * Mantiene alineada la cuenta activa del dispositivo con la sesión de Google.
 *
 * - La app ya no funciona en modo invitado: si no hay sesión, se va a `/login`.
 * - En el primer ingreso, los datos que estaban cargados en el modo invitado
 *   (las "pruebas" del dispositivo) se importan a la base exclusiva de esa
 *   cuenta, se avisa con un toast y recién después se recarga. Así no se pierde
 *   nada de lo ya cargado.
 * - Una vez por pestaña empuja/baja datos para traer cambios de otros equipos.
 */
export function SessionGuard() {
  const [errorMigracion, setErrorMigracion] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    let cancelado = false;
    let inicializado = false;
    const cliente = getSupabaseClient();

    const alCambiarStorage = (evento: StorageEvent) => {
      if (evento.key === ACTIVE_USER_STORAGE_KEY) {
        // Otra pestaña cambió de cuenta: no heredamos el prellenado de Turnos.
        limpiarPuenteTodo();
        limpiarAvisoTurnos();
        recargarUnaVez();
      }
    };
    window.addEventListener("storage", alCambiarStorage);

    const suscripcion = cliente?.auth.onAuthStateChange((evento, sesion) => {
      if (cancelado) return;

      if (evento === "SIGNED_OUT") {
        limpiarPuenteTodo();
        limpiarAvisoTurnos();
        limpiarSesionSoporte();
        finalizarSalida();
        return;
      }

      // Después de la comprobación inicial, otra pestaña puede iniciar sesión.
      if (
        evento === "SIGNED_IN" &&
        inicializado &&
        sesion?.user?.id &&
        sesion.user.id !== getActiveUserId()
      ) {
        recargarUnaVez();
      }
    });

    (async () => {
      // Reutiliza la verificación de AuthGate (dedupe). Un timeout o un fallo
      // de red NO es un logout: se conserva la sesión local y la Bóveda.
      const verificacion = await usuarioSesionDedupe(
        getSupabaseUserConEstado,
        { timeoutMs: 5000 },
      );
      if (cancelado || !verificacion) return;

      inicializado = true;
      if (
        verificacion.estado === "red" ||
        verificacion.estado === "timeout"
      ) {
        return;
      }

      const uid = verificacion.usuario?.id ?? null;

      if (!uid) {
        // Una cookie vencida o una sesión no verificable no debe conservar
        // desbloqueos, hasPin ni credenciales WebAuthn de la cuenta anterior.
        limpiarSesionBoveda();
        limpiarPuenteTodo();
        limpiarAvisoTurnos();
        if (getActiveUserId() !== GUEST_USER_ID) clearActiveUser();
        irAlLogin();
        return;
      }

      const activo = getActiveUserId();

      if (activo !== uid) {
        const veniaDelModoInvitado = activo === GUEST_USER_ID;
        // Cambio entre dos cuentas reales en la misma pestaña: el prellenado
        // de Turnos pertenece a la cuenta anterior y no debe heredarse.
        // El primer alta (invitado → cuenta) sí conserva el puente.
        if (activo && activo !== GUEST_USER_ID) {
          limpiarPuenteTodo();
          limpiarAvisoTurnos();
        }

        try {
          if (veniaDelModoInvitado && !getGuestClaimedBy()) {
            const migrados = await migrarDatosInvitadoAUsuario(uid);
            markGuestClaimed(uid);
            avisarMigracion(migrados);
          }
        } catch (error) {
          console.error("[sesión] no se pudo preparar la cuenta", error);
          // No cambiamos de cuenta si la importación falló: los datos siguen
          // en la base invitada y se pueden reintentar sin perderlos.
          if (veniaDelModoInvitado) {
            if (!cancelado) setErrorMigracion(true);
            return;
          }
        }

        setActiveUserId(uid);
        recargarUnaVez();
        return;
      }

      // Sync inicial coordinado; AccesoProvider fuerza uno nuevo cuando ya
      // resolvió el negocio para corregir el caso de equipo/tenant.
      try {
        const clave = `pm.sync.hecho.${uid}`;
        if (!window.sessionStorage.getItem(clave)) {
          window.sessionStorage.setItem(clave, "1");
          void sincronizarUnaVez().catch(() => undefined);
        }
      } catch {
        /* sessionStorage bloqueado */
      }

      // Alta best-effort de la cuenta (`usuarios`): guarda por dispositivo con
      // TTL largo. Si RLS la rechaza, no se reintenta en cada apertura (F2).
      if (!yaAsegurado(uid)) {
        marcarAsegurado(uid);
        void asegurarUsuarioNube().catch(() => undefined);
      }
    })();

    return () => {
      cancelado = true;
      suscripcion?.data.subscription.unsubscribe();
      window.removeEventListener("storage", alCambiarStorage);
    };
  }, []);

  if (errorMigracion) {
    return (
      <div className="fixed inset-0 z-[90] grid place-items-center bg-paper px-4">
        <div className="w-full max-w-md space-y-4 rounded-lg border border-line bg-surface p-6 text-center shadow-sheet">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-md border border-amber/40 bg-amber-soft/60 text-amber">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="space-y-1.5">
            <h2 className="text-h2 text-ink">No pudimos importar tus datos</h2>
            <p className="text-sm text-ink-2">
              Los datos que estaban en este dispositivo siguen guardados. Para no
              perderlos, no cierres la app y probá de nuevo.
            </p>
          </div>
          <Button
            type="button"
            fullWidth
            onClick={() => recargarUnaVez()}
            className="gap-2"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Reintentar la importación
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
